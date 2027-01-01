import debounce from "lodash.debounce";
import throttle from "lodash.throttle";
import { BookOpen, Plus, Sparkles, Utensils, X } from "lucide-react";
import {
  type ChangeEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { RecipeDetailModal } from "../components/recipes/RecipeDetailModal";
import { RecipeFilters } from "../components/recipes/RecipeFilters";
import { RecipeFormModal } from "../components/recipes/RecipeFormModal";
import { RecipeList } from "../components/recipes/RecipeList";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { useAuth } from "../contexts/AuthContext";
import { usePantry } from "../contexts/PantryContext";
import { RecipeProvider, useRecipe } from "../contexts/RecipeContext";
import { MATCH_LIMIT, usePantryMatches } from "../hooks/usePantryMatches";
import type { RecipeMatchResult } from "../lib/database";
import {
  clearCache,
  getFromCache,
  leftoverService,
  recipeService,
  setToCache,
  shoppingListService,
} from "../lib/database";
import { handleApiError } from "../lib/errorUtils";
import type { RecipeInput } from "../lib/validation";
import type { Recipe, RecipeWithDetails, ShoppingList } from "../types";

const PAGE_SIZE = 12;
const MAX_FILTER_VALUE = 100;
const DIFFICULTY_ORDER = { Easy: 1, Medium: 2, Hard: 3 };

/** Null if the field is empty, which turns the filter off. */
function parseFilter(text: string): number | null {
  if (text.trim() === "") {
    return null;
  }
  return Math.min(Math.max(Number(text), 0), MAX_FILTER_VALUE);
}

interface EmptyStateOptions {
  /** Undefined if there are no matches, or none have been loaded yet. */
  bestMatch: number | undefined;
  hasFailed: boolean;
  isFilteredOut: boolean;
  isLoaded: boolean;
  showCanCookOnly: boolean;
}

/** Says why no recipe is listed, and what to do about it. */
function getEmptyState({
  bestMatch,
  hasFailed,
  isFilteredOut,
  isLoaded,
  showCanCookOnly,
}: EmptyStateOptions) {
  if (showCanCookOnly && !isLoaded) {
    return hasFailed
      ? {
          title: "Could not compare recipes with your pantry",
          hint: "Check your connection and try again",
        }
      : { title: "Comparing recipes with your pantry...", hint: "" };
  }
  if (showCanCookOnly && !bestMatch) {
    return {
      title: "No recipes found",
      hint: "Add more ingredients to your pantry to unlock more recipes",
    };
  }
  if (showCanCookOnly && isFilteredOut) {
    return {
      title: "Your filters hide every recipe",
      hint: `Your best match is ${bestMatch}%. Try a lower Min Match % or a higher Max Missing.`,
    };
  }
  return {
    title: "No recipes found",
    hint: showCanCookOnly
      ? "Try adjusting your search"
      : "Try adjusting your search or filter criteria",
  };
}

function showSaveError(message: string, error: unknown) {
  console.error(message, error);
  toast.error(message, { description: handleApiError(error) });
}

export function Recipes() {
  return (
    <RecipeProvider>
      <RecipeContent />
    </RecipeProvider>
  );
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: TODO refactor; tracked separately
function RecipeContent() {
  const { user } = useAuth();
  const {
    recipes,
    loading,
    bookmarkedRecipes,
    selectedRecipe,
    recipeIngredients,
    recipeInstructions,
    detailsStatus,
    loadRecipeDetails,
    openRecipeById,
    toggleBookmark,
    setSelectedRecipe,
    addRecipe,
    updateRecipe,
    deleteRecipe,
  } = useRecipe();
  const { ingredients: userIngredients, hasLoaded: pantryLoaded } = usePantry();
  const {
    matches,
    hasFailed: matchesFailed,
    reloadMatches,
    removeMatch,
  } = usePantryMatches();
  const [userShoppingLists, setUserShoppingLists] = useState<ShoppingList[]>(
    []
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>("All");
  const [showCanCookOnly, setShowCanCookOnly] = useState(false);
  const [showAddToShoppingModal, setShowAddToShoppingModal] = useState(false);
  const [selectedShoppingListId, setSelectedShoppingListId] =
    useState<string>("");
  const [addingToShopping, setAddingToShopping] = useState(false);
  const [showCreateLeftoverModal, setShowCreateLeftoverModal] = useState(false);
  const [creatingLeftover, setCreatingLeftover] = useState(false);
  const [sortKey, setSortKey] = useState("recent");
  const [recipesToShow, setRecipesToShow] = useState(PAGE_SIZE);
  const [matchesToShow, setMatchesToShow] = useState(PAGE_SIZE);
  const [recipeForm, setRecipeForm] = useState<{
    editing?: RecipeWithDetails;
  } | null>(null);
  const [openingEdit, setOpeningEdit] = useState(false);
  const [deletingRecipe, setDeletingRecipe] = useState(false);
  // As typed, so that a field can be emptied while editing it
  const [minMatchText, setMinMatchText] = useState("70");
  const [maxMissingText, setMaxMissingText] = useState("3");
  const minMatch = parseFilter(minMatchText);
  const maxMissing = parseFilter(maxMissingText);
  const [canCookSortKey, setCanCookSortKey] = useState<"match" | "missing">(
    "match"
  );
  const [error, _setError] = useState<string | null>(null);

  const debouncedSetSearchTerm = useRef(
    debounce((value: string) => setSearchTerm(value), 300)
  ).current;

  const loadData = useCallback(
    throttle(async () => {
      if (!user) {
        return;
      }
      try {
        // Caching for shopping lists
        let shoppingListsData = getFromCache<ShoppingList[]>(
          `shoppingLists_${user.id}`
        );
        if (!shoppingListsData) {
          shoppingListsData = await shoppingListService.getAllLists(user.id);
          setToCache(`shoppingLists_${user.id}`, shoppingListsData);
        }
        setUserShoppingLists(shoppingListsData);
      } catch (error) {
        toast.error("Failed to load shopping lists. Please try again.");
        console.error("Error loading shopping lists:", error);
      }
    }, 1000),
    []
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Only recipes with ingredients are ever listed as a match, so a change to one
  // without them matters only if it is listed now.
  const reloadMatchesAfterChange = useCallback(
    (recipeId: string, hasIngredients: boolean) => {
      if (
        hasIngredients ||
        !matches ||
        matches.some((match) => match.recipe_id === recipeId)
      ) {
        reloadMatches();
      }
    },
    [matches, reloadMatches]
  );

  const openListedRecipe = useCallback(
    async (listed: Recipe | RecipeMatchResult) => {
      if ("id" in listed) {
        await loadRecipeDetails(listed);
        return;
      }
      const toastId = toast.loading(`Opening "${listed.recipe_title}"...`);
      try {
        const exists = await openRecipeById(listed.recipe_id);
        if (!exists) {
          removeMatch(listed.recipe_id);
          toast.error("Could not open the recipe", {
            description: "It may have been deleted.",
          });
        }
      } catch (error) {
        showSaveError("Could not open the recipe", error);
      } finally {
        toast.dismiss(toastId);
      }
    },
    [loadRecipeDetails, openRecipeById, removeMatch]
  );

  const checkIngredientAvailability = (ingredientName: string) =>
    userIngredients.some(
      (userIng) =>
        userIng.name.toLowerCase().includes(ingredientName.toLowerCase()) ||
        ingredientName.toLowerCase().includes(userIng.name.toLowerCase())
    );

  const getMissingIngredients = () => {
    if (!recipeIngredients.length) {
      return [];
    }

    return recipeIngredients.filter(
      (recipeIng) => !checkIngredientAvailability(recipeIng.ingredient_name)
    );
  };

  const closeRecipeForm = useCallback(() => setRecipeForm(null), []);

  // Saving replaces the whole recipe, so the form must start from what is in the
  // database now, not from what this page loaded earlier.
  const openEditRecipe = useCallback(async () => {
    if (!selectedRecipe) {
      return;
    }
    setOpeningEdit(true);
    try {
      const editing = await recipeService.getWithDetails(selectedRecipe.id);
      if (editing) {
        setRecipeForm({ editing });
      } else {
        toast.error("Could not open the recipe", {
          description: "It may have been deleted.",
        });
      }
    } catch (error) {
      showSaveError("Could not open the recipe", error);
    } finally {
      setOpeningEdit(false);
    }
  }, [selectedRecipe]);

  const saveRecipe = useCallback(
    async (input: RecipeInput) => {
      const editedId = recipeForm?.editing?.recipe.id;
      try {
        const saved = editedId
          ? await updateRecipe(editedId, input)
          : await addRecipe(input);
        clearCache(`recipes_all_${user?.id}`);
        reloadMatchesAfterChange(saved.recipe.id, saved.ingredients.length > 0);
        setRecipeForm(null);
      } catch (error) {
        showSaveError(
          editedId ? "Could not update the recipe" : "Could not add the recipe",
          error
        );
      }
    },
    [recipeForm, updateRecipe, addRecipe, user, reloadMatchesAfterChange]
  );

  const handleBookmark = useCallback(
    async (recipeId: string) => {
      try {
        await toggleBookmark(recipeId);
      } catch (error) {
        showSaveError("Could not update the bookmark", error);
      }
    },
    [toggleBookmark]
  );

  const addMissingToShoppingList = useCallback(async () => {
    if (!(selectedRecipe && selectedShoppingListId)) {
      return;
    }
    try {
      setAddingToShopping(true);
      await shoppingListService.createFromRecipe(
        selectedShoppingListId,
        selectedRecipe.id,
        userIngredients
      );
      setShowAddToShoppingModal(false);
      setSelectedShoppingListId("");
      toast.success(
        `Added missing ingredients from "${selectedRecipe.title}" to your shopping list!`
      );
    } catch (error) {
      console.error("Error adding to shopping list:", error);
      toast.error(
        "Failed to add ingredients to shopping list. Please try again."
      );
    } finally {
      setAddingToShopping(false);
    }
  }, [selectedRecipe, selectedShoppingListId, userIngredients]);

  const createLeftoverFromRecipe = useCallback(async () => {
    if (!(selectedRecipe && user)) {
      return;
    }
    try {
      setCreatingLeftover(true);
      await leftoverService.createFromRecipe(
        user.id,
        selectedRecipe.id,
        selectedRecipe.title,
        2, // Default 2 portions
        "portions",
        "Created from recipe"
      );
      setShowCreateLeftoverModal(false);
      toast.success(`Created leftover entry for "${selectedRecipe.title}"!`);
    } catch (error) {
      console.error("Error creating leftover:", error);
      toast.error("Failed to create leftover. Please try again.");
    } finally {
      setCreatingLeftover(false);
    }
  }, [selectedRecipe, user]);

  // One rule for the count, the banner and the badge in the details
  const completeMatches = useMemo(
    () => matches?.filter((match) => match.missing_ingredients.length === 0),
    [matches]
  );
  let canCookCount = "–";
  if (completeMatches) {
    // At the limit there may be more that were not loaded.
    const suffix = completeMatches.length === MATCH_LIMIT ? "+" : "";
    canCookCount = `${completeMatches.length}${suffix}`;
  }

  const matchesInRange = useMemo(
    () =>
      (matches ?? []).filter(
        (match) =>
          match.match_percentage >= (minMatch ?? 0) &&
          match.missing_ingredients.length <=
            (maxMissing ?? Number.POSITIVE_INFINITY)
      ),
    [matches, minMatch, maxMissing]
  );

  // The matched recipes, or the match itself where the recipe is not loaded
  const canCookRecipes = useMemo(() => {
    const recipesById = new Map(recipes.map((recipe) => [recipe.id, recipe]));
    const sortedMatches =
      canCookSortKey === "missing"
        ? [...matchesInRange].sort(
            (a, b) =>
              a.missing_ingredients.length - b.missing_ingredients.length
          )
        : matchesInRange; // Already sorted, by the exact percentage
    return sortedMatches
      .map((match) => recipesById.get(match.recipe_id) ?? match)
      .filter((listed) =>
        ("id" in listed ? listed.title : listed.recipe_title)
          .toLowerCase()
          .includes(searchTerm.toLowerCase())
      );
  }, [recipes, matchesInRange, canCookSortKey, searchTerm]);

  // Memoize expensive derived lists
  const filteredRecipes = useMemo(
    () =>
      recipes.filter((recipe) => {
        const matchesSearch =
          recipe.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
          recipe.description.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesDifficulty =
          selectedDifficulty === "All" ||
          recipe.difficulty === selectedDifficulty;
        return matchesSearch && matchesDifficulty;
      }),
    [searchTerm, recipes, selectedDifficulty]
  );

  const sortedRecipes = useMemo(
    () =>
      [...filteredRecipes].sort((a, b) => {
        switch (sortKey) {
          case "cook_time_asc":
            return a.prep_time + a.cook_time - (b.prep_time + b.cook_time);
          case "cook_time_desc":
            return b.prep_time + b.cook_time - (a.prep_time + a.cook_time);
          case "difficulty_asc":
            return (
              (DIFFICULTY_ORDER[a.difficulty] || 0) -
              (DIFFICULTY_ORDER[b.difficulty] || 0)
            );
          case "difficulty_desc":
            return (
              (DIFFICULTY_ORDER[b.difficulty] || 0) -
              (DIFFICULTY_ORDER[a.difficulty] || 0)
            );
          default:
            return (
              new Date(b.created_at).getTime() -
              new Date(a.created_at).getTime()
            );
        }
      }),
    [filteredRecipes, sortKey]
  );

  const listedRecipes = showCanCookOnly ? canCookRecipes : sortedRecipes;
  const itemsToShow = showCanCookOnly ? matchesToShow : recipesToShow;
  const setItemsToShow = showCanCookOnly ? setMatchesToShow : setRecipesToShow;

  const visibleRecipes = useMemo(
    () => listedRecipes.slice(0, itemsToShow),
    [listedRecipes, itemsToShow]
  );

  useEffect(() => {
    if (!showCanCookOnly && recipesToShow < sortedRecipes.length) {
      // Progressive loading: load more recipes after idle or short delay.
      // Not for matches: the best ones come first.
      let handle: number;
      let usedIdleCallback = false;
      if (window.requestIdleCallback) {
        handle = window.requestIdleCallback(() =>
          setRecipesToShow(recipesToShow + PAGE_SIZE)
        );
        usedIdleCallback = true;
      } else {
        handle = window.setTimeout(
          () => setRecipesToShow(recipesToShow + PAGE_SIZE),
          500
        );
      }
      return () => {
        if (usedIdleCallback && window.cancelIdleCallback) {
          window.cancelIdleCallback(handle);
        } else {
          clearTimeout(handle);
        }
      };
    }
  }, [showCanCookOnly, recipesToShow, sortedRecipes.length]);

  // Add delete handler
  const handleDeleteRecipe = useCallback(async () => {
    if (!selectedRecipe) {
      return;
    }
    if (
      // biome-ignore lint/suspicious/noAlert: native confirm is intentional; TODO replace with a confirm dialog
      !window.confirm(
        "Are you sure you want to delete this recipe? This cannot be undone."
      )
    ) {
      return;
    }
    setDeletingRecipe(true);
    try {
      const wasDeleted = await deleteRecipe(selectedRecipe.id);
      clearCache(`recipes_all_${user?.id}`);
      reloadMatchesAfterChange(selectedRecipe.id, false);
      if (wasDeleted) {
        removeMatch(selectedRecipe.id);
        toast.success("Recipe deleted successfully.");
      } else {
        toast.error("Could not delete the recipe", {
          description:
            "It may already be gone, or you may not be allowed to delete it.",
        });
      }
    } catch (error) {
      showSaveError("Could not delete the recipe", error);
    } finally {
      setDeletingRecipe(false);
    }
  }, [
    selectedRecipe,
    deleteRecipe,
    user,
    reloadMatchesAfterChange,
    removeMatch,
  ]);

  const emptyState = getEmptyState({
    bestMatch: matches?.[0]?.match_percentage,
    hasFailed: matchesFailed,
    isFilteredOut: matchesInRange.length === 0,
    isLoaded: matches !== null,
    showCanCookOnly,
  });

  const recipeFormModal = recipeForm && (
    <RecipeFormModal
      editing={recipeForm.editing}
      onClose={closeRecipeForm}
      onSave={saveRecipe}
    />
  );

  if (loading) {
    // Same place as below, so a reload never throws away what is being typed.
    return (
      <>
        <div className="flex items-center justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-primary border-b-2" />
        </div>
        {recipeFormModal}
      </>
    );
  }

  return (
    <>
      <div className="space-y-4 sm:space-y-6" inert={recipeForm !== null}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-center sm:text-left">
            <h1 className="font-bold text-gray-900 text-xl sm:text-2xl lg:text-3xl">
              Recipe Discovery
            </h1>
            <p className="text-gray-600 text-sm sm:text-base">
              Find delicious recipes to cook
            </p>
          </div>
          <div className="flex items-center justify-center space-x-2 sm:justify-start">
            <span className="text-gray-600 text-sm">Can cook:</span>
            <Badge className="bg-green-100 text-green-800" variant="secondary">
              {canCookCount} recipes
            </Badge>
            <Button
              className="ml-4"
              onClick={() => setRecipeForm({})}
              variant="default"
            >
              <Plus className="mr-1 h-4 w-4" /> Add Recipe
            </Button>
          </div>
        </div>

        {/* Search and Filter */}
        <RecipeFilters
          onDifficultyChange={setSelectedDifficulty}
          onSearchChange={debouncedSetSearchTerm}
          onSortKeyChange={setSortKey}
          onToggleCanCook={() => setShowCanCookOnly((v) => !v)}
          searchTerm={searchTerm}
          selectedDifficulty={selectedDifficulty}
          showCanCookOnly={showCanCookOnly}
          sortKey={sortKey}
        />

        {/* Advanced Filters for Can Cook */}
        {showCanCookOnly && (
          <div className="mb-2 flex flex-col rounded-lg border border-gray-200 bg-gray-50 p-3 sm:flex-row sm:items-center sm:space-x-6">
            <div className="mb-2 flex items-center space-x-2 sm:mb-0">
              <label
                className="font-medium text-gray-700 text-sm"
                htmlFor="min-match"
              >
                Min Match %:
              </label>
              <input
                className="w-16 rounded border px-2 py-1 text-sm"
                id="min-match"
                max={MAX_FILTER_VALUE}
                min={0}
                onBlur={() => setMinMatchText(String(minMatch ?? ""))}
                onChange={(e) => setMinMatchText(e.target.value)}
                placeholder="Any"
                type="number"
                value={minMatchText}
              />
            </div>
            <div className="mb-2 flex items-center space-x-2 sm:mb-0">
              <label
                className="font-medium text-gray-700 text-sm"
                htmlFor="max-missing"
              >
                Max Missing:
              </label>
              <input
                className="w-16 rounded border px-2 py-1 text-sm"
                id="max-missing"
                max={MAX_FILTER_VALUE}
                min={0}
                onBlur={() => setMaxMissingText(String(maxMissing ?? ""))}
                onChange={(e) => setMaxMissingText(e.target.value)}
                placeholder="Any"
                type="number"
                value={maxMissingText}
              />
            </div>
            <div className="flex items-center space-x-2">
              <label
                className="font-medium text-gray-700 text-sm"
                htmlFor="can-cook-sort"
              >
                Sort by:
              </label>
              <select
                className="rounded border px-2 py-1 text-sm"
                id="can-cook-sort"
                onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                  setCanCookSortKey(e.target.value as typeof canCookSortKey)
                }
                value={canCookSortKey}
              >
                <option value="match">Match % (high → low)</option>
                <option value="missing">Fewest Missing</option>
              </select>
            </div>
          </div>
        )}

        {/* Can Cook Banner */}
        {completeMatches && completeMatches.length > 0 && !showCanCookOnly && (
          <Card className="border-green-200 bg-linear-to-r from-green-50 to-emerald-50">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center space-x-3">
                  <div className="shrink-0 rounded-lg bg-green-600 p-2">
                    <Sparkles className="h-4 w-4 text-white sm:h-5 sm:w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-semibold text-green-900 text-sm sm:text-base">
                      You can cook {canCookCount}{" "}
                      {completeMatches.length === 1 ? "recipe" : "recipes"} with
                      your current ingredients!
                    </h3>
                    <p className="text-green-700 text-xs sm:text-sm">
                      Make the most of what you have in your pantry
                    </p>
                  </div>
                </div>
                <Button
                  className="text-sm sm:text-base"
                  onClick={() => setShowCanCookOnly(true)}
                >
                  View Recipes
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Recipes Grid */}
        {listedRecipes.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center sm:py-12">
              <BookOpen className="mx-auto mb-4 h-10 w-10 text-gray-400 sm:h-12 sm:w-12" />
              <h3 className="mb-2 font-medium text-base text-gray-900 sm:text-lg">
                {emptyState.title}
              </h3>
              <p className="px-4 text-gray-600 text-sm sm:text-base">
                {emptyState.hint}
              </p>
              {showCanCookOnly && matchesFailed && !matches && (
                <Button
                  className="mt-4"
                  onClick={reloadMatches}
                  variant="outline"
                >
                  Try again
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <RecipeList
            bookmarkedRecipes={bookmarkedRecipes}
            canCookMatches={showCanCookOnly ? matchesInRange : undefined}
            onBookmark={handleBookmark}
            onSelectRecipe={openListedRecipe}
            recipes={visibleRecipes}
          />
        )}

        {itemsToShow < listedRecipes.length && (
          <div className="mt-6 flex justify-center">
            <Button
              disabled={loading}
              onClick={throttle(
                () => setItemsToShow(itemsToShow + PAGE_SIZE),
                500
              )}
            >
              Load More
            </Button>
          </div>
        )}

        {/* Recipe Detail Modal */}
        {selectedRecipe && (
          <RecipeDetailModal
            addingToShopping={addingToShopping}
            addMissingToShoppingList={addMissingToShoppingList}
            canCook={
              completeMatches?.some(
                (match) => match.recipe_id === selectedRecipe.id
              ) ?? false
            }
            createLeftoverFromRecipe={createLeftoverFromRecipe}
            creatingLeftover={creatingLeftover}
            currentUserId={user?.id}
            deleting={deletingRecipe}
            getMissingIngredients={getMissingIngredients}
            ingredients={recipeIngredients}
            instructions={recipeInstructions}
            isBookmarked={
              selectedRecipe
                ? bookmarkedRecipes.includes(selectedRecipe.id)
                : false
            }
            loadFailed={detailsStatus === "error"}
            loading={detailsStatus === "loading"}
            onBookmark={handleBookmark}
            onClose={() => {
              setSelectedRecipe(null);
              setShowAddToShoppingModal(false);
              setShowCreateLeftoverModal(false);
              setSelectedShoppingListId("");
            }}
            onDelete={handleDeleteRecipe}
            onEdit={openEditRecipe}
            onRetry={() => loadRecipeDetails(selectedRecipe)}
            open={!recipeForm}
            openingEdit={openingEdit}
            recipe={selectedRecipe}
            selectedShoppingListId={selectedShoppingListId}
            setSelectedShoppingListId={setSelectedShoppingListId}
            setShowAddToShoppingModal={setShowAddToShoppingModal}
            setShowCreateLeftoverModal={setShowCreateLeftoverModal}
            showAddToShoppingModal={showAddToShoppingModal}
            showCreateLeftoverModal={showCreateLeftoverModal}
            userShoppingLists={userShoppingLists}
          />
        )}

        {/* Add to Shopping List Modal */}
        {showAddToShoppingModal && selectedRecipe && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <Card className="w-full max-w-md">
              <CardHeader className="pb-3 sm:pb-6">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-lg sm:text-xl">
                    Add to Shopping List
                  </CardTitle>
                  <Button
                    onClick={() => {
                      setShowAddToShoppingModal(false);
                      setSelectedShoppingListId("");
                    }}
                    size="icon"
                    variant="ghost"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                <CardDescription>
                  Add missing ingredients from "{selectedRecipe.title}" to your
                  shopping list
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Missing Ingredients Preview */}
                <div className="rounded-lg border border-orange-200 bg-orange-50 p-3">
                  <h4 className="mb-2 font-medium text-orange-900 text-sm">
                    Missing Ingredients ({getMissingIngredients().length}
                    ):
                  </h4>
                  <div className="space-y-1">
                    {getMissingIngredients()
                      .slice(0, 5)
                      .map((ingredient) => (
                        <div
                          className="text-orange-800 text-xs"
                          key={`${ingredient.ingredient_name}-${ingredient.quantity}-${ingredient.unit}`}
                        >
                          • {ingredient.ingredient_name} ({ingredient.quantity}{" "}
                          {ingredient.unit})
                        </div>
                      ))}
                    {getMissingIngredients().length > 5 && (
                      <div className="text-orange-600 text-xs italic">
                        ...and {getMissingIngredients().length - 5} more
                      </div>
                    )}
                  </div>
                </div>

                {/* Shopping List Selection */}
                <div>
                  <label
                    className="mb-2 block font-medium text-gray-700 text-sm"
                    htmlFor="add-to-shopping-list-select"
                  >
                    Select Shopping List:
                  </label>
                  <select
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                    id="add-to-shopping-list-select"
                    onChange={(e) => setSelectedShoppingListId(e.target.value)}
                    value={selectedShoppingListId}
                  >
                    <option value="">Choose a list...</option>
                    {userShoppingLists.map((list) => (
                      <option key={list.id} value={list.id}>
                        {list.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-col space-y-2 sm:flex-row sm:space-x-2 sm:space-y-0">
                  <Button
                    className="flex items-center justify-center space-x-2"
                    disabled={
                      !(selectedShoppingListId && pantryLoaded) ||
                      addingToShopping
                    }
                    onClick={addMissingToShoppingList}
                  >
                    <Plus className="h-4 w-4" />
                    <span>
                      {addingToShopping ? "Adding..." : "Add to List"}
                    </span>
                  </Button>
                  <Button
                    disabled={addingToShopping}
                    onClick={() => {
                      setShowAddToShoppingModal(false);
                      setSelectedShoppingListId("");
                    }}
                    variant="outline"
                  >
                    Cancel
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Create Leftover Modal */}
        {showCreateLeftoverModal && selectedRecipe && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <Card className="w-full max-w-md">
              <CardHeader className="pb-3 sm:pb-6">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-lg sm:text-xl">
                    Create Leftover
                  </CardTitle>
                  <Button
                    onClick={() => {
                      setShowCreateLeftoverModal(false);
                    }}
                    size="icon"
                    variant="ghost"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                <CardDescription>
                  Create a leftover entry for "{selectedRecipe.title}"
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Recipe Preview */}
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                  <div className="flex items-center space-x-3">
                    <img
                      alt={selectedRecipe.title}
                      className="h-12 w-12 rounded-lg object-cover"
                      height={48}
                      src={
                        selectedRecipe.image_url ||
                        "https://images.pexels.com/photos/1640777/pexels-photo-1640777.jpeg"
                      }
                      width={48}
                    />
                    <div className="min-w-0 flex-1">
                      <h4 className="truncate font-medium text-gray-900">
                        {selectedRecipe.title}
                      </h4>
                      <p className="text-gray-600 text-sm">
                        Serves {selectedRecipe.servings} •{" "}
                        {selectedRecipe.difficulty}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
                  <h4 className="mb-2 font-medium text-blue-900 text-sm">
                    Default Leftover Details:
                  </h4>
                  <div className="space-y-1 text-blue-800 text-sm">
                    <div>• Name: {selectedRecipe.title} (Leftovers)</div>
                    <div>• Quantity: 2 portions</div>
                    <div>• Expires: 3 days from now</div>
                    <div>• Linked to this recipe</div>
                  </div>
                  <p className="mt-2 text-blue-600 text-xs">
                    You can edit these details after creation in the Leftovers
                    page.
                  </p>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-col space-y-2 sm:flex-row sm:space-x-2 sm:space-y-0">
                  <Button
                    className="flex items-center justify-center space-x-2"
                    disabled={creatingLeftover}
                    onClick={createLeftoverFromRecipe}
                  >
                    <Utensils className="h-4 w-4" />
                    <span>
                      {creatingLeftover ? "Creating..." : "Create Leftover"}
                    </span>
                  </Button>
                  <Button
                    disabled={creatingLeftover}
                    onClick={() => {
                      setShowCreateLeftoverModal(false);
                    }}
                    variant="outline"
                  >
                    Cancel
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-lg bg-red-100 p-3 text-red-700 text-sm">
            {error}
          </div>
        )}
      </div>
      {recipeFormModal}
    </>
  );
}
