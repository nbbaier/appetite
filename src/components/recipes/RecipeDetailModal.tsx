import {
  BookOpen,
  ChefHat,
  Heart,
  Pencil,
  ShoppingCart,
  Sparkles,
  Timer,
  Trash2,
  Users,
  Utensils,
} from "lucide-react";
import React from "react";
import type {
  Recipe,
  RecipeIngredient,
  RecipeInstruction,
  ShoppingList,
} from "../../types";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { CardContent, CardHeader } from "../ui/card";
import { Dialog, DialogDescription, DialogTitle } from "../ui/dialog";
import { ScrollArea } from "../ui/scroll-area";

interface RecipeDetailModalProps {
  addingToShopping: boolean;
  addMissingToShoppingList: () => void;
  canCook: boolean;
  createLeftoverFromRecipe: () => void;
  creatingLeftover: boolean;
  currentUserId?: string;
  deleting?: boolean;
  getMissingIngredients: () => RecipeIngredient[];
  ingredients: RecipeIngredient[];
  instructions: RecipeInstruction[];
  isBookmarked: boolean;
  /** The ingredients and steps could not be loaded. */
  loadFailed?: boolean;
  loading: boolean;
  onBookmark: (id: string) => void;
  onClose: () => void;
  onDelete?: () => void;
  onEdit?: () => void;
  onRetry?: () => void;
  open: boolean;
  openingEdit?: boolean;
  recipe: Recipe | null;
  selectedShoppingListId: string;
  setSelectedShoppingListId: (v: string) => void;
  setShowAddToShoppingModal: (v: boolean) => void;
  setShowCreateLeftoverModal: (v: boolean) => void;
  showAddToShoppingModal: boolean;
  showCreateLeftoverModal: boolean;
  userShoppingLists: ShoppingList[];
}

/** Edit and Delete are left out for recipes the user cannot change. */
function RecipeActions({
  deleting,
  loading,
  onCreateLeftover,
  onDelete,
  onEdit,
  openingEdit,
}: Pick<RecipeDetailModalProps, "loading" | "onDelete" | "onEdit"> & {
  deleting: boolean;
  onCreateLeftover: () => void;
  openingEdit: boolean;
}) {
  const isBusy = deleting || openingEdit;
  return (
    <div className="flex shrink-0 flex-wrap gap-2 border-t bg-gray-50 p-4">
      <Button
        className="flex-1 max-sm:px-3 sm:flex-none"
        disabled={isBusy}
        onClick={onCreateLeftover}
        variant="outline"
      >
        <Utensils className="max-sm:hidden" />
        Create Leftover
      </Button>
      {onEdit && (
        <Button
          // Not disabled while opening: it would lose the focus, which the edit
          // form gives back when it closes.
          aria-disabled={openingEdit}
          className="flex-1 aria-disabled:opacity-50 max-sm:px-3 sm:flex-none"
          disabled={deleting || loading}
          onClick={openingEdit ? undefined : onEdit}
          variant="outline"
        >
          <Pencil className="max-sm:hidden" />
          {openingEdit ? "Opening..." : "Edit Recipe"}
        </Button>
      )}
      {onDelete && (
        // Apart from the others. Phones only have room for the icon.
        <Button
          className="ml-4 max-sm:w-10 max-sm:px-0 sm:ml-auto"
          disabled={isBusy}
          onClick={onDelete}
          variant="destructive"
        >
          <Trash2 />
          <span className="max-sm:sr-only">
            {deleting ? "Deleting..." : "Delete Recipe"}
          </span>
        </Button>
      )}
    </div>
  );
}

