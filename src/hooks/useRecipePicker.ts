import { useState } from "react";
import { usePantry } from "../contexts/PantryContext";
import { getFromCache, recipeService, setToCache } from "../lib/database";
import type { Recipe } from "../types";

const RECIPES_CACHE_KEY = "recipes_all";

/**
 * Recipes for the "Add from Recipe" modal, loaded on demand. It also waits for
 * the pantry, because the modal only adds what the user does not already have.
 */
export function useRecipePicker() {
  const {
    loading: pantryLoading,
    hasLoaded: pantryLoaded,
    loadIngredients,
  } = usePantry();
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle"
  );
  const pantryFailed = !(pantryLoaded || pantryLoading);

  const loadRecipes = async () => {
    if (status === "loading") {
      return;
    }
    setStatus("loading");
    try {
      let allRecipes = getFromCache<Recipe[]>(RECIPES_CACHE_KEY);
      if (!allRecipes) {
        allRecipes = await recipeService.getAll();
        setToCache(RECIPES_CACHE_KEY, allRecipes);
      }
      setRecipes(allRecipes);
      setStatus("ready");
    } catch (error) {
      console.error("Error loading recipes:", error);
      setStatus("error");
    }
  };

  const load = () => {
    loadRecipes();
    if (pantryFailed) {
      loadIngredients();
    }
  };

  return {
    recipes,
    loading: status === "loading" || !(pantryLoaded || pantryFailed),
    error: status === "error" || pantryFailed,
    load,
  };
}
