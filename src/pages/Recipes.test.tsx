import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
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
import type { Recipe } from "../types";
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

async function deleteFromPage(id: string) {
  fireEvent.click(await screen.findByText(`Recipe ${id}`));
  fireEvent.click(await screen.findByRole("button", { name: "Delete Recipe" }));
  await waitFor(() => expect(screen.queryByText(`Recipe ${id}`)).toBeNull());
}

it("adds a recipe without downloading the list or the matches again", async () => {
  render(<Recipes />);
  await screen.findByText("1 recipes");
  setToCache(PICKER_CACHE_KEY, [recipe("a"), recipe("b")]);
  vi.spyOn(recipeService, "create").mockResolvedValue(recipe("c"));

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
  render(<Recipes />);
  await screen.findByText("1 recipes");
  setToCache(PICKER_CACHE_KEY, [recipe("a"), recipe("b")]);
  await deleteFromPage("b");
  expect(getAll).toHaveBeenCalledTimes(1);
  expect(getMatches).toHaveBeenCalledTimes(1);
  expect(getFromCache(PICKER_CACHE_KEY)).toBeUndefined();
});

it("reloads only the matches when a listed recipe is deleted", async () => {
  render(<Recipes />);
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
  render(<Recipes />);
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
  render(<Recipes />);
  fireEvent.click(await screen.findByRole("button", { name: /Add Recipe/ }));
  const title = screen.getByLabelText<HTMLInputElement>("Title");
  fireEvent.change(title, { target: { value: "Soup" } });
  fireEvent.change(screen.getByLabelText("Description"), {
    target: { value: "Tasty" },
  });
  fireEvent.submit(title);
  fireEvent.submit(title);
  fireEvent.keyDown(window, { key: "Escape" });
  const button = screen.getByRole<HTMLButtonElement>("button", {
    name: "Saving...",
  });
  expect(button.disabled).toBe(true);

  await act(async () => fail(new TypeError("Failed to fetch")));
  expect(create).toHaveBeenCalledTimes(1);
  expect(showError).toHaveBeenCalledOnce();
  expect(showError).toHaveBeenCalledWith("Could not add the recipe", {
    description:
      "Could not reach the server. Check your connection and try again.",
  });
  expect(screen.getByLabelText<HTMLInputElement>("Title").value).toBe("Soup");

  create.mockResolvedValueOnce(recipe("c"));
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
  render(<Recipes />);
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
  render(<Recipes />);
  fireEvent.click(await screen.findByText("Recipe a"));
  fireEvent.click(
    await screen.findByRole("button", { name: "Add to bookmarks" })
  );
  await waitFor(() => expect(showError).toHaveBeenCalledOnce());
  expect(screen.getByRole("button", { name: "Add to bookmarks" })).toBeTruthy();
});