const RecipeDetailModalRaw: React.FC<RecipeDetailModalProps> = ({
  open,
  recipe,
  ingredients,
  instructions,
  loading,
  loadFailed = false,
  onRetry,
  onClose,
  isBookmarked,
  onBookmark,
  canCook,
  userShoppingLists,
  setShowAddToShoppingModal,
  setShowCreateLeftoverModal,
  getMissingIngredients,
  currentUserId,
  deleting = false,
  onDelete,
  onEdit,
  openingEdit = false,
}) => {
  if (!(open && recipe)) {
    return null;
  }
  const missingIngredients = getMissingIngredients();
  const showDetails = !(loading || loadFailed);
  const isOwner = !!currentUserId && recipe.user_id === currentUserId;
  return (
    <Dialog
      busy={deleting}
      className="max-h-[min(90vh,100%)] max-w-4xl"
      closeLabel="Close recipe details"
      onClose={onClose}
    >
      <CardHeader className="relative pb-3 sm:pb-4">
        <div className="relative">
          <img
            alt={recipe.title}
            className="h-48 w-full rounded-lg object-cover sm:h-64"
            height={256}
            src={
              recipe.image_url ||
              "https://images.pexels.com/photos/1640777/pexels-photo-1640777.jpeg"
            }
            width={512}
          />
          <div className="absolute right-3 bottom-3 left-3 sm:right-4 sm:bottom-4 sm:left-4">
            <div className="rounded-lg bg-white/95 p-3 backdrop-blur-sm sm:p-4">
              <div className="flex items-start justify-between">
                <div className="min-w-0 flex-1">
                  <DialogTitle className="mb-1 line-clamp-2 text-balance font-bold text-gray-900 sm:mb-2 sm:text-2xl">
                    {recipe.title}
                  </DialogTitle>
                  <DialogDescription className="mb-2 line-clamp-2 text-pretty text-gray-600 sm:mb-3 sm:text-base">
                    {recipe.description}
                  </DialogDescription>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className="text-xs" variant="outline">
                      {recipe.difficulty}
                    </Badge>
                    {recipe.cuisine_type && (
                      <Badge className="text-xs" variant="secondary">
                        {recipe.cuisine_type}
                      </Badge>
                    )}
                    {canCook && (
                      <Badge className="bg-green-600 text-xs">
                        <Sparkles className="mr-1 size-2 sm:size-3" />
                        Can Cook
                      </Badge>
                    )}
                  </div>
                </div>
                <button
                  aria-label={
                    isBookmarked ? "Remove from bookmarks" : "Add to bookmarks"
                  }
                  className={`ml-2 flex-shrink-0 rounded-full p-2 transition-colors ${
                    isBookmarked
                      ? "bg-red-500 text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onBookmark(recipe.id);
                  }}
                  type="button"
                >
                  <Heart
                    className={`size-4 sm:size-5 ${isBookmarked ? "fill-current" : ""}`}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      </CardHeader>
      <ScrollArea className="h-[calc(90vh-300px)]">
        <CardContent className="p-4 sm:p-6">
          {loading && (
            <div
              aria-label="Loading recipe details"
              className="flex items-center justify-center py-8"
              role="status"
            >
              <div className="size-8 animate-spin rounded-full border-primary border-b-2" />
            </div>
          )}
          {loadFailed && !loading && (
            <div className="py-8 text-center" role="alert">
              <p className="mb-4 text-gray-700 text-sm sm:text-base">
                Could not load the ingredients and steps of this recipe.
              </p>
              <Button onClick={onRetry} variant="outline">
                Try again
              </Button>
            </div>
          )}
          {showDetails && (
            <div className="space-y-6">
              {/* Quick Add to Shopping List Button */}
              {missingIngredients.length > 0 &&
                userShoppingLists.length > 0 && (
                  <div className="mb-4 flex justify-end">
                    <Button
                      className="flex items-center space-x-2"
                      onClick={() => setShowAddToShoppingModal(true)}
                      variant="default"
                    >
                      <ShoppingCart className="mr-2 size-4" />
                      <span>Add missing ingredients to shopping list</span>
                    </Button>
                  </div>
                )}
              {/* Recipe Stats */}
              <div className="grid grid-cols-3 gap-2 text-center sm:gap-4">
                <div className="rounded-lg bg-gray-50 p-3 sm:p-4">
                  <div className="mb-1 flex items-center justify-center sm:mb-2">
                    <Timer className="size-4 text-blue-600 sm:size-5" />
                  </div>
                  <div className="font-bold text-gray-900 text-lg tabular-nums sm:text-2xl">
                    {recipe.prep_time}
                  </div>
                  <div className="text-gray-600 text-xs sm:text-sm">
                    Prep Time
                  </div>
                </div>
                <div className="rounded-lg bg-gray-50 p-3 sm:p-4">
                  <div className="mb-1 flex items-center justify-center sm:mb-2">
                    <ChefHat className="size-4 text-orange-600 sm:size-5" />
                  </div>
                  <div className="font-bold text-gray-900 text-lg tabular-nums sm:text-2xl">
                    {recipe.cook_time}
                  </div>
                  <div className="text-gray-600 text-xs sm:text-sm">
                    Cook Time
                  </div>
                </div>
                <div className="rounded-lg bg-gray-50 p-3 sm:p-4">
                  <div className="mb-1 flex items-center justify-center sm:mb-2">
                    <Users className="size-4 text-green-600 sm:size-5" />
                  </div>
                  <div className="font-bold text-gray-900 text-lg tabular-nums sm:text-2xl">
                    {recipe.servings}
                  </div>
                  <div className="text-gray-600 text-xs sm:text-sm">
                    Servings
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-6 sm:gap-8 lg:grid-cols-2">
                {/* Ingredients */}
                <div>
                  <div className="mb-3 flex items-center space-x-2 sm:mb-4">
                    <Utensils className="size-4 text-gray-600 sm:size-5" />
                    <h3 className="text-balance font-semibold text-base text-gray-900 sm:text-lg">
                      Ingredients
                    </h3>
                  </div>
                  {ingredients.length > 0 ? (
                    <div className="space-y-2 sm:space-y-3">
                      {ingredients.map((ingredient) => {
                        // You may want to pass in a checkIngredientAvailability function as a prop for full generality
                        // For now, just show all ingredients
                        return (
                          <div
                            className="flex items-center justify-between rounded-lg border p-2 transition-colors sm:p-3"
                            key={ingredient.id}
                          >
                            <div className="flex min-w-0 flex-1 items-center space-x-2">
                              <div className="size-2 flex-shrink-0 rounded-full bg-gray-300 sm:size-3" />
                              <div className="flex items-center space-x-1">
                                <span className="truncate font-medium text-sm sm:text-base">
                                  {ingredient.ingredient_name}
                                </span>
                              </div>
                            </div>
                            <div className="ml-2 flex-shrink-0 text-xs sm:text-sm">
                              {ingredient.quantity} {ingredient.unit}
                              {ingredient.notes && (
                                <span className="ml-1 hidden text-gray-500 sm:inline">
                                  ({ingredient.notes})
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-gray-500 text-sm italic sm:text-base">
                      No ingredients listed for this recipe.
                    </p>
                  )}
                </div>
                {/* Instructions */}
                <div>
                  <div className="mb-3 flex items-center space-x-2 sm:mb-4">
                    <BookOpen className="size-4 text-gray-600 sm:size-5" />
                    <h3 className="text-balance font-semibold text-base text-gray-900 sm:text-lg">
                      Instructions
                    </h3>
                  </div>
                  {instructions.length > 0 ? (
                    <div className="space-y-3 sm:space-y-4">
                      {instructions.map((instruction) => (
                        <div
                          className="flex space-x-3 sm:space-x-4"
                          key={instruction.id}
                        >
                          <div className="flex-shrink-0">
                            <div className="flex size-6 items-center justify-center rounded-full bg-primary font-medium text-white text-xs tabular-nums sm:size-8 sm:text-sm">
                              {instruction.step_number}
                            </div>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-gray-700 text-sm leading-relaxed sm:text-base">
                              {instruction.instruction}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-gray-500 text-sm italic sm:text-base">
                      No instructions available for this recipe.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </ScrollArea>
      {/* Shared recipes have no owner, so nobody can change them */}
      <RecipeActions
        deleting={deleting}
        loading={loading}
        onCreateLeftover={() => setShowCreateLeftoverModal(true)}
        onDelete={isOwner ? onDelete : undefined}
        onEdit={isOwner ? onEdit : undefined}
        openingEdit={openingEdit}
      />
    </Dialog>
  );
};

export const RecipeDetailModal = React.memo(RecipeDetailModalRaw);
