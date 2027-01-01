import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  createMemoryRouter,
  MemoryRouter,
  RouterProvider,
} from "react-router-dom";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bookmarkService,
  clearCache,
  getFromCache,
  type RecipeMatchResult,
  recipeService,
  setToCache,
  shoppingListService,
} from "../lib/database";
import type { Recipe, RecipeWithDetails } from "../types";
import { Recipes } from "./Recipes";

const user = vi.hoisted(() => ({ id: "user1" }));
vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));
vi.mock("../contexts/PantryContext", () => ({
  usePantry: () => ({ hasLoaded: true, ingredients: [] }),
}));
vi.mock("lodash.throttle", () => ({ default: (fn: () => void) => fn }));
vi.mock("../lib/supabase", () => ({ supabase: {} }));

const PICKER_CACHE_KEY = "recipes_all_user1";

const recipe = (id: string): Recipe => ({
  id,
  title: `Recipe ${id}`,
  description: "Tasty",
  image_url: "",
  prep_time: 1,
  cook_time: 1,
  servings: 1,
  difficulty: "Easy",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  user_id: "user1",
});
const withDetails = (
  id: string,
  ingredientNames: string[] = [],
  steps: string[] = []
): RecipeWithDetails => ({
  recipe: recipe(id),
  ingredients: ingredientNames.map((name) => ({
    id: name,
    recipe_id: id,
    ingredient_name: name,
    quantity: 2,
    unit: "pieces",
  })),
  instructions: steps.map((instruction, index) => ({
    id: instruction,
    recipe_id: id,
    step_number: index + 1,
    instruction,
  })),
});
const match = (id: string): RecipeMatchResult => ({
  recipe_id: id,
  recipe_title: `Recipe ${id}`,
  match_percentage: 100,
  missing_ingredients: [],
});

const showSuccess = vi.spyOn(toast, "success");
const showError = vi.spyOn(toast, "error");
const getAll = vi.spyOn(recipeService, "getAll");
const getMatches = vi.spyOn(recipeService, "getRecipeMatchesForPantry");

