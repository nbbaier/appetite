import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { bookmarkService, recipeService } from "../lib/database";
import type { Recipe, RecipeIngredient, RecipeInstruction } from "../types";
import { useAuth } from "./AuthContext";

interface RecipeContextType {
  addRecipe: (
    recipe: Omit<Recipe, "id" | "created_at" | "updated_at">
  ) => Promise<void>;
  bookmarkedRecipes: string[];
  deleteRecipe: (id: string) => Promise<void>;
  loading: boolean;
  loadRecipeDetails: (recipe: Recipe) => Promise<void>;
  loadRecipes: () => Promise<void>;
  recipeIngredients: RecipeIngredient[];
  recipeInstructions: RecipeInstruction[];
  recipes: Recipe[];
  selectedRecipe: Recipe | null;
  setSelectedRecipe: React.Dispatch<React.SetStateAction<Recipe | null>>;
  toggleBookmark: (recipeId: string) => Promise<void>;
  updateRecipe: (id: string, updates: Partial<Recipe>) => Promise<void>;
}

/** How a saved change affects a downloaded list. Must be safe to apply twice. */
interface SavedChange {
  bookmarks: (recipeIds: string[]) => string[];
  recipes: (recipes: Recipe[]) => Recipe[];
}

const NO_CHANGE: SavedChange = {
  bookmarks: (recipeIds) => recipeIds,
  recipes: (recipes) => recipes,
};

// Same place as in recipeService.getAll: newest first.
function insertRecipe(recipes: Recipe[], saved: Recipe): Recipe[] {
  const others = recipes.filter((recipe) => recipe.id !== saved.id);
  const savedAt = Date.parse(saved.created_at);
  const index = others.findIndex(
    (recipe) => Date.parse(recipe.created_at) <= savedAt
  );
  const position = index === -1 ? others.length : index;
  return [...others.slice(0, position), saved, ...others.slice(position)];
}

const RecipeContext = createContext<RecipeContextType | undefined>(undefined);

