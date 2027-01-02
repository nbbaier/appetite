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
import type { RecipeInput } from "../lib/validation";
import type {
  Recipe,
  RecipeIngredient,
  RecipeInstruction,
  RecipeWithDetails,
} from "../types";
import { useAuth } from "./AuthContext";

type DetailsStatus = "loading" | "ready" | "error";

/** Every change rejects if it was not saved, and then leaves the lists as they were. */
interface RecipeContextType {
  /** Saves the recipe with its ingredients and steps, and resolves to them. */
  addRecipe: (input: RecipeInput, newId?: string) => Promise<RecipeWithDetails>;
  bookmarkedRecipes: string[];
  /**
   * Resolves to false if no row was deleted: the recipe was already gone or is
   * not the user's. The list is then reloaded.
   */
  deleteRecipe: (id: string) => Promise<boolean>;
  /** State of the open recipe's ingredients and steps. Empty unless "ready". */
  detailsStatus: DetailsStatus;
  /** True once a load succeeded. Until then `recipes` is not the whole list. */
  hasLoaded: boolean;
  /** True while the list is loading. */
  loading: boolean;
  /** Opens a recipe and loads its ingredients and steps. */
  loadRecipeDetails: (recipe: Recipe) => Promise<void>;
  loadRecipes: () => Promise<void>;
  /**
   * Opens a recipe that is not in the list once it has loaded. Resolves to false
   * if it no longer exists, and rejects if it could not be loaded.
   */
  openRecipeById: (id: string) => Promise<boolean>;
  recipeIngredients: RecipeIngredient[];
  recipeInstructions: RecipeInstruction[];
  recipes: Recipe[];
  selectedRecipe: Recipe | null;
  setSelectedRecipe: React.Dispatch<React.SetStateAction<Recipe | null>>;
  toggleBookmark: (recipeId: string) => Promise<void>;
  /** Replaces the whole recipe, also where its details are open. */
  updateRecipe: (id: string, input: RecipeInput) => Promise<RecipeWithDetails>;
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
  const [hasLoaded, setHasLoaded] = useState(false);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [recipeIngredients, setRecipeIngredients] = useState<
    RecipeIngredient[]
  >([]);
  const [recipeInstructions, setRecipeInstructions] = useState<
    RecipeInstruction[]
  >([]);
  const [detailsStatus, setDetailsStatus] = useState<DetailsStatus>("ready");
  // Goes up when a recipe is opened or saved. Older responses are then ignored.
  const latestDetailsRef = useRef(0);

  // Loads are numbered so a slow, older response never replaces newer data.
  const latestLoadRef = useRef(0);
  const appliedLoadRef = useRef(0);
  const pendingLoadsRef = useRef(0);
  const lastLoadFailedRef = useRef(false);
  const changesDuringLoadsRef = useRef<(SavedChange & { loadId: number })[]>(
    []
  );

