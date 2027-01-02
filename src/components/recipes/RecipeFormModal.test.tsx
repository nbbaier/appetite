import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RecipeFormModal } from "./RecipeFormModal";

const onSave = vi.fn();
const onClose = vi.fn();
const confirm = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  onSave.mockResolvedValue(undefined);
  vi.stubGlobal("confirm", confirm);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const pressEscape = () =>
  fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" });
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const typeRequired = () => {
  type("Title", "Soup");
  type("Description", "Hot");
};
const stepValues = () =>
  screen.getAllByLabelText<HTMLInputElement>(/^Step \d+$/).map((s) => s.value);

function addSteps(...steps: string[]) {
  for (const [index, step] of steps.entries()) {
    press("Add step");
    type(`Step ${index + 1}`, step);
  }
}

it("saves ingredients and steps, numbers as numbers", async () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  typeRequired();
  type("Cook (min)", "20");
  press("Add ingredient");
  type("Ingredient", " Leek ");
  type("Quantity", "1.5");
  type("Unit", "kg");
  type("Notes (optional)", "washed");
  addSteps("Chop", "Boil");
  press("Add");

  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(onSave.mock.lastCall?.[0]).toEqual({
    title: "Soup",
    description: "Hot",
    image_url: "",
    prep_time: 0,
    cook_time: 20,
    servings: 1,
    difficulty: "Easy",
    cuisine_type: "",
    ingredients: [
      { ingredient_name: "Leek", quantity: 1.5, unit: "kg", notes: "washed" },
    ],
    instructions: [{ instruction: "Chop" }, { instruction: "Boil" }],
  });
});

it("saves a recipe without ingredients or steps", async () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  typeRequired();
  press("Add");
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(onSave.mock.lastCall?.[0]).toMatchObject({
    ingredients: [],
    instructions: [],
  });
});

it("shows what is wrong next to each field and does not save", async () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  press("Add ingredient");
  type("Quantity", "");
  press("Add step");
  press("Add");

  await screen.findByText("Enter a title");
  const name = field("Ingredient");
  expect(name.getAttribute("aria-invalid")).toBe("true");
  expect(
    document.getElementById(name.getAttribute("aria-describedby") ?? "")
      ?.textContent
  ).toBe("Enter an ingredient name");
  expect(screen.getByText("Enter a quantity")).toBeTruthy();
  expect(screen.getByText("Describe this step or remove it")).toBeTruthy();
  expect(document.activeElement).toBe(field("Title"));
  expect(onSave).not.toHaveBeenCalled();
});

it("keeps the focus on a step while it is moved", () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  addSteps("One", "Two", "Three");
  press("Move step 3 up");
  expect(stepValues()).toEqual(["One", "Three", "Two"]);
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Move step 2 up"
  );
  expect(screen.getByText("Step moved to position 2 of 3")).toBeTruthy();

  press("Move step 2 up");
  expect(stepValues()).toEqual(["Three", "One", "Two"]);
  // It cannot go further up.
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Move step 1 down"
  );
});

const MOUSE = { button: 0, pointerId: 1, pointerType: "mouse" };
const FINGER = { pointerId: 1, pointerType: "touch" };

// jsdom has no layout. The steps get these heights, with a gap of 10px.
function layOutSteps(heights = [100, 100, 100]) {
  const steps = screen
    .getAllByLabelText(/^Step \d+$/)
    .map((step) => step.closest("li"));
  let nextTop = 0;
  for (const [index, step] of steps.entries()) {
    const rect = new DOMRect(0, nextTop, 300, heights[index]);
    nextTop = rect.bottom + 10;
    if (step) {
      step.getBoundingClientRect = () => rect;
    }
  }
  const handles = document.querySelectorAll<HTMLElement>("[data-drag-handle]");
  for (const handle of handles) {
    handle.setPointerCapture = vi.fn();
  }
  return handles;
}

it("moves and saves a step that is dragged past others", async () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  typeRequired();
  addSteps("One", "Two", "Three");
  const handle = layOutSteps()[0];
  fireEvent.pointerDown(handle, { ...MOUSE, clientY: 50 });
  fireEvent.pointerMove(handle, { pointerId: 1, clientY: 280 });
  expect(stepValues()).toEqual(["One", "Two", "Three"]);
  fireEvent.pointerUp(handle, { pointerId: 1, clientY: 280 });
  expect(stepValues()).toEqual(["Two", "Three", "One"]);
  expect(screen.getByText("Step moved to position 3 of 3")).toBeTruthy();
  press("Add");
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(onSave.mock.lastCall?.[0].instructions).toEqual([
    { instruction: "Two" },
    { instruction: "Three" },
    { instruction: "One" },
  ]);
});

