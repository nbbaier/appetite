import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useIngredientHistory } from "./useIngredientHistory";

const pantry = vi.hoisted(() => ({
  ingredients: [] as { category: string; created_at: string; name: string }[],
  loading: false,
  loadIngredients: vi.fn(),
}));
vi.mock("../contexts/PantryContext", () => ({ usePantry: () => pantry }));

const row = (name: string, created_at: string) => ({
  name,
  created_at,
  category: "Other",
});

it("derives names from the pantry context and follows its changes", () => {
  pantry.ingredients = [row("Rice", "2026-01-03"), row("Salt", "2026-01-02")];
  const { result, rerender } = renderHook(() => useIngredientHistory());
  expect(result.current.getAllIngredientNames()).toEqual(["Rice", "Salt"]);

  pantry.ingredients = [...pantry.ingredients, row("salt", "2026-01-01")];
  rerender();
  // Most frequent first, one entry per name
  expect(result.current.getAllIngredientNames()).toEqual(["Salt", "Rice"]);
  expect(pantry.loadIngredients).not.toHaveBeenCalled();
});