beforeEach(() => {
  vi.clearAllMocks();
  clearCache();
  vi.stubGlobal("confirm", () => true);
  getAll.mockResolvedValue([recipe("a"), recipe("b")]);
  getMatches.mockResolvedValue([match("a")]);
  vi.spyOn(recipeService, "getIngredients").mockResolvedValue([]);
  vi.spyOn(recipeService, "getInstructions").mockResolvedValue([]);
  vi.spyOn(recipeService, "delete").mockResolvedValue(true);
  vi.spyOn(bookmarkService, "getUserBookmarks").mockResolvedValue([]);
  vi.spyOn(shoppingListService, "getAllLists").mockResolvedValue([]);
  vi.spyOn(console, "error").mockReturnValue(undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const pressEscape = () =>
  fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" });

async function deleteFromPage(id: string) {
  fireEvent.click(await screen.findByText(`Recipe ${id}`));
  fireEvent.click(await screen.findByRole("button", { name: "Delete Recipe" }));
  await waitFor(() => expect(screen.queryByText(`Recipe ${id}`)).toBeNull());
}

it("opens the recipe of a link from another page, once", async () => {
  const entry = { pathname: "/recipes", state: { openRecipe: recipe("b") } };
  const router = createMemoryRouter(
    [{ path: "/recipes", element: <Recipes /> }],
    { initialEntries: [entry] }
  );
  render(<RouterProvider router={router} />);
  const details = await screen.findByRole("dialog");
  expect(within(details).getByText("Recipe b")).toBeTruthy();
  expect(recipeService.getIngredients).toHaveBeenCalledWith("b");
  await waitFor(() => expect(router.state.location.state).toBeNull());
  pressEscape();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("adds a recipe without downloading the list or the matches again", async () => {
  render(<Recipes />, { wrapper: MemoryRouter });
  await screen.findByText("1 recipes");
  setToCache(PICKER_CACHE_KEY, [recipe("a"), recipe("b")]);
  vi.spyOn(recipeService, "create").mockResolvedValue(withDetails("c"));

  fireEvent.click(screen.getByRole("button", { name: /Add Recipe/ }));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "c" } });
  fireEvent.change(screen.getByLabelText("Description"), {
    target: { value: "Tasty" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));

  await screen.findByText("Recipe c");
  await waitFor(() => expect(screen.queryByLabelText("Title")).toBeNull());
  expect(getAll).toHaveBeenCalledTimes(1);
  expect(getMatches).toHaveBeenCalledTimes(1);
  expect(getFromCache(PICKER_CACHE_KEY)).toBeUndefined();
});

it("keeps the matches when an unlisted recipe is deleted", async () => {
  render(<Recipes />, { wrapper: MemoryRouter });
  await screen.findByText("1 recipes");
  setToCache(PICKER_CACHE_KEY, [recipe("a"), recipe("b")]);
  await deleteFromPage("b");
  expect(getAll).toHaveBeenCalledTimes(1);
  expect(getMatches).toHaveBeenCalledTimes(1);
  expect(getFromCache(PICKER_CACHE_KEY)).toBeUndefined();
});

it("reloads only the matches when a listed recipe is deleted", async () => {
  render(<Recipes />, { wrapper: MemoryRouter });
  await screen.findByText("1 recipes");
  getMatches.mockResolvedValue([]);
  await deleteFromPage("a");
  await screen.findByText("0 recipes");
  expect(getMatches).toHaveBeenCalledTimes(2);
  expect(getAll).toHaveBeenCalledTimes(1);
});

it("ignores matches that were requested before a delete", async () => {
  let respond: (matches: RecipeMatchResult[]) => void = vi.fn();
  getMatches.mockReturnValueOnce(
    new Promise((resolve) => {
      respond = resolve;
    })
  );
  getMatches.mockResolvedValueOnce([match("b"), match("c")]);
  render(<Recipes />, { wrapper: MemoryRouter });
  await deleteFromPage("a");
  await screen.findByText("2 recipes");
  await act(async () => respond([match("a")]));
  expect(screen.getByText("2 recipes")).toBeTruthy();
});

it("keeps the form as typed when a save fails, and saves on retry", async () => {
  let fail: (error: Error) => void = vi.fn();
  const create = vi.spyOn(recipeService, "create").mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      fail = reject;
    })
  );
  create.mockClear();
  render(<Recipes />, { wrapper: MemoryRouter });
  fireEvent.click(await screen.findByRole("button", { name: /Add Recipe/ }));
  const title = screen.getByLabelText<HTMLInputElement>("Title");
  fireEvent.change(title, { target: { value: "Soup" } });
  fireEvent.change(screen.getByLabelText("Description"), {
    target: { value: "Tasty" },
  });
  fireEvent.submit(title);
  await screen.findByRole("button", { name: "Saving..." });
  fireEvent.submit(title);
  pressEscape();
  const button = screen.getByRole<HTMLButtonElement>("button", {
    name: "Saving...",
  });
  expect(button.disabled).toBe(true);
  await waitFor(() => expect(create).toHaveBeenCalled());

  await act(async () => fail(new TypeError("Failed to fetch")));
  expect(create).toHaveBeenCalledTimes(1);
  expect(showError).toHaveBeenCalledOnce();
  expect(showError).toHaveBeenCalledWith("Could not add the recipe", {
    description:
      "Could not reach the server. Check your connection and try again.",
  });
  expect(screen.getByLabelText<HTMLInputElement>("Title").value).toBe("Soup");

  create.mockResolvedValueOnce(withDetails("c"));
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  await screen.findByText("Recipe c");
  expect(screen.queryByLabelText("Title")).toBeNull();
  expect(showError).toHaveBeenCalledOnce();
});

it.each([
  ["fails", () => Promise.reject(new Error("offline"))],
  ["removes no row", () => Promise.resolve(false)],
])("keeps the recipe open when a delete %s", async (_case, respond) => {
  vi.spyOn(recipeService, "delete").mockImplementationOnce(respond);
  render(<Recipes />, { wrapper: MemoryRouter });
  fireEvent.click(await screen.findByText("Recipe a"));
  fireEvent.click(await screen.findByRole("button", { name: "Delete Recipe" }));

  await waitFor(() => expect(showError).toHaveBeenCalledOnce());
  expect(showSuccess).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Delete Recipe" }));
  await waitFor(() => expect(showSuccess).toHaveBeenCalledOnce());
  expect(screen.queryByText("Recipe a")).toBeNull();
  expect(showError).toHaveBeenCalledOnce();
});

