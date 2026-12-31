import React from "react";
import { type CellComponentProps, Grid } from "react-window";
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

interface RecipeGridCellData {
  bookmarkedRecipes: string[];
  columnCount: number;
  onBookmark: (id: string) => void;
  onDelete?: (recipe: Recipe) => void;
  onEdit?: (recipe: Recipe) => void;
  onSelectRecipe: (recipe: Recipe | RecipeMatchResult) => void;
  recipes: (Recipe | RecipeMatchResult)[];
}

function getRecipeId(recipe: Recipe | RecipeMatchResult) {
  return "id" in recipe ? recipe.id : recipe.recipe_id;
}

const RecipeGridCell = ({
  ariaAttributes,
  columnIndex,
  rowIndex,
  style,
  recipes,
  bookmarkedRecipes,
  onBookmark,
  onSelectRecipe,
  onEdit,
  onDelete,
  columnCount,
}: CellComponentProps<RecipeGridCellData>) => {
  const index = rowIndex * columnCount + columnIndex;

  if (index >= recipes.length) {
    return <div aria-hidden="true" style={style} {...ariaAttributes} />;
  }

  const recipe = recipes[index];
  const recipeId = getRecipeId(recipe);

  return (
    <div style={style} {...ariaAttributes}>
      <RecipeCard
        isBookmarked={bookmarkedRecipes.includes(recipeId)}
        onBookmark={onBookmark}
        onClick={() => onSelectRecipe(recipe)}
        onDelete={onDelete}
        onEdit={onEdit}
        recipe={recipe}
      />
    </div>
  );
};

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

  // Virtualize if list is long. The fixed rows have no room for match details.
  if (recipes.length > 30 && !canCookMatches) {
    const columnCount = 3;
    const rowCount = Math.ceil(recipes.length / columnCount);

    return (
      <Grid
        cellComponent={RecipeGridCell}
        cellProps={{
          recipes,
          bookmarkedRecipes,
          onBookmark,
          onSelectRecipe,
          onEdit,
          onDelete,
          columnCount,
        }}
        className="gap-4"
        columnCount={columnCount}
        columnWidth={340}
        rowCount={rowCount}
        rowHeight={320}
        style={{ height: 960, width: 1080 }}
      />
    );
  }

  // Fallback to normal rendering for small lists
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
      {recipes.map((recipe) => {
        const recipeId = getRecipeId(recipe);
        const matchInfo = canCookMatchById.get(recipeId);

        return (
          <RecipeCard
            isBookmarked={bookmarkedRecipes.includes(recipeId)}
            key={recipeId}
            matchPercentage={matchInfo?.match_percentage}
            missingIngredients={matchInfo?.missing_ingredients}
            onBookmark={onBookmark}
            onClick={() => onSelectRecipe(recipe)}
            onDelete={onDelete}
            onEdit={onEdit}
            recipe={recipe}
          />
        );
      })}
    </div>
  );
};

export const RecipeList = React.memo(RecipeListComponent);