export const RecipeProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [bookmarkedRecipes, setBookmarkedRecipes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [recipeIngredients, setRecipeIngredients] = useState<
    RecipeIngredient[]
  >([]);
  const [recipeInstructions, setRecipeInstructions] = useState<
    RecipeInstruction[]
  >([]);

  // Loads are numbered so a slow, older response never replaces newer data.
  const latestLoadRef = useRef(0);
  const appliedLoadRef = useRef(0);
  const pendingLoadsRef = useRef(0);
  const lastLoadFailedRef = useRef(false);
  const changesDuringLoadsRef = useRef<(SavedChange & { loadId: number })[]>(
    []
  );

  // Never turns `loading` on. The newest load turns it off.
  const refreshRecipes = useCallback(async () => {
    latestLoadRef.current += 1;
    const loadId = latestLoadRef.current;
    pendingLoadsRef.current += 1;
    // This load may have read the tables before these changes were saved.
    const getChanges = () =>
      changesDuringLoadsRef.current.filter((change) => change.loadId >= loadId);
    try {
      const data = await recipeService.getAll();
      if (loadId < appliedLoadRef.current) {
        return;
      }
      appliedLoadRef.current = loadId;
      // Only show public (user_id is null) or current user's recipes
      const filtered = data.filter(
        (r) => r.user_id === null || (user && r.user_id === user.id)
      );
      setRecipes(
        getChanges().reduce((list, change) => change.recipes(list), filtered)
      );
      if (user) {
        const bookmarks = await bookmarkService.getUserBookmarks(user.id);
        if (loadId === appliedLoadRef.current) {
          setBookmarkedRecipes(
            getChanges().reduce(
              (ids, change) => change.bookmarks(ids),
              bookmarks
            )
          );
        }
      } else {
        setBookmarkedRecipes([]);
      }
      lastLoadFailedRef.current = false;
    } catch (error) {
      console.error("Error loading recipes:", error);
      // An older load that fails after a newer one succeeded does not matter.
      if (loadId >= appliedLoadRef.current) {
        lastLoadFailedRef.current = true;
      }
    } finally {
      pendingLoadsRef.current -= 1;
      if (pendingLoadsRef.current === 0) {
        changesDuringLoadsRef.current = [];
      }
      if (loadId === latestLoadRef.current) {
        setLoading(false);
      }
    }
  }, [user]);

  const loadRecipes = useCallback(async () => {
    setLoading(true);
    await refreshRecipes();
  }, [refreshRecipes]);

  // Shows a change that the database has confirmed, without a new download.
  const applySavedChange = useCallback(
    (change: Partial<SavedChange>) => {
      const { recipes: changeRecipes, bookmarks: changeBookmarks } = {
        ...NO_CHANGE,
        ...change,
      };
      setRecipes(changeRecipes);
      setBookmarkedRecipes(changeBookmarks);
      if (pendingLoadsRef.current > 0) {
        changesDuringLoadsRef.current.push({
          loadId: latestLoadRef.current,
          recipes: changeRecipes,
          bookmarks: changeBookmarks,
        });
      } else if (lastLoadFailedRef.current) {
        // The rest of the list is missing or out of date.
        refreshRecipes();
      }
    },
    [refreshRecipes]
  );

  const loadRecipeDetails = useCallback(async (recipe: Recipe) => {
    setSelectedRecipe(recipe);
    setLoading(true);
    try {
      const [ingredients, instructions] = await Promise.all([
        recipeService.getIngredients(recipe.id),
        recipeService.getInstructions(recipe.id),
      ]);
      setRecipeIngredients(ingredients);
      setRecipeInstructions(instructions);
    } catch (error) {
      console.error("Error loading recipe details:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  const toggleBookmark = useCallback(
    async (recipeId: string) => {
      if (!user) {
        return;
      }
      try {
        if (bookmarkedRecipes.includes(recipeId)) {
          await bookmarkService.removeBookmark(user.id, recipeId);
          applySavedChange({
            bookmarks: (ids) => ids.filter((id) => id !== recipeId),
          });
        } else {
          await bookmarkService.addBookmark(user.id, recipeId);
          applySavedChange({
            bookmarks: (ids) =>
              ids.includes(recipeId) ? ids : [...ids, recipeId],
          });
        }
      } catch (error) {
        console.error("Error toggling bookmark:", error);
      }
    },
    [user, bookmarkedRecipes, applySavedChange]
  );

  const addRecipe = useCallback(
    async (recipe: Omit<Recipe, "id" | "created_at" | "updated_at">) => {
      try {
        const saved = await recipeService.create(recipe);
        applySavedChange({ recipes: (list) => insertRecipe(list, saved) });
      } catch (error) {
        console.error("Error adding recipe:", error);
      }
    },
    [applySavedChange]
  );

  const updateRecipe = useCallback(
    async (id: string, updates: Partial<Recipe>) => {
      try {
        const saved = await recipeService.update(id, updates);
        applySavedChange({
          recipes: (list) =>
            list.map((recipe) => (recipe.id === saved.id ? saved : recipe)),
        });
      } catch (error) {
        console.error("Error updating recipe:", error);
      }
    },
    [applySavedChange]
  );

  const deleteRecipe = useCallback(
    async (id: string) => {
      try {
        const wasDeleted = await recipeService.delete(id);
        if (!wasDeleted) {
          // Already gone, or not ours to delete: only a reload can tell.
          await loadRecipes();
          return;
        }
        applySavedChange({
          recipes: (list) => list.filter((recipe) => recipe.id !== id),
          // The database deletes a recipe's bookmarks with it.
          bookmarks: (ids) => ids.filter((recipeId) => recipeId !== id),
        });
      } catch (error) {
        console.error("Error deleting recipe:", error);
      }
    },
    [loadRecipes, applySavedChange]
  );

  useEffect(() => {
    loadRecipes();
  }, [loadRecipes]);

  const contextValue = useMemo(
    () => ({
      recipes,
      loading,
      bookmarkedRecipes,
      selectedRecipe,
      recipeIngredients,
      recipeInstructions,
      loadRecipes,
      loadRecipeDetails,
      toggleBookmark,
      setSelectedRecipe,
      addRecipe,
      updateRecipe,
      deleteRecipe,
    }),
    [
      recipes,
      loading,
      bookmarkedRecipes,
      selectedRecipe,
      recipeIngredients,
      recipeInstructions,
      loadRecipes,
      loadRecipeDetails,
      toggleBookmark,
      addRecipe,
      updateRecipe,
      deleteRecipe,
    ]
  );

  return (
    <RecipeContext.Provider value={contextValue}>
      {children}
    </RecipeContext.Provider>
  );
};

export function useRecipe() {
  const ctx = useContext(RecipeContext);
  if (!ctx) {
    throw new Error("useRecipe must be used within a RecipeProvider");
  }
  return ctx;
}
