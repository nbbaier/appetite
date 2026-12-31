import { useMemo } from "react";
import { usePantry } from "../contexts/PantryContext";
import type { Ingredient } from "../types";

interface IngredientHistory {
  category: string;
  frequency: number;
  lastUsed: Date;
  name: string;
}

// One entry per name, most frequent first, then most recent
function buildHistory(ingredients: Ingredient[]): IngredientHistory[] {
  const historyMap = new Map<string, IngredientHistory>();

  for (const ingredient of ingredients) {
    const name = ingredient.name.toLowerCase();
    const existing = historyMap.get(name);

    if (existing) {
      existing.frequency += 1;
      if (new Date(ingredient.created_at) > existing.lastUsed) {
        existing.lastUsed = new Date(ingredient.created_at);
      }
    } else {
      historyMap.set(name, {
        name: ingredient.name,
        frequency: 1,
        lastUsed: new Date(ingredient.created_at),
        category: ingredient.category,
      });
    }
  }

  return Array.from(historyMap.values()).sort((a, b) => {
    if (b.frequency !== a.frequency) {
      return b.frequency - a.frequency;
    }
    return b.lastUsed.getTime() - a.lastUsed.getTime();
  });
}

export function useIngredientHistory() {
  const { ingredients, loading, loadIngredients } = usePantry();
  const history = useMemo(() => buildHistory(ingredients), [ingredients]);

  const getFrequentIngredients = (limit = 10) =>
    history
      .filter((item) => item.frequency > 1)
      .slice(0, limit)
      .map((item) => item.name);

  const getRecentIngredients = (limit = 10) =>
    [...history]
      .sort((a, b) => b.lastUsed.getTime() - a.lastUsed.getTime())
      .slice(0, limit)
      .map((item) => item.name);

  const getAllIngredientNames = () => history.map((item) => item.name);

  return {
    history,
    loading,
    getFrequentIngredients,
    getRecentIngredients,
    getAllIngredientNames,
    refreshHistory: loadIngredients,
  };
}
