import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  clearCache,
  ingredientService,
  recipeService,
  shoppingListService,
} from "../lib/database";
import { Shopping } from "./Shopping";

const pantry = vi.hoisted(() => ({
  applyDeletedIngredient: vi.fn(),
  applySavedIngredient: vi.fn(),
  hasLoaded: true,
  ingredients: [{ id: "i1", name: "Rice" }],
  loading: false,
  loadIngredients: vi.fn(),
}));
const user = vi.hoisted(() => ({ id: "user1" }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("../contexts/PantryContext", () => ({ usePantry: () => pantry }));
vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));
vi.mock("../contexts/NotificationContext", () => ({
  useNotification: () => ({ notify }),
}));
vi.mock("../lib/supabase", () => {
  const channel = {
    on: () => channel,
    subscribe: () => channel,
    unsubscribe: () => channel,
  };
  return { supabase: { channel: () => channel } };
});

const list = { id: "l1", user_id: "user1", name: "Weekly" };
const listItem = {
  id: "s1",
  shopping_list_id: "l1",
  name: "Milk",
  quantity: 1,
  unit: "l",
  category: "Other",
  is_purchased: false,
};
const savedMilk = { id: "i2", name: "Milk" };
const purchase = { added: 1, ingredientId: "i2" };
const addedMilk = { ingredient: savedMilk, purchase };

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  clearCache();
  localStorage.clear();
  Object.assign(pantry, { hasLoaded: true, loading: false });
  vi.spyOn(shoppingListService, "getAllLists").mockResolvedValue([
    list,
  ] as never);
  vi.spyOn(shoppingListService, "getListItems").mockResolvedValue([
    listItem,
  ] as never);
  vi.spyOn(shoppingListService, "createFromRecipe").mockResolvedValue([]);
  vi.spyOn(ingredientService, "getAll").mockResolvedValue([]);
});

const openModal = async () => {
  render(<Shopping />);
  await screen.findByText("Milk");
  fireEvent.click(screen.getByRole("button", { name: /recipe/i }));
};

it("loads recipes only when the modal opens and keeps the search text", async () => {
  let respond: (recipes: never) => void = vi.fn();
  const response = new Promise<never>((resolve) => {
    respond = resolve;
  });
  const getAll = vi.spyOn(recipeService, "getAll").mockReturnValue(response);
  render(<Shopping />);
  await screen.findByText("Milk");
  expect(getAll).not.toHaveBeenCalled();
  expect(ingredientService.getAll).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: /recipe/i }));
  expect(screen.getByText("Loading recipes...")).toBeTruthy();
  const search = screen.getByPlaceholderText("Search recipes...");
  fireEvent.change(search, { target: { value: "pil" } });
  respond([
    { id: "r1", title: "Pilaf" },
    { id: "r2", title: "Soup" },
  ] as never);

  fireEvent.click(await screen.findByText("Pilaf"));
  expect(screen.queryByText("Soup")).toBeNull();
  await waitFor(() =>
    expect(shoppingListService.createFromRecipe).toHaveBeenCalledWith(
      "l1",
      "r1",
      pantry.ingredients,
      expect.any(Function)
    )
  );
  expect(getAll).toHaveBeenCalledOnce();
});

it("keeps Add Item in view and brings the form to the user", async () => {
  render(<Shopping />);
  await screen.findByText("Milk");
  const button = screen.getAllByRole("button", { name: "Add Item" })[0];
  expect(button.closest("[data-page-bar]")?.className).toContain(
    "sticky top-0"
  );
  fireEvent.click(button);
  const nameInput = screen.getByLabelText("Item Name");
  expect(document.activeElement).toBe(nameInput);

  // Again, when the form is open but scrolled out of view
  nameInput.blur();
  fireEvent.click(button);
  expect(document.activeElement).toBe(nameInput);
});

it("shows a retry when recipes fail to load", async () => {
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(recipeService, "getAll")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce([{ id: "r1", title: "Pilaf" }] as never);
  await openModal();
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
  expect(await screen.findByText("Pilaf")).toBeTruthy();
});

