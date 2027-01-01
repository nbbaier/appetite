import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "../contexts/AuthContext";
import { usePantry } from "../contexts/PantryContext";
import { type RecipeMatchResult, recipeService } from "../lib/database";
import { handleApiError } from "../lib/errorUtils";

/** The API returns no more rows than this. The best matches come first. */
export const MATCH_LIMIT = 1000;

/**
 * How well every recipe matches the pantry, best first. Not filtered: that is
 * up to the page, so that its filters need no request. Loaded again whenever an
 * ingredient name is added to or removed from the pantry, on any device.
 */
export function usePantryMatches() {
  const { user } = useAuth();
  const userId = user?.id;
  const { ingredients, hasLoaded, loading: pantryLoading } = usePantry();
  // Null until a load succeeds, so that "unknown" is not mistaken for "none".
  const [matches, setMatches] = useState<RecipeMatchResult[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const latestLoadRef = useRef(0);

  // Quantities, dates and notes do not affect the matches.
  const pantryNames = useMemo(
    () =>
      JSON.stringify(ingredients.map((item) => item.name.toLowerCase()).sort()),
    [ingredients]
  );
  // If the pantry cannot be loaded, the matches still can.
  const isPantrySettled = hasLoaded || !pantryLoading;

  // Only the newest load counts: a slower, older one may be out of date.
  const reloadMatches = useCallback(async () => {
    if (!userId) {
      return;
    }
    latestLoadRef.current += 1;
    const loadId = latestLoadRef.current;
    setHasFailed(false);
    try {
      const loaded = await recipeService.getRecipeMatchesForPantry(userId, {
        limit: MATCH_LIMIT,
      });
      if (loadId === latestLoadRef.current) {
        setMatches(loaded);
      }
    } catch (error) {
      if (loadId === latestLoadRef.current) {
        console.error("Error loading recipe matches:", error);
        setHasFailed(true);
        toast.error("Could not update your recipe matches", {
          description: handleApiError(error),
        });
      }
    }
  }, [userId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the database compares against the pantry, so new names mean new matches
  useEffect(() => {
    if (isPantrySettled) {
      reloadMatches();
    }
    return () => {
      latestLoadRef.current += 1;
    };
  }, [isPantrySettled, pantryNames, reloadMatches]);

  const removeMatch = useCallback((recipeId: string) => {
    setMatches(
      (current) =>
        current?.filter((match) => match.recipe_id !== recipeId) ?? null
    );
  }, []);

  return { matches, hasFailed, reloadMatches, removeMatch };
}
