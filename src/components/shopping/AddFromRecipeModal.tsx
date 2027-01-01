import type React from "react";
import { useMemo, useState } from "react";
import type { Recipe } from "../../types";
import { Button } from "../ui/button";
import { Dialog, DialogTitle } from "../ui/dialog";

interface AddFromRecipeModalProps {
  /** True while the ingredients of a recipe are being added. */
  adding: boolean;
  availableRecipes: Recipe[];
  error: boolean;
  loading: boolean;
  onAddFromRecipe: (recipeId: string) => void;
  onClose: () => void;
  onRetry: () => void;
}

const prefetchRecipeDetailModal = () => {
  import("../recipes/RecipeDetailModal");
};

export const AddFromRecipeModal: React.FC<AddFromRecipeModalProps> = ({
  adding,
  onClose,
  onAddFromRecipe,
  availableRecipes,
  error,
  loading,
  onRetry,
}) => {
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(10);

  const filteredRecipes = useMemo(() => {
    if (!search.trim()) {
      return availableRecipes;
    }
    return availableRecipes.filter((r) =>
      r.title.toLowerCase().includes(search.toLowerCase())
    );
  }, [availableRecipes, search]);

  return (
    <Dialog
      aria-describedby={undefined}
      busy={adding}
      className="max-h-[min(90vh,100%)] max-w-lg"
      onClose={onClose}
    >
      <DialogTitle className="p-6 pr-14 pb-3 sm:pb-6 sm:text-xl">
        Add Ingredients from Recipe
      </DialogTitle>
      <div className="min-h-0 overflow-y-auto p-6 pt-0">
        <input
          aria-label="Search recipes"
          className="mb-4 w-full rounded border px-3 py-2 text-sm"
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search recipes..."
          type="text"
          value={search}
        />
        {loading && (
          <div className="py-8 text-center" role="status">
            Loading recipes...
          </div>
        )}
        {!loading && error && (
          <div className="py-8 text-center" role="alert">
            <p className="mb-4 text-red-700 text-sm">
              Could not load your recipes and pantry.
            </p>
            <Button onClick={onRetry} variant="outline">
              Try Again
            </Button>
          </div>
        )}
        {!(loading || error) && (
          <div className="space-y-2">
            {filteredRecipes.length === 0 ? (
              <div className="py-8 text-center text-secondary-600">
                No recipes found.
              </div>
            ) : (
              <>
                {filteredRecipes.slice(0, visibleCount).map((recipe) => (
                  <Button
                    className="w-full justify-start"
                    disabled={adding}
                    key={recipe.id}
                    onClick={() => onAddFromRecipe(recipe.id)}
                    onFocus={prefetchRecipeDetailModal}
                    onMouseEnter={prefetchRecipeDetailModal}
                  >
                    <span className="truncate">{recipe.title}</span>
                  </Button>
                ))}
                {filteredRecipes.length > visibleCount && (
                  <Button
                    className="mt-2 w-full"
                    onClick={() => setVisibleCount((c) => c + 10)}
                    variant="outline"
                  >
                    Show More
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
};
