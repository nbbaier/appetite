import { useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { usePantry } from "../contexts/PantryContext";
import { getFromCache, recipeService, startCacheLoad } from "../lib/database";
import type { Recipe } from "../types";

/**
 * Recipes for the "Add from Recipe" modal, loaded on demand. It also waits for
 * the pantry, because the modal only adds what the user does not already have.
 */
export function useRecipePicker() {
  const { user } = useAuth();
  const {
    loading: pantryLoading,
    hasLoaded: pantryLoaded,
    loadIngredients,
  } = usePantry();
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle"
  );
  // Per user: the cache outlives a sign-out in the same tab.
  const cacheKey = `recipes_all_${user?.id}`;
  const pantryFailed = !(pantryLoaded || pantryLoading);

  const loadRecipes = async () => {
    if (status === "loading") {
      return;
    }
    setStatus("loading");
    try {
      let allRecipes = getFromCache<Recipe[]>(cacheKey);
      if (!allRecipes) {
        const store = startCacheLoad<Recipe[]>(cacheKey);
        allRecipes = await recipeService.getAll();
        store(allRecipes);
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