  // Never turns `loading` on. The newest load turns it off. Returns the recipes
  // it loaded, or null if that failed or a newer load was faster.
  const refreshRecipes = useCallback(async (): Promise<Recipe[] | null> => {
    latestLoadRef.current += 1;
    const loadId = latestLoadRef.current;
    pendingLoadsRef.current += 1;
    // This load may have read the tables before these changes were saved.
    const getChanges = () =>
      changesDuringLoadsRef.current.filter((change) => change.loadId >= loadId);
    let isIncomplete = false;
    let hasFailed = false;
    const loadingBookmarks = user
      ? bookmarkService.getUserBookmarks(user.id)
      : Promise.resolve([]);
    // Reported below, where it is awaited, unless the recipes fail first.
    loadingBookmarks.catch(() => undefined);
    try {
      // Only show public (user_id is null) or current user's recipes
      const show = (data: Recipe[]) => {
        const filtered = data.filter(
          (r) => r.user_id === null || (user && r.user_id === user.id)
        );
        setRecipes(
          getChanges().reduce((list, change) => change.recipes(list), filtered)
        );
        setHasLoaded(true);
        return filtered;
      };
      const showBookmarks = (bookmarks: string[]) =>
        setBookmarkedRecipes(
          getChanges().reduce((ids, change) => change.bookmarks(ids), bookmarks)
        );
      const showFirstPage = async (newest: Recipe[]) => {
        // With the bookmarks: their buttons would do the wrong thing without.
        const bookmarks = await loadingBookmarks;
        // Do not wait for the rest, unless a complete list is on screen.
        if (
          !hasFailed &&
          appliedLoadRef.current === 0 &&
          loadId === latestLoadRef.current
        ) {
          isIncomplete = true;
          show(newest);
          showBookmarks(bookmarks);
          setLoading(false);
        }
      };
      const data = await recipeService.getAll((newest) => {
        showFirstPage(newest).catch(() => undefined);
      });
      if (loadId < appliedLoadRef.current) {
        return null;
      }
      appliedLoadRef.current = loadId;
      isIncomplete = false;
      const filtered = show(data);
      const allBookmarks = await loadingBookmarks;
      if (loadId === appliedLoadRef.current) {
        showBookmarks(allBookmarks);
      }
      lastLoadFailedRef.current = false;
      return filtered;
    } catch (error) {
      hasFailed = true;
      console.error("Error loading recipes:", error);
      // An older load that fails after a newer one succeeded does not matter.
      if (loadId >= appliedLoadRef.current) {
        lastLoadFailedRef.current = true;
        if (isIncomplete) {
          setHasLoaded(false);
        }
      }
      return null;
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

  const showDetails = useCallback(
    ({ recipe, ingredients, instructions }: RecipeWithDetails) => {
      latestDetailsRef.current += 1;
      setSelectedRecipe(recipe);
      setRecipeIngredients(ingredients);
      setRecipeInstructions(instructions);
      setDetailsStatus("ready");
    },
    []
  );

  const loadRecipeDetails = useCallback(
    async (recipe: Recipe) => {
      // Empties the lists: those of the previous recipe must not stay on screen.
      showDetails({ recipe, ingredients: [], instructions: [] });
      setDetailsStatus("loading");
      const loadId = latestDetailsRef.current;
      try {
        const [ingredients, instructions] = await Promise.all([
          recipeService.getIngredients(recipe.id),
          recipeService.getInstructions(recipe.id),
        ]);
        if (loadId === latestDetailsRef.current) {
          setRecipeIngredients(ingredients);
          setRecipeInstructions(instructions);
          setDetailsStatus("ready");
        }
      } catch (error) {
        console.error("Error loading recipe details:", error);
        if (loadId === latestDetailsRef.current) {
          setDetailsStatus("error");
        }
      }
    },
    [showDetails]
  );

  const openRecipeById = useCallback(
    async (id: string) => {
      latestDetailsRef.current += 1;
      const loadId = latestDetailsRef.current;
      const details = await recipeService.getWithDetails(id);
      if (details && loadId === latestDetailsRef.current) {
        showDetails(details);
      }
      return details !== null;
    },
    [showDetails]
  );

  const toggleBookmark = useCallback(
    async (recipeId: string) => {
      if (!user) {
        return;
      }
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
    },
    [user, bookmarkedRecipes, applySavedChange]
  );

  const addRecipe = useCallback(
    async (input: RecipeInput, newId?: string) => {
      const saved = await recipeService.create(input, newId);
      applySavedChange({ recipes: (list) => insertRecipe(list, saved.recipe) });
      return saved;
    },
    [applySavedChange]
  );

  const updateRecipe = useCallback(
    async (id: string, input: RecipeInput) => {
      const saved = await recipeService.update(id, input);
      applySavedChange({
        recipes: (list) =>
          list.map((recipe) => (recipe.id === id ? saved.recipe : recipe)),
      });
      if (selectedRecipe?.id === id) {
        showDetails(saved);
      }
      return saved;
    },
    [applySavedChange, selectedRecipe, showDetails]
  );

  const deleteRecipe = useCallback(
    async (id: string) => {
      const wasDeleted = await recipeService.delete(id);
      const unselect = () =>
        setSelectedRecipe((current) => (current?.id === id ? null : current));
      if (!wasDeleted) {
        // Already gone, or not ours to delete: only a reload can tell.
        const latest = await refreshRecipes();
        if (latest && !latest.some((recipe) => recipe.id === id)) {
          unselect();
        }
        return false;
      }
      applySavedChange({
        recipes: (list) => list.filter((recipe) => recipe.id !== id),
        // The database deletes a recipe's bookmarks with it.
        bookmarks: (ids) => ids.filter((recipeId) => recipeId !== id),
      });
      unselect();
      return true;
    },
    [refreshRecipes, applySavedChange]
  );

  useEffect(() => {
    loadRecipes();
  }, [loadRecipes]);

  const contextValue = useMemo(
    () => ({
      recipes,
      loading,
      hasLoaded,
      bookmarkedRecipes,
      selectedRecipe,
      detailsStatus,
      recipeIngredients,
      recipeInstructions,
      loadRecipes,
      loadRecipeDetails,
      openRecipeById,
      toggleBookmark,
      setSelectedRecipe,
      addRecipe,
      updateRecipe,
      deleteRecipe,
    }),
    [
      recipes,
      loading,
      hasLoaded,
      bookmarkedRecipes,
      selectedRecipe,
      detailsStatus,
      recipeIngredients,
      recipeInstructions,
      loadRecipes,
      loadRecipeDetails,
      openRecipeById,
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
