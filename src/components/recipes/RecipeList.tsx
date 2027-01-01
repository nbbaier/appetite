import React from "react";
import type { RecipeMatchResult } from "../../lib/database";
import type { Recipe } from "../../types";
import { RecipeCard } from "./RecipeCard";

interface RecipeListProps {
  bookmarkedRecipes: string[];
  /** Adds the percentage and missing ingredients to the recipes with these ids. */
  canCookMatches?: RecipeMatchResult[];
  onBookmark: (id: string) => void;
  onDelete?: (recipe: Recipe) => void;
  onEdit?: (recipe: Recipe) => void;
  onSelectRecipe: (recipe: Recipe | RecipeMatchResult) => void;
  /** A match stands in for a recipe that is not loaded. */
  recipes: (Recipe | RecipeMatchResult)[];
}

// Fills whole rows with one, two and three columns, so the groups look like one grid.
const GROUP_SIZE = 12;

function getRecipeId(recipe: Recipe | RecipeMatchResult) {
  return "id" in recipe ? recipe.id : recipe.recipe_id;
}

const RecipeListComponent: React.FC<RecipeListProps> = ({
  recipes,
  bookmarkedRecipes,
  onBookmark,
  onSelectRecipe,
  canCookMatches,
  onEdit,
  onDelete,
}) => {
  const canCookMatchById = React.useMemo(() => {
    const matchMap = new Map<string, RecipeMatchResult>();

    for (const match of canCookMatches ?? []) {
      matchMap.set(match.recipe_id, match);
    }

    return matchMap;
  }, [canCookMatches]);

  const groups: RecipeListProps["recipes"][] = [];
  for (let start = 0; start < recipes.length; start += GROUP_SIZE) {
    groups.push(recipes.slice(start, start + GROUP_SIZE));
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {groups.map((group, index) => (
        // The browser skips the groups that are out of view, so that a long list
        // stays fast. It needs to guess their height until it has drawn them, and
        // cuts off what sticks out, so the padding leaves room for focus rings.
        <div
          className="-m-4 grid grid-cols-1 gap-4 p-4 [contain-intrinsic-height:auto_270rem] [content-visibility:auto] sm:grid-cols-2 sm:gap-6 sm:[contain-intrinsic-height:auto_140rem] lg:grid-cols-3 lg:[contain-intrinsic-height:auto_94rem]"
          // biome-ignore lint/suspicious/noArrayIndexKey: a group is a range of positions
          key={index}
        >
          {group.map((recipe) => {
            const recipeId = getRecipeId(recipe);
            const matchInfo = canCookMatchById.get(recipeId);

            return (
              <RecipeCard
                isBookmarked={bookmarkedRecipes.includes(recipeId)}
                key={recipeId}
                matchPercentage={matchInfo?.match_percentage}
                missingIngredients={matchInfo?.missing_ingredients}
                onBookmark={onBookmark}
                onClick={onSelectRecipe}
                onDelete={onDelete}
                onEdit={onEdit}
                recipe={recipe}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
};

export const RecipeList = React.memo(RecipeListComponent);