it("reports a failed bookmark once", async () => {
  vi.spyOn(bookmarkService, "addBookmark").mockRejectedValue(
    new Error("offline")
  );
  render(<Recipes />, { wrapper: MemoryRouter });
  fireEvent.click(await screen.findByText("Recipe a"));
  fireEvent.click(
    await screen.findByRole("button", { name: "Add to bookmarks" })
  );
  await waitFor(() => expect(showError).toHaveBeenCalledOnce());
  expect(screen.getByRole("button", { name: "Add to bookmarks" })).toBeTruthy();
});

it("edits a recipe from what is stored now, and shows the result", async () => {
  const getDetails = vi
    .spyOn(recipeService, "getWithDetails")
    .mockResolvedValue(withDetails("b", ["Egg", "Leek"], ["Chop", "Fry"]));
  const update = vi.spyOn(recipeService, "update").mockResolvedValue({
    ...withDetails("b", ["Leek"], ["Fry", "Chop"]),
    recipe: { ...recipe("b"), title: "Fried leek" },
  });
  render(<Recipes />, { wrapper: MemoryRouter });
  await screen.findByText("1 recipes");
  setToCache(PICKER_CACHE_KEY, [recipe("a"), recipe("b")]);
  fireEvent.click(screen.getByText("Recipe b"));
  await screen.findByText("No ingredients listed for this recipe.");

  fireEvent.click(screen.getByRole("button", { name: "Edit Recipe" }));
  const title = await screen.findByLabelText<HTMLInputElement>("Title");
  expect(getDetails).toHaveBeenCalledWith("b");
  expect(title.value).toBe("Recipe b");
  fireEvent.change(title, { target: { value: "Fried leek" } });
  fireEvent.click(screen.getByRole("button", { name: "Remove ingredient 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Move step 2 up" }));
  getMatches.mockResolvedValue([match("a"), match("b")]);
  fireEvent.click(screen.getByRole("button", { name: "Update" }));

  // The open details show the saved lists, and the matches are loaded again.
  await screen.findByText("Leek");
  expect(screen.queryByLabelText("Title")).toBeNull();
  expect(
    screen.getAllByText(/^(?:Fry|Chop)$/).map((e) => e.textContent)
  ).toEqual(["Fry", "Chop"]);
  await screen.findByText("2 recipes");
  expect(update.mock.lastCall?.[0]).toBe("b");
  expect(update.mock.lastCall?.[1]).toMatchObject({
    title: "Fried leek",
    ingredients: [
      { ingredient_name: "Leek", quantity: 2, unit: "pieces", notes: "" },
    ],
    instructions: [{ instruction: "Fry" }, { instruction: "Chop" }],
  });
  expect(getMatches).toHaveBeenCalledTimes(2);
  expect(getAll).toHaveBeenCalledTimes(1);
  expect(getFromCache(PICKER_CACHE_KEY)).toBeUndefined();
});

it.each([
  ["cannot be loaded", () => Promise.reject(new Error("offline"))],
  ["is gone", () => Promise.resolve(null)],
])("does not open the edit form when the recipe %s", async (_case, respond) => {
  vi.spyOn(recipeService, "getWithDetails").mockImplementation(respond);
  render(<Recipes />, { wrapper: MemoryRouter });
  fireEvent.click(await screen.findByText("Recipe a"));
  fireEvent.click(await screen.findByRole("button", { name: "Edit Recipe" }));
  await waitFor(() => expect(showError).toHaveBeenCalledOnce());
  expect(screen.queryByLabelText("Title")).toBeNull();
  expect(screen.getByRole("button", { name: "Edit Recipe" })).toBeTruthy();
});

