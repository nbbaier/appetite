import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { Ingredient } from "../types";
import { Pantry } from "./Pantry";

const user = vi.hoisted(() => ({ id: "user1" }));
const notify = vi.hoisted(() => vi.fn());
const pantry = vi.hoisted(() => ({
  addIngredient: vi.fn(),
  addIngredients: vi.fn(),
  deleteIngredient: vi.fn(),
  ingredients: [] as Ingredient[],
  loading: false,
  updateIngredient: vi.fn(),
}));
vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));
vi.mock("../contexts/NotificationContext", () => ({
  useNotification: () => ({ notify }),
}));
vi.mock("../contexts/PantryContext", () => ({ usePantry: () => pantry }));
vi.mock("../contexts/SettingsContext", () => ({
  useSettings: () => ({ settings: null }),
}));

const milk: Ingredient = {
  id: "i1",
  user_id: "user1",
  name: "Milk",
  quantity: 1,
  unit: "l",
  category: "Dairy",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockReturnValue(undefined);
  pantry.ingredients = [milk];
});

/** Makes the next call wait, and returns a function that lets it fail. */
function failLater(mock: typeof pantry.addIngredient) {
  let fail: (error: Error) => void = vi.fn();
  mock.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      fail = reject;
    })
  );
  return () => act(async () => fail(new Error("Server says no")));
}
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);

it.each([
  {
    open: "Add Ingredient",
    save: pantry.addIngredient,
    message: "Could not add the ingredient",
  },
  {
    open: "Edit Milk",
    save: pantry.updateIngredient,
    message: "Could not update the ingredient",
  },
])(
  "keeps the form as typed when saving fails: $open",
  async ({ open, save, message }) => {
    const fail = failLater(save);
    render(<Pantry />);
    fireEvent.click(button(open));
    fireEvent.change(field("Ingredient Name"), { target: { value: "Rice" } });
    fireEvent.change(field("Quantity"), { target: { value: "3" } });
    const form = field("Quantity").form as HTMLFormElement;
    fireEvent.submit(form);
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(button("Saving...").disabled).toBe(true);
    fireEvent.click(button("Saving..."));

    await fail();
    expect(save).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith(message, {
      type: "error",
      description: "Server says no",
    });
    expect(field("Ingredient Name").value).toBe("Rice");
    expect(field("Quantity").value).toBe("3");

    save.mockResolvedValueOnce(undefined);
    fireEvent.submit(form);
    await waitFor(() => expect(screen.queryByLabelText("Quantity")).toBeNull());
    expect(save).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledOnce();
  }
);

it("keeps the delete dialog open when a delete fails", async () => {
  const fail = failLater(pantry.deleteIngredient);
  render(<Pantry />);
  fireEvent.click(button("Delete Milk"));
  fireEvent.click(button("Delete"));
  fireEvent.click(button("Deleting..."));
  fireEvent.keyDown(document, { key: "Escape" });

  await fail();
  expect(pantry.deleteIngredient).toHaveBeenCalledOnce();
  expect(notify).toHaveBeenCalledOnce();
  expect(notify).toHaveBeenCalledWith("Could not delete the ingredient", {
    type: "error",
    description: "Server says no",
  });

  fireEvent.click(button("Delete"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(pantry.deleteIngredient).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenCalledOnce();
});

it("shows each letter in the search box at once, and then filters", async () => {
  render(<Pantry />);
  const box = screen.getByPlaceholderText<HTMLInputElement>(
    "Search ingredients..."
  );
  fireEvent.change(box, { target: { value: "r" } });
  expect(box.value).toBe("r");
  fireEvent.change(box, { target: { value: "ri" } });
  await waitFor(() => expect(screen.queryByText("Milk")).toBeNull());
  expect(box.value).toBe("ri");
});

it("saves emptied fields as empty, and the default threshold it shows", async () => {
  pantry.ingredients = [
    { ...milk, expiration_date: "2030-01-31", low_stock_threshold: 7 },
  ] as never;
  pantry.updateIngredient.mockResolvedValueOnce(undefined);
  render(<Pantry />);
  fireEvent.click(button("Edit Milk"));
  fireEvent.change(field("Unit"), { target: { value: "ml" } });
  fireEvent.change(field("Expiration Date"), { target: { value: "" } });
  const threshold = field("Low Stock Threshold");
  fireEvent.change(threshold, { target: { value: "" } });
  expect(threshold.placeholder).toBe("Default: 100 ml");
  fireEvent.submit(threshold.form as HTMLFormElement);
  await waitFor(() => expect(pantry.updateIngredient).toHaveBeenCalledOnce());
  const updates = pantry.updateIngredient.mock.calls[0][1];
  expect(updates).toHaveProperty("expiration_date", undefined);
  expect(updates.low_stock_threshold).toBe(100);
});