it("does not offer recipes while the pantry is unknown", async () => {
  Object.assign(pantry, { hasLoaded: false, loading: false });
  vi.spyOn(recipeService, "getAll").mockResolvedValue([
    { id: "r1", title: "Pilaf" },
  ] as never);
  await openModal();
  await screen.findByRole("alert");
  expect(screen.queryByText("Pilaf")).toBeNull();
  expect(pantry.loadIngredients).toHaveBeenCalledOnce();
});

it("passes a purchase on to the pantry context", async () => {
  vi.spyOn(shoppingListService, "togglePurchased").mockResolvedValue({
    ...listItem,
    is_purchased: true,
  } as never);
  vi.spyOn(shoppingListService, "addToPantryFromShopping").mockResolvedValue(
    addedMilk as never
  );
  render(<Shopping />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Milk" }));
  await waitFor(() =>
    expect(pantry.applySavedIngredient).toHaveBeenCalledWith(savedMilk)
  );
});

const markMilkAsBought = async () => {
  vi.spyOn(console, "error").mockReturnValue(undefined);
  render(<Shopping />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Milk" }));
};

it("shows a failed change once", async () => {
  // What logError would use to show a second message.
  vi.stubGlobal("notify", notify);
  vi.spyOn(shoppingListService, "togglePurchased").mockRejectedValue(
    new Error("offline")
  );
  await markMilkAsBought();
  await waitFor(() => expect(notify).toHaveBeenCalled());
  vi.unstubAllGlobals();
  expect(notify).toHaveBeenCalledExactlyOnceWith("Could not update the item", {
    type: "error",
    description: "offline",
  });
  expect(screen.queryByText("offline")).toBeNull();
});

it("takes the bought mark off when the pantry was not updated", async () => {
  const toggle = vi
    .spyOn(shoppingListService, "togglePurchased")
    .mockResolvedValue({ ...listItem, is_purchased: true } as never);
  vi.spyOn(shoppingListService, "addToPantryFromShopping").mockRejectedValue(
    new Error("offline")
  );
  await markMilkAsBought();
  await waitFor(() => expect(notify).toHaveBeenCalledOnce());
  expect(toggle.mock.calls).toEqual([
    ["s1", true],
    ["s1", false],
  ]);
  expect(notify.mock.calls[0][0]).toBe("Could not add Milk to your pantry");
  expect(pantry.applySavedIngredient).not.toHaveBeenCalled();
});

it("shows the tick at once, and takes it back if saving fails", async () => {
  let fail: (error: Error) => void = vi.fn();
  vi.spyOn(shoppingListService, "togglePurchased").mockReturnValue(
    new Promise((_resolve, reject) => {
      fail = reject;
    })
  );
  await markMilkAsBought();
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox", {
    name: "Milk",
  });
  expect(checkbox.checked).toBe(true);
  await act(async () => fail(new Error("offline")));
  await waitFor(() => expect(checkbox.checked).toBe(false));
  expect(notify).toHaveBeenCalledOnce();
});

it("keeps showing a list that was opened while a tick was saved", async () => {
  const other = { ...list, id: "l2", name: "Party" };
  const cake = { ...listItem, id: "s9", name: "Cake", shopping_list_id: "l2" };
  vi.mocked(shoppingListService.getAllLists).mockResolvedValue([
    list,
    other,
  ] as never);
  vi.mocked(shoppingListService.getListItems).mockImplementation(
    async (id) => (id === "l2" ? [cake] : [listItem]) as never
  );
  let save: (item: never) => void = vi.fn();
  vi.spyOn(shoppingListService, "togglePurchased").mockReturnValue(
    new Promise<never>((resolve) => {
      save = resolve;
    })
  );
  vi.spyOn(shoppingListService, "addToPantryFromShopping").mockResolvedValue(
    addedMilk as never
  );
  await markMilkAsBought();
  fireEvent.click(screen.getByText("Party"));
  await screen.findByText("Cake");
  const loads = vi.mocked(shoppingListService.getListItems).mock.calls.length;
  await act(async () => save({ ...listItem, is_purchased: true } as never));
  await waitFor(() =>
    expect(shoppingListService.getListItems).toHaveBeenCalledTimes(loads + 1)
  );
  expect(screen.getByText("Cake")).toBeTruthy();
  expect(screen.queryByText("Milk")).toBeNull();
});