it("offers no edit or delete for a shared recipe", async () => {
  getAll.mockResolvedValue([{ ...recipe("a"), user_id: null }]);
  render(<Recipes />, { wrapper: MemoryRouter });
  fireEvent.click(await screen.findByText("Recipe a"));
  await screen.findByText("No ingredients listed for this recipe.");
  expect(screen.queryByRole("button", { name: "Edit Recipe" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Delete Recipe" })).toBeNull();
});

it.each([
  ["Add to Shopping List", /Add missing ingredients/],
  ["Create Leftover", "Create Leftover"],
])(
  "Escape and a click outside close only %s, not the details",
  async (title, opener) => {
    vi.spyOn(recipeService, "getIngredients").mockResolvedValue(
      withDetails("a", ["Egg"]).ingredients
    );
    vi.spyOn(shoppingListService, "getAllLists").mockResolvedValue([
      { id: "l1", user_id: "user1", name: "Weekly" },
    ] as never);
    render(<Recipes />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByText("Recipe a"));
    const openButton = await screen.findByRole("button", { name: opener });

    openButton.focus();
    fireEvent.click(openButton);
    expect(screen.getByRole("dialog", { name: title })).toBeTruthy();
    pressEscape();
    expect(screen.getByRole("dialog", { name: "Recipe a" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(openButton));

    fireEvent.click(openButton);
    const overlay = screen.getByRole("dialog", { name: title })
      .parentElement as HTMLElement;
    fireEvent.pointerDown(overlay);
    fireEvent.click(overlay);
    expect(screen.getByRole("dialog", { name: "Recipe a" })).toBeTruthy();

    pressEscape();
    expect(screen.queryByRole("dialog")).toBeNull();
  }
);

it("goes back to the edit button when the edit form is closed", async () => {
  vi.spyOn(recipeService, "getWithDetails").mockResolvedValue(withDetails("a"));
  render(<Recipes />, { wrapper: MemoryRouter });
  fireEvent.click(await screen.findByText("Recipe a"));
  const edit = await screen.findByRole("button", { name: "Edit Recipe" });
  await screen.findByText("No ingredients listed for this recipe.");
  edit.focus();
  fireEvent.click(edit);
  await screen.findByRole("dialog", { name: "Edit Recipe" });
  expect(document.activeElement).toBe(screen.getByLabelText("Title"));
  pressEscape();
  expect(screen.getByRole("dialog", { name: "Recipe a" })).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(edit));
});

it("does not open the edit form after the details were closed", async () => {
  let respond: (recipe: RecipeWithDetails) => void = vi.fn();
  vi.spyOn(recipeService, "getWithDetails").mockReturnValue(
    new Promise((resolve) => {
      respond = resolve;
    })
  );
  render(<Recipes />, { wrapper: MemoryRouter });
  fireEvent.click(await screen.findByText("Recipe a"));
  await screen.findByText("No ingredients listed for this recipe.");
  fireEvent.click(screen.getByRole("button", { name: "Edit Recipe" }));
  pressEscape();
  await act(async () => respond(withDetails("a")));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("says that the recipes could not be loaded, and can retry", async () => {
  getAll.mockRejectedValue(new TypeError("Failed to fetch"));
  render(<Recipes />, { wrapper: MemoryRouter });
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Couldn't load your recipes.");
  expect(screen.queryByText("No recipes found")).toBeNull();
  expect(showError).not.toHaveBeenCalled();

  getAll.mockResolvedValue([recipe("a")]);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Recipe a");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps Add Recipe in the bar that stays in view", async () => {
  render(<Recipes />, { wrapper: MemoryRouter });
  const button = await screen.findByRole("button", { name: /Add Recipe/ });
  const bar = button.closest("[data-page-bar]");
  expect(bar?.className).toContain("sticky top-0");
});

it("lists more recipes when the end comes near, and fewer after a filter", async () => {
  let reachEnd: () => void = vi.fn();
  const observe = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      disconnect = vi.fn();
      observe = observe;
      constructor(report: (entries: { isIntersecting: boolean }[]) => void) {
        reachEnd = () => report([{ isIntersecting: true }]);
      }
    }
  );
  getAll.mockResolvedValue(
    Array.from({ length: 40 }, (_, index) => recipe(`${index}`))
  );
  render(<Recipes />, { wrapper: MemoryRouter });
  await screen.findByText("Recipe 0");
  const countCards = () =>
    screen.getAllByRole("button", { name: /^Bookmark Recipe/ }).length;
  for (const count of [12, 24, 36, 40]) {
    expect(countCards()).toBe(count);
    act(() => reachEnd());
  }
  // Observed again after each page, until everything is listed
  expect(observe).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole("button", { name: "Load More" })).toBeNull();

  fireEvent.change(screen.getByDisplayValue("All Difficulties"), {
    target: { value: "Easy" },
  });
  expect(countCards()).toBe(12);
});
