import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { bookmarkService, recipeService } from "../lib/database";
import type { RecipeInput } from "../lib/validation";
import type { Recipe, RecipeWithDetails } from "../types";
import { RecipeProvider, useRecipe } from "./RecipeContext";

const auth = vi.hoisted(() => ({ user: { id: "user1" } }));
vi.mock("./AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../lib/database", () => ({
  bookmarkService: {
    addBookmark: vi.fn(),
    getUserBookmarks: vi.fn(),
    removeBookmark: vi.fn(),
  },
  recipeService: {
    create: vi.fn(),
    delete: vi.fn(),
    getAll: vi.fn(),
    update: vi.fn(),
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

const recipe = (id: string, day: number, title = id): Recipe => ({
  id,
  title,
  description: "",
  image_url: "",
  prep_time: 0,
  cook_time: 0,
  servings: 1,
  difficulty: "Easy",
  created_at: `2026-01-0${day}T00:00:00Z`,
  updated_at: `2026-01-0${day}T00:00:00Z`,
  user_id: "user1",
});
const saved = (value: Recipe): RecipeWithDetails => ({
  recipe: value,
  ingredients: [],
  instructions: [],
});
// What is sent does not matter here: the lists show what the database returns.
const input = {} as RecipeInput;
const newest = recipe("newest", 3);
const middle = recipe("middle", 2);
const oldest = recipe("oldest", 1);

const getAll = vi.mocked(recipeService.getAll);
const getUserBookmarks = vi.mocked(bookmarkService.getUserBookmarks);
let downloads: ReturnType<typeof deferred<Recipe[]>>[];

beforeEach(() => {
  vi.resetAllMocks();
  auth.user = { id: "user1" };
  downloads = [];
  getAll.mockImplementation(() => {
    const download = deferred<Recipe[]>();
    downloads.push(download);
    return download.promise;
  });
  getUserBookmarks.mockResolvedValue([oldest.id]);
});

const renderRecipes = () =>
  renderHook(() => useRecipe(), { wrapper: RecipeProvider });

async function renderLoaded(recipes: Recipe[]) {
  const view = renderRecipes();
  await act(async () => downloads[0].resolve(recipes));
  return view;
}

it("shows each saved change in place without another download", async () => {
  const { result } = await renderLoaded([newest, oldest]);
  vi.mocked(recipeService.create).mockResolvedValue(saved(middle));
  await act(() => result.current.addRecipe(input));
  expect(result.current.recipes).toEqual([newest, middle, oldest]);

  const renamed = { ...middle, title: "Renamed" };
  vi.mocked(recipeService.update).mockResolvedValue(saved(renamed));
  await act(() => result.current.updateRecipe(middle.id, input));
  expect(result.current.recipes).toEqual([newest, renamed, oldest]);

  vi.mocked(recipeService.delete).mockResolvedValue(true);
  await act(() => result.current.deleteRecipe(oldest.id));
  expect(result.current.recipes).toEqual([newest, renamed]);
  expect(result.current.bookmarkedRecipes).toEqual([]);

  await act(() => result.current.toggleBookmark(newest.id));
  expect(result.current.bookmarkedRecipes).toEqual([newest.id]);
  expect(getAll).toHaveBeenCalledTimes(1);
  expect(getUserBookmarks).toHaveBeenCalledTimes(1);
});

it("shows a change only once it is saved, and never if it fails", async () => {
  const { result } = await renderLoaded([oldest]);
  const write = deferred<RecipeWithDetails>();
  const offline = new Error("offline");
  vi.mocked(recipeService.create).mockReturnValue(write.promise);
  vi.mocked(recipeService.update).mockRejectedValue(offline);
  vi.mocked(recipeService.delete).mockRejectedValue(offline);
  vi.mocked(bookmarkService.removeBookmark).mockRejectedValueOnce(offline);

  let adding: Promise<unknown> = Promise.resolve();
  act(() => {
    adding = result.current.addRecipe(input);
  });
  expect(result.current.recipes).toEqual([oldest]);
  await act(async () => {
    write.reject(offline);
    await expect(adding).rejects.toBe(offline);
  });
  await act(async () => {
    const { current } = result;
    await expect(current.updateRecipe(oldest.id, input)).rejects.toBe(offline);
    await expect(current.deleteRecipe(oldest.id)).rejects.toBe(offline);
    await expect(current.toggleBookmark(oldest.id)).rejects.toBe(offline);
  });

  expect(result.current.recipes).toEqual([oldest]);
  expect(result.current.bookmarkedRecipes).toEqual([oldest.id]);
  expect(getAll).toHaveBeenCalledTimes(1);
});

it("keeps changes saved while an older download is still running", async () => {
  const { result, rerender } = await renderLoaded([middle, oldest]);
  const bookmarks = deferred<string[]>();
  getUserBookmarks.mockReturnValue(bookmarks.promise);
  auth.user = { id: "user1" }; // A token refresh starts a second download.
  rerender();
  expect(getAll).toHaveBeenCalledTimes(2);

  vi.mocked(recipeService.create).mockResolvedValue(saved(newest));
  vi.mocked(recipeService.delete).mockResolvedValue(true);
  await act(() => result.current.addRecipe(input));
  await act(() => result.current.deleteRecipe(oldest.id));
  await act(async () => downloads[1].resolve([middle, oldest]));
  expect(result.current.recipes).toEqual([newest, middle]);

  await act(() => result.current.toggleBookmark(middle.id));
  await act(async () => bookmarks.resolve([oldest.id]));
  expect(result.current.bookmarkedRecipes).toEqual([middle.id]);
  expect(result.current.loading).toBe(false);
  expect(getAll).toHaveBeenCalledTimes(2);
});

it("ignores an older download that arrives after a newer one", async () => {
  const { result } = renderRecipes();
  act(() => {
    result.current.loadRecipes();
  });
  await act(async () => downloads[1].resolve([newest]));
  await act(async () => downloads[0].resolve([oldest]));
  expect(result.current.recipes).toEqual([newest]);
});

it("reloads after a delete that removed no row", async () => {
  const { result } = await renderLoaded([newest, oldest]);
  vi.mocked(recipeService.delete).mockResolvedValue(false);
  let deleting = Promise.resolve(true);
  await act(async () => {
    deleting = result.current.deleteRecipe(oldest.id);
  });
  await act(async () => downloads[1].resolve([newest, oldest]));
  expect(await deleting).toBe(false);
  expect(result.current.recipes).toEqual([newest, oldest]);
});

it.each([
  ["keeps", "is still listed", [newest, oldest], oldest],
  ["closes", "turns out to be gone", [newest], null],
])(
  "%s the open recipe if no row was deleted and it %s",
  async (_verb, _state, latest, selected) => {
    const { result } = await renderLoaded([newest, oldest]);
    act(() => result.current.setSelectedRecipe(oldest));
    vi.mocked(recipeService.delete).mockResolvedValue(false);
    await act(async () => {
      result.current.deleteRecipe(oldest.id);
    });
    await act(async () => downloads[1].resolve(latest));
    expect(result.current.selectedRecipe).toEqual(selected);
  }
);

it("retries a failed download after the next saved change", async () => {
  const consoleError = vi.spyOn(console, "error").mockReturnValue(undefined);
  const { result } = renderRecipes();
  await act(async () => downloads[0].reject(new Error("offline")));
  vi.mocked(recipeService.create).mockResolvedValue(saved(newest));
  await act(() => result.current.addRecipe(input));
  await act(async () => downloads[1].resolve([newest, oldest]));
  expect(result.current.recipes).toEqual([newest, oldest]);
  consoleError.mockRestore();
});

it("shows the saved ingredients and steps of the open recipe", async () => {
  const { result } = await renderLoaded([middle, oldest]);
  act(() => result.current.setSelectedRecipe(oldest));
  const egg = {
    id: "i1",
    recipe_id: oldest.id,
    ingredient_name: "Egg",
    quantity: 1,
    unit: "pieces",
  };
  const step = {
    id: "s1",
    recipe_id: oldest.id,
    step_number: 1,
    instruction: "Boil",
  };
  const renamed = { ...oldest, title: "Renamed" };
  vi.mocked(recipeService.update).mockResolvedValue({
    recipe: renamed,
    ingredients: [egg],
    instructions: [step],
  });
  await act(() => result.current.updateRecipe(oldest.id, input));
  expect(result.current.selectedRecipe).toEqual(renamed);
  expect(result.current.recipeIngredients).toEqual([egg]);
  expect(result.current.recipeInstructions).toEqual([step]);

  vi.mocked(recipeService.update).mockResolvedValue(saved(middle));
  await act(() => result.current.updateRecipe(middle.id, input));
  expect(result.current.selectedRecipe).toEqual(renamed);
  expect(result.current.recipeIngredients).toEqual([egg]);
});

it("keeps a loaded list when a refresh fails", async () => {
  const consoleError = vi.spyOn(console, "error").mockReturnValue(undefined);
  const { result } = renderRecipes();
  await act(async () => downloads[0].reject(new Error("offline")));
  expect(result.current.hasLoaded).toBe(false);

  act(() => {
    result.current.loadRecipes();
  });
  await act(async () => downloads[1].resolve([oldest]));
  expect(result.current.hasLoaded).toBe(true);

  act(() => {
    result.current.loadRecipes();
  });
  await act(async () => downloads[2].reject(new Error("offline")));
  expect(result.current).toMatchObject({ hasLoaded: true, recipes: [oldest] });
  consoleError.mockRestore();
});

it("shows the newest recipes while the rest of a long list loads", async () => {
  const bookmarks = deferred<string[]>();
  getUserBookmarks.mockReturnValueOnce(bookmarks.promise);
  const { result } = renderRecipes();
  await act(async () => getAll.mock.calls[0][0]?.([newest]));
  // Without its bookmarks the list would offer to add one that is there.
  expect(result.current.loading).toBe(true);
  await act(async () => bookmarks.resolve([newest.id]));
  expect(result.current).toMatchObject({
    recipes: [newest],
    bookmarkedRecipes: [newest.id],
    loading: false,
    hasLoaded: true,
  });
  await act(async () => downloads[0].resolve([newest, oldest]));
  expect(result.current.recipes).toEqual([newest, oldest]);

  // A reload must not shorten the list that is on screen.
  act(() => {
    result.current.loadRecipes();
  });
  await act(async () => getAll.mock.calls[1][0]?.([newest]));
  expect(result.current.recipes).toEqual([newest, oldest]);
});

it("does not pass off a part of the list as all of it", async () => {
  vi.spyOn(console, "error").mockReturnValue(undefined);
  const { result } = renderRecipes();
  await act(async () => getAll.mock.calls[0][0]?.([newest]));
  await act(async () => downloads[0].reject(new Error("offline")));
  expect(result.current.recipes).toEqual([newest]);
  expect(result.current.hasLoaded).toBe(false);
});