it("leaves the tick alone when an edit is saved", async () => {
  const updateItem = vi
    .spyOn(shoppingListService, "updateItem")
    .mockResolvedValue(listItem as never);
  render(<Shopping />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit Milk" }));
  fireEvent.click(screen.getByRole("button", { name: "Update Item" }));
  await waitFor(() => expect(updateItem).toHaveBeenCalledOnce());
  expect(updateItem.mock.calls[0][1]).not.toHaveProperty("is_purchased");
});

it("saves quick ticks in order, and purchases one after another", async () => {
  const eggs = { ...listItem, id: "s2", name: "Eggs" };
  vi.mocked(shoppingListService.getListItems).mockResolvedValue([
    listItem,
    eggs,
  ] as never);
  const log: string[] = [];
  vi.spyOn(shoppingListService, "togglePurchased").mockImplementation(
    async (id, isPurchased) => {
      await Promise.resolve();
      log.push(`${id} ${isPurchased}`);
      const item = id === "s1" ? listItem : eggs;
      return { ...item, is_purchased: isPurchased } as never;
    }
  );
  vi.spyOn(ingredientService, "takeBackPurchase").mockResolvedValue({
    kind: "deleted",
    ingredientId: "i2",
  });
  let running = 0;
  vi.spyOn(shoppingListService, "addToPantryFromShopping").mockImplementation(
    async (_userId, name) => {
      running += 1;
      expect(running).toBe(1);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      log.push(`pantry ${name}`);
      return addedMilk as never;
    }
  );
  await markMilkAsBought();
  fireEvent.click(screen.getByRole("checkbox", { name: "Eggs" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Milk" }));
  await waitFor(() => expect(log).toHaveLength(5));
  expect(log.indexOf("s1 false")).toBeGreaterThan(log.indexOf("s1 true"));
  expect(log).toContain("pantry Milk");
  expect(log).toContain("pantry Eggs");
});

it("says so when the bought mark could not be taken off", async () => {
  vi.spyOn(shoppingListService, "togglePurchased")
    .mockResolvedValueOnce({ ...listItem, is_purchased: true } as never)
    .mockRejectedValueOnce(new Error("offline"));
  vi.spyOn(shoppingListService, "addToPantryFromShopping").mockRejectedValue(
    new Error("offline")
  );
  await markMilkAsBought();
  await waitFor(() => expect(notify).toHaveBeenCalledOnce());
  expect(notify.mock.calls[0][0]).toBe(
    "Milk is marked as bought, but is not in your pantry"
  );
});

it("offers a retry when the lists do not load", async () => {
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(shoppingListService, "getAllLists")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue([list] as never);
  render(<Shopping />);
  await screen.findByRole("alert");
  expect(screen.queryByText("No shopping lists yet")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Milk")).toBeTruthy();
});

it("offers a retry when the items do not load", async () => {
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(shoppingListService, "getListItems")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue([listItem] as never);
  render(<Shopping />);
  await screen.findByRole("alert");
  expect(screen.queryByText("No items in this list")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Milk")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("stays open while a recipe is added, and after that failed", async () => {
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(recipeService, "getAll").mockResolvedValue([
    { id: "r1", title: "Pilaf" },
  ] as never);
  let fail: (error: Error) => void = vi.fn();
  const add = vi.spyOn(shoppingListService, "createFromRecipe");
  add.mockReturnValue(
    new Promise((_resolve, reject) => {
      fail = reject;
    })
  );
  await openModal();
  const recipeButton = await screen.findByRole("button", { name: "Pilaf" });
  fireEvent.click(recipeButton);
  fireEvent.click(recipeButton);
  const pressEscape = () => fireEvent.keyDown(document, { key: "Escape" });
  pressEscape();
  expect(screen.getByRole("dialog")).toBeTruthy();

  await act(async () => fail(new Error("offline")));
  expect(add).toHaveBeenCalledOnce();
  expect(notify).toHaveBeenCalledExactlyOnceWith(
    "Could not add the recipe's ingredients",
    { type: "error", description: "offline" }
  );
  expect(screen.getByRole("dialog")).toBeTruthy();
  pressEscape();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("adds an item once when the answer to the first try was lost", async () => {
  vi.spyOn(console, "error").mockReturnValue(undefined);
  const create = vi
    .spyOn(shoppingListService, "createItem")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(listItem as never);
  render(<Shopping />);
  await screen.findByText("Milk");
  const open = () =>
    fireEvent.click(screen.getAllByRole("button", { name: "Add Item" })[0]);
  const submit = (name: string) => {
    const input = screen.getByLabelText("Item Name");
    fireEvent.change(input, { target: { value: name } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);
  };
  open();
  submit("Eggs");
  await waitFor(() => expect(notify).toHaveBeenCalledOnce());
  submit("Brown eggs");
  await waitFor(() => expect(screen.queryByLabelText("Item Name")).toBeNull());
  open();
  submit("Flour");
  await waitFor(() => expect(create).toHaveBeenCalledTimes(3));

  const [first, retry, next] = create.mock.calls.map(([item]) => item.id);
  expect(first).toBeTruthy();
  expect(retry).toBe(first);
  expect(next).not.toBe(first);
});

const tickAndUntick = async (hoursBetween: number) => {
  vi.spyOn(shoppingListService, "addToPantryFromShopping").mockResolvedValue(
    addedMilk as never
  );
  let stored = listItem;
  vi.mocked(shoppingListService.getListItems).mockImplementation(
    async () => [stored] as never
  );
  const toggle = vi
    .spyOn(shoppingListService, "togglePurchased")
    .mockImplementation(async (_id, isPurchased) => {
      stored = { ...listItem, is_purchased: isPurchased };
      return stored as never;
    });
  await markMilkAsBought();
  await waitFor(() => expect(pantry.applySavedIngredient).toHaveBeenCalled());
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + hoursBetween * 3_600_000);
  fireEvent.click(screen.getByRole("checkbox", { name: "Milk" }));
  return toggle;
};

it("takes a purchase back when it is unticked", async () => {
  const takeBack = vi
    .spyOn(ingredientService, "takeBackPurchase")
    .mockResolvedValue({ kind: "deleted", ingredientId: "i2" });
  const toggle = await tickAndUntick(1);
  await waitFor(() => expect(toggle).toHaveBeenLastCalledWith("s1", false));
  expect(takeBack).toHaveBeenCalledExactlyOnceWith(
    purchase,
    expect.any(Function)
  );
  expect(pantry.applyDeletedIngredient).toHaveBeenCalledWith("i2");
});

it("leaves the pantry alone when a list is used again later", async () => {
  const takeBack = vi.spyOn(ingredientService, "takeBackPurchase");
  const toggle = await tickAndUntick(25);
  await waitFor(() => expect(toggle).toHaveBeenLastCalledWith("s1", false));
  expect(takeBack).not.toHaveBeenCalled();
});

it("keeps the tick when the purchase could not be taken back", async () => {
  vi.spyOn(ingredientService, "takeBackPurchase").mockRejectedValue(
    new Error("offline")
  );
  const toggle = await tickAndUntick(1);
  await waitFor(() => expect(notify).toHaveBeenCalledOnce());
  expect(notify.mock.calls[0][0]).toBe("Could not update the item");
  expect(toggle).toHaveBeenCalledExactlyOnceWith("s1", true);
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox");
  await waitFor(() => expect(checkbox.checked).toBe(true));
});

it.each([
  ["once when two tabs untick it together", 1, 1],
  ["after a page was closed while doing so", 11, 2],
])("takes a purchase back %s", async (_name, secondsLater, times) => {
  const takeBack = vi
    .spyOn(ingredientService, "takeBackPurchase")
    .mockReturnValueOnce(new Promise<never>(() => undefined))
    .mockResolvedValue({ kind: "deleted", ingredientId: "i2" });
  const toggle = await tickAndUntick(1);
  await waitFor(() => expect(takeBack).toHaveBeenCalledOnce());

  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + secondsLater * 1000);
  const other = within(render(<Shopping />).container);
  fireEvent.click(await other.findByRole("checkbox", { name: "Milk" }));
  if (times === 1) {
    await waitFor(() => expect(notify).toHaveBeenCalledOnce());
    expect(toggle).toHaveBeenCalledExactlyOnceWith("s1", true);
  } else {
    await waitFor(() => expect(toggle).toHaveBeenLastCalledWith("s1", false));
  }
  expect(takeBack).toHaveBeenCalledTimes(times);
});
