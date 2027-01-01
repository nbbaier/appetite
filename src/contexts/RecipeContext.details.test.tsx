import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { bookmarkService, recipeService } from "../lib/database";
import type { RecipeInput } from "../lib/validation";
import type { Recipe, RecipeIngredient } from "../types";
import { RecipeProvider, useRecipe } from "./RecipeContext";

const auth = vi.hoisted(() => ({ user: { id: "user1" } }));
vi.mock("./AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../lib/supabase", () => ({ supabase: {} }));

const recipe = (id: string): Recipe => ({
  id,
  title: id,
  description: "",
  image_url: "",
  prep_time: 0,
  cook_time: 0,
  servings: 1,
  difficulty: "Easy",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  user_id: "user1",
});
const ingredient = (recipeId: string): RecipeIngredient => ({
  id: recipeId,
  recipe_id: recipeId,
  ingredient_name: `For ${recipeId}`,
  quantity: 1,
  unit: "",
});

const getIngredients = vi.spyOn(recipeService, "getIngredients");

beforeEach(() => {
  vi.spyOn(recipeService, "getAll").mockResolvedValue([]);
  vi.spyOn(recipeService, "getInstructions").mockResolvedValue([]);
  vi.spyOn(bookmarkService, "getUserBookmarks").mockResolvedValue([]);
  vi.spyOn(console, "error").mockReturnValue(undefined);
  getIngredients.mockImplementation(async (id) => [ingredient(id)]);
});

async function renderRecipes() {
  const view = renderHook(() => useRecipe(), { wrapper: RecipeProvider });
  await act(async () => undefined);
  return view;
}

function holdNextIngredients() {
  let respond: (rows: RecipeIngredient[]) => void = vi.fn();
  getIngredients.mockReturnValueOnce(
    new Promise((resolve) => {
      respond = resolve;
    })
  );
  return (rows: RecipeIngredient[]) => act(async () => respond(rows));
}

it("never shows the previous recipe's lists when loading fails", async () => {
  const { result } = await renderRecipes();
  await act(() => result.current.loadRecipeDetails(recipe("a")));
  expect(result.current.recipeIngredients).toEqual([ingredient("a")]);

  getIngredients.mockRejectedValueOnce(new Error("offline"));
  await act(() => result.current.loadRecipeDetails(recipe("b")));
  expect(result.current.selectedRecipe?.id).toBe("b");
  expect(result.current.recipeIngredients).toEqual([]);
  expect(result.current.detailsStatus).toBe("error");

  await act(() => result.current.loadRecipeDetails(recipe("b")));
  expect(result.current.recipeIngredients).toEqual([ingredient("b")]);
  expect(result.current.detailsStatus).toBe("ready");
});

it("ignores slow details of a recipe opened earlier", async () => {
  const { result } = await renderRecipes();
  const respond = holdNextIngredients();
  act(() => {
    result.current.loadRecipeDetails(recipe("a"));
  });
  expect(result.current.detailsStatus).toBe("loading");
  expect(result.current.loading).toBe(false);
  await act(() => result.current.loadRecipeDetails(recipe("b")));
  await respond([ingredient("a")]);
  expect(result.current.recipeIngredients).toEqual([ingredient("b")]);
});

it("ignores slow details that are older than a save", async () => {
  const { result } = await renderRecipes();
  const respond = holdNextIngredients();
  act(() => {
    result.current.loadRecipeDetails(recipe("a"));
  });
  const edited = { ...ingredient("a"), ingredient_name: "Edited" };
  vi.spyOn(recipeService, "update").mockResolvedValue({
    recipe: recipe("a"),
    ingredients: [edited],
    instructions: [],
  });
  await act(() => result.current.updateRecipe("a", {} as RecipeInput));
  await respond([ingredient("a")]);
  expect(result.current.recipeIngredients).toEqual([edited]);
  expect(result.current.detailsStatus).toBe("ready");
});