it("moves a tall step above a short one", () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  addSteps("One", "Tall", "Three");
  const handle = layOutSteps([100, 400, 100])[1];
  fireEvent.pointerDown(handle, { ...MOUSE, clientY: 480 });
  fireEvent.pointerUp(handle, { pointerId: 1, clientY: 400 });
  expect(stepValues()).toEqual(["Tall", "One", "Three"]);
});

it("leaves the order alone after a short drag", () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  addSteps("One", "Two");
  const handle = layOutSteps()[0];
  fireEvent.pointerDown(handle, { ...MOUSE, clientY: 50 });
  fireEvent.pointerUp(handle, { pointerId: 1, clientY: 90 });
  expect(stepValues()).toEqual(["One", "Two"]);
});

it("ends only the drag on Escape", () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  addSteps("One", "Two");
  const handle = layOutSteps()[0];
  fireEvent.pointerDown(handle, { ...MOUSE, clientY: 50 });
  pressEscape();
  fireEvent.pointerUp(handle, { pointerId: 1, clientY: 200 });
  expect(stepValues()).toEqual(["One", "Two"]);
  expect(confirm).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it("moves a step that is held with a finger", () => {
  vi.useFakeTimers();
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  addSteps("One", "Two");
  layOutSteps();
  const step = field("Step 1").closest("li") as HTMLElement;
  fireEvent.pointerDown(step, { ...FINGER, clientY: 50 });
  act(() => vi.advanceTimersByTime(400));
  fireEvent.pointerUp(step, { ...FINGER, clientY: 200 });
  vi.useRealTimers();
  expect(stepValues()).toEqual(["Two", "One"]);
});

it("does not move a step when the finger scrolls", () => {
  vi.useFakeTimers();
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  addSteps("One", "Two");
  layOutSteps();
  const step = field("Step 1").closest("li") as HTMLElement;
  fireEvent.pointerDown(step, { ...FINGER, clientY: 50 });
  fireEvent.pointerMove(step, { ...FINGER, clientY: 70 });
  act(() => vi.advanceTimersByTime(400));
  fireEvent.pointerUp(step, { ...FINGER, clientY: 200 });
  vi.useRealTimers();
  expect(stepValues()).toEqual(["One", "Two"]);
});

it("edits a step that is tapped next to its text", () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  addSteps("One", "Two");
  fireEvent.click(field("Step 1").closest("li") as HTMLElement);
  expect(document.activeElement).toBe(field("Step 1"));
});

it("offers no handle for a single step", () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  addSteps("One");
  expect(document.querySelector("[data-drag-handle]")).toBeNull();
});

it("adds an ingredient on Enter instead of saving", async () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  press("Add ingredient");
  const isUnhandled = fireEvent.keyDown(field("Ingredient"), { key: "Enter" });
  expect(isUnhandled).toBe(false);
  const names = screen.getAllByLabelText("Ingredient");
  expect(names).toHaveLength(2);
  await waitFor(() => expect(document.activeElement).toBe(names[1]));
});

it("gives the focus a place to go after a row is removed", async () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  addSteps("One", "Two");
  press("Remove step 1");
  await waitFor(() => expect(document.activeElement).toBe(field("Step 1")));
  expect(stepValues()).toEqual(["Two"]);
  press("Remove step 1");
  expect(document.activeElement?.textContent).toContain("Add step");
});

it("asks before it throws typed text away", () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  type("Title", "Soup");
  confirm.mockReturnValueOnce(false);
  pressEscape();
  expect(onClose).not.toHaveBeenCalled();
  confirm.mockReturnValueOnce(true);
  press("Cancel");
  expect(onClose).toHaveBeenCalledOnce();
  expect(confirm).toHaveBeenCalledTimes(2);
});

it("asks once for the X and for a click outside too", () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  type("Title", "Soup");
  press("Close");
  const overlay = screen.getByRole("dialog").parentElement as HTMLElement;
  fireEvent.pointerDown(overlay);
  fireEvent.click(overlay);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(onClose).not.toHaveBeenCalled();
  expect(field("Title").value).toBe("Soup");
});

it("closes an untouched form without a question", () => {
  render(<RecipeFormModal onClose={onClose} onSave={onSave} />);
  pressEscape();
  expect(onClose).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
});
