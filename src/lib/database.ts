import { z } from "zod";
import type {
  ChatMessage,
  Conversation,
  Ingredient,
  Leftover,
  NewRow,
  Recipe,
  RecipeIngredient,
  RecipeInstruction,
  RecipeWithDetails,
  ShoppingList,
  ShoppingListItem,
  UserPreferences,
  UserProfile,
} from "../types";
import { calendarDateFromToday } from "./dates";
import { handleApiError } from "./errorUtils";
import { supabase } from "./supabase";
import {
  chatMessageInsertSchema,
  chatMessageSchema,
  conversationInsertSchema,
  conversationSchema,
  conversationUpdateSchema,
  ingredientInsertSchema,
  ingredientSchema,
  ingredientUpdateSchema,
  leftoverInsertSchema,
  leftoverSchema,
  leftoverUpdateSchema,
  type RecipeInput,
  recipeIngredientSchema,
  recipeInputSchema,
  recipeInstructionSchema,
  recipeSchema,
  shoppingListInsertSchema,
  shoppingListItemInsertSchema,
  shoppingListItemSchema,
  shoppingListItemUpdateSchema,
  shoppingListSchema,
  shoppingListUpdateSchema,
  userPreferencesSchema,
  userPreferencesUpdateSchema,
  userProfileSchema,
  userProfileUpdateSchema,
  validateArrayOrThrow,
  validateOrThrow,
} from "./validation";

// Type for Supabase function result
export interface RecipeMatchResult {
  /** Whole number. 100 only if nothing is missing. */
  match_percentage: number;
  missing_ingredients: string[];
  recipe_id: string;
  recipe_title: string;
}

// Rounded once, here, so that a card, its filter and its sort order cannot
// disagree: 66.67 is shown as 67% and passes a minimum of 67.
function toWholePercentage(percentage: number, isComplete: boolean): number {
  const highest = isComplete ? 100 : 99;
  return Math.min(Math.round(percentage), highest);
}

// The first few rows of a query, plus how many rows matched in total
export interface LimitedRows<T> {
  rows: T[];
  total: number;
}

/** A purchase of which nobody knows yet whether the pantry has it. */
export interface PantryAttempt {
  added: number;
  id: string;
  /** The amount it would bring an ingredient to that was there already. */
  quantity?: number;
  /** The ingredient it was added to, once that is certain. */
  savedId?: string;
  unitBefore?: string;
  /** When that ingredient had last changed before. */
  updatedAt?: string;
}

/** What a purchase did to the pantry, for taking it back. */
export interface PantryPurchase {
  added: number;
  ingredientId: string;
  isNewIngredient: boolean;
  isTakenBack?: boolean;
  /** Set while it is not known whether taking it back was saved. */
  takeBackAttempt?: { quantity: number; updatedAt: string };
  unit: string;
  unitBefore: string;
  /** When the purchase was saved. */
  updatedAt: string;
}

export type TakeBackResult =
  | { kind: "updated"; ingredient: Ingredient }
  | { kind: "deleted"; ingredientId: string }
  /** It is not certain what to take out, so nothing was changed. */
  | { kind: "kept" };

const toPurchase = (
  saved: Ingredient,
  { added, quantity, unitBefore }: PantryAttempt
): PantryPurchase => ({
  added,
  ingredientId: saved.id,
  isNewIngredient: quantity === undefined,
  unit: saved.unit,
  unitBefore: unitBefore ?? saved.unit,
  updatedAt: saved.updated_at,
});

const toColumnPrecision = (quantity: number) =>
  Math.round(quantity * 100) / 100;

/**
 * Keeps a purchase from being counted twice. Pass the same `attempts` for every
 * purchase, and the same `purchaseId` when trying one again after a failure.
 */
export interface PantryRetry {
  attempts: Map<string, PantryAttempt>;
  purchaseId: string;
}

const NO_RETRY = (): PantryRetry => ({ attempts: new Map(), purchaseId: "" });

const ADD_TRIES = 5;

/**
 * Changes an ingredient, or deletes it without `changes`, but only if nobody
 * changed it since it was read, such as on another phone. Undefined if so.
 */
async function changeIfStillAsRead(
  { id, updated_at }: Ingredient,
  changes?: Pick<Ingredient, "quantity" | "unit">
): Promise<Ingredient | undefined> {
  const table = supabase.from("ingredients");
  const { data, error } = await (changes
    ? table.update(validateOrThrow(ingredientUpdateSchema, changes))
    : table.delete()
  )
    .eq("id", id)
    .eq("updated_at", updated_at)
    .select()
    .maybeSingle();

  if (error) {
    throw error;
  }
  return data ? validateOrThrow(ingredientSchema, data) : undefined;
}

/** Finds out from the current rows which of the attempts were saved. */
function settleAttempts(
  attempts: Map<string, PantryAttempt>,
  rows: Ingredient[] | null
) {
  for (const [purchaseId, attempt] of attempts) {
    const row = rows?.find(({ id }) => id === attempt.id);
    if (!row || attempt.savedId) {
      continue;
    }
    const isNew = attempt.quantity === undefined;
    const wasSaved =
      isNew ||
      (row.quantity === attempt.quantity &&
        row.updated_at !== attempt.updatedAt);
    if (wasSaved) {
      attempts.set(purchaseId, { ...attempt, savedId: row.id });
    } else {
      attempts.delete(purchaseId);
    }
  }
}

// get_low_stock_ingredients filters by user but does not return user_id
const lowStockRowSchema = ingredientSchema.omit({ user_id: true });

// A failed count request can come back as a null count with no error
const countSchema = z.number().int().nonnegative();

const canCookSummarySchema = z.object({
  total: countSchema,
  recipes: z.array(recipeSchema),
});

const savedRecipeSchema = z.object({
  recipe: recipeSchema,
  ingredients: z.array(recipeIngredientSchema),
  instructions: z.array(recipeInstructionSchema),
});

// The most rows the API returns for one request
const PAGE_SIZE = 1000;

/**
 * Loads every row of a query, however many requests that takes. Without this, a
 * long list is cut off without an error. Each page starts after the last row of
 * the one before, not at a position, so that rows which are added or deleted
 * meanwhile cannot shift the others.
 */
async function loadAllPages<Row>(
  loadPage: (
    last: Row | undefined
  ) => PromiseLike<{ data: Row[] | null; error: unknown }>,
  onFirstPage?: (rows: Row[]) => void
): Promise<Row[]> {
  const rows: Row[] = [];
  while (true) {
    // biome-ignore lint/performance/noAwaitInLoops: see above
    const { data, error } = await loadPage(rows.at(-1));
    if (error) {
      throw error;
    }
    const page = data ?? [];
    const isFirst = rows.length === 0;
    rows.push(...page);
    if (page.length < PAGE_SIZE) {
      return rows;
    }
    if (isFirst) {
      onFirstPage?.(page);
    }
  }
}

/**
 * Every row of a table that matches the filter, newest first. Calls onFirstPage
 * if there are more rows than fit in one request.
 */
function loadAllRows<Row extends { created_at: string; id: string }>(
  table: string,
  filter?: { column: string; value: string },
  onFirstPage?: (rows: Row[]) => void
): Promise<Row[]> {
  return loadAllPages<Row>((last) => {
    let query = supabase.from(table).select("*");
    if (filter) {
      query = query.eq(filter.column, filter.value);
    }
    if (last) {
      // Rows that were added in one go have the same time.
      const time = `"${last.created_at}"`;
      query = query.or(
        `created_at.lt.${time},and(created_at.eq.${time},id.lt.${last.id})`
      );
    }
    return query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PAGE_SIZE);
  }, onFirstPage);
}

/**
 * The app models an empty column as undefined, which a request leaves out: the
 * column would keep its old value. Returns null for the columns of `row` that
 * are given as undefined, to empty them.
 */
function emptied(row: object, columns: string[]): Record<string, null> {
  const values = new Map(Object.entries(row));
  const empty = columns.filter(
    (column) => values.has(column) && values.get(column) === undefined
  );
  return Object.fromEntries(empty.map((column) => [column, null]));
}

// In-memory cache utility
const _cache: Record<string, unknown> = {};
const _currentLoads = new Map<string, symbol>();
export function getFromCache<T>(key: string): T | undefined {
  return _cache[key] as T | undefined;
}
export function setToCache<T>(key: string, value: T): void {
  _cache[key] = value;
}
/**
 * Call before downloading data for the cache. The returned function stores the
 * result, unless the key was cleared or loaded again in the meantime: the data
 * may then be out of date. It returns whether the result was stored.
 */
export function startCacheLoad<T>(key: string): (value: T) => boolean {
  const load = Symbol(key);
  _currentLoads.set(key, load);
  return (value) => {
    if (_currentLoads.get(key) !== load) {
      return false;
    }
    setToCache(key, value);
    return true;
  };
}
export function clearCache(key?: string): void {
  if (key) {
    _currentLoads.delete(key);
    delete _cache[key];
  } else {
    _currentLoads.clear();
    for (const k of Object.keys(_cache)) {
      delete _cache[k];
    }
  }
}

// Ingredient operations
export const ingredientService = {
  async count(userId: string): Promise<number> {
    const { count, error } = await supabase
      .from("ingredients")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);

    if (error) {
      throw error;
    }

    return validateOrThrow(countSchema, count);
  },

  async getAll(userId: string): Promise<Ingredient[]> {
    const data = await loadAllRows("ingredients", {
      column: "user_id",
      value: userId,
    });

    // Validate all returned ingredients
    return validateArrayOrThrow(ingredientSchema, data);
  },

  async create(ingredient: NewRow<Ingredient>): Promise<Ingredient> {
    // Validate input data
    const validatedInput = validateOrThrow(ingredientInsertSchema, ingredient);

    const { data, error } = await supabase
      .from("ingredients")
      .upsert({
        ...validatedInput,
        ...emptied(ingredient, ["expiration_date"]),
      })
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(ingredientSchema, data);
  },

  /**
   * Adds all ingredients in one statement, so the batch is all or nothing:
   * if any row is invalid or rejected, none are saved.
   */
  async createMany(ingredients: NewRow<Ingredient>[]): Promise<Ingredient[]> {
    const validatedInputs = validateArrayOrThrow(
      ingredientInsertSchema,
      ingredients
    );

    // A bulk insert writes the union of all rows' columns. Without
    // defaultToNull: false, a row lacking a column that another row sets would
    // get null instead of the column default.
    const { data, error } = await supabase
      .from("ingredients")
      .upsert(validatedInputs, { defaultToNull: false })
      .select();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateArrayOrThrow(ingredientSchema, data || []);
  },

  async update(id: string, updates: Partial<Ingredient>): Promise<Ingredient> {
    // Validate input data
    const validatedUpdates = validateOrThrow(ingredientUpdateSchema, updates);

    const { data, error } = await supabase
      .from("ingredients")
      .update({ ...validatedUpdates, ...emptied(updates, ["expiration_date"]) })
      .eq("id", id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(ingredientSchema, data);
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase.from("ingredients").delete().eq("id", id);

    if (error) {
      throw error;
    }
  },

  async getExpiringSoon(
    userId: string,
    { days, limit }: { days: number; limit: number }
  ): Promise<LimitedRows<Ingredient>> {
    const { data, count, error } = await supabase
      .from("ingredients")
      .select("*", { count: "exact" })
      .eq("user_id", userId)
      .not("expiration_date", "is", null)
      .lte("expiration_date", calendarDateFromToday(days))
      .order("expiration_date", { ascending: true })
      .limit(limit);

    if (error) {
      throw error;
    }

    return {
      rows: validateArrayOrThrow(ingredientSchema, data || []),
      total: validateOrThrow(countSchema, count),
    };
  },

  async addOrUpdateFromShopping(
    userId: string,
    itemName: string,
    quantity: number,
    unit: string,
    category = "Other",
    { attempts, purchaseId }: PantryRetry = NO_RETRY(),
    triesLeft = ADD_TRIES
  ): Promise<{ ingredient: Ingredient; purchase: PantryPurchase }> {
    // First, check if an ingredient with similar name already exists
    const { data: existingIngredients, error: searchError } = await supabase
      .from("ingredients")
      .select("*")
      .eq("user_id", userId)
      .ilike("name", `%${itemName}%`);

    if (searchError) {
      throw searchError;
    }

    // Before this purchase changes an amount that they are compared with
    settleAttempts(attempts, existingIngredients);
    const earlier = attempts.get(purchaseId);
    const savedEarlier = existingIngredients?.find(
      ({ id }: Ingredient) => id === earlier?.savedId
    );
    if (earlier && savedEarlier) {
      attempts.delete(purchaseId);
      const ingredient = validateOrThrow(ingredientSchema, savedEarlier);
      return { ingredient, purchase: toPurchase(ingredient, earlier) };
    }

    // Find exact or close match
    const existingIngredient = existingIngredients?.find(
      (ingredient: Ingredient) =>
        ingredient.name.toLowerCase() === itemName.toLowerCase() ||
        ingredient.name.toLowerCase().includes(itemName.toLowerCase()) ||
        itemName.toLowerCase().includes(ingredient.name.toLowerCase())
    );

    if (existingIngredient) {
      // Update existing ingredient quantity
      const newQuantity = toColumnPrecision(
        (existingIngredient.quantity || 0) + quantity
      );
      const attempt: PantryAttempt = {
        added: quantity,
        id: existingIngredient.id,
        quantity: newQuantity,
        unitBefore: existingIngredient.unit ?? "",
        updatedAt: existingIngredient.updated_at,
      };
      attempts.set(purchaseId, attempt);
      const updated = await changeIfStillAsRead(existingIngredient, {
        quantity: newQuantity,
        unit: unit || existingIngredient.unit, // Keep existing unit if new one is empty
      });
      attempts.delete(purchaseId);
      if (!updated) {
        if (triesLeft <= 1) {
          throw new Error("Your pantry keeps changing. Please try again.");
        }
        // Start again from the amount that is there now
        return this.addOrUpdateFromShopping(
          userId,
          itemName,
          quantity,
          unit,
          category,
          { attempts, purchaseId },
          triesLeft - 1
        );
      }
      return { ingredient: updated, purchase: toPurchase(updated, attempt) };
    }
    // Create new ingredient
    const newId = crypto.randomUUID();
    const attempt: PantryAttempt = { added: quantity, id: newId };
    attempts.set(purchaseId, attempt);
    const created = await this.create({
      id: newId,
      user_id: userId,
      name: itemName,
      quantity,
      unit,
      category,
      notes: "Added from shopping list",
    });
    attempts.delete(purchaseId);
    return { ingredient: created, purchase: toPurchase(created, attempt) };
  },

  /**
   * Takes what a purchase added out of the pantry again, or what is left of it.
   * Marks that in `purchase`, so that trying again after a failure does not
   * take it out twice. `onAttempt` can store it before the pantry changes.
   */
  async takeBackPurchase(
    purchase: PantryPurchase,
    onAttempt?: () => void
  ): Promise<TakeBackResult> {
    const { added, ingredientId, isNewIngredient, unit, unitBefore } = purchase;
    const { data, error } = await supabase
      .from("ingredients")
      .select("*")
      .eq("id", ingredientId)
      .maybeSingle();

    if (error) {
      throw error;
    }
    if (!data) {
      purchase.isTakenBack = true;
      return { kind: "deleted", ingredientId };
    }

    const row = validateOrThrow(ingredientSchema, data);
    const { takeBackAttempt } = purchase;
    const hasChangedSinceAttempt =
      takeBackAttempt !== undefined &&
      row.updated_at !== takeBackAttempt.updatedAt;
    if (
      purchase.isTakenBack ||
      (hasChangedSinceAttempt && row.quantity === takeBackAttempt.quantity)
    ) {
      purchase.isTakenBack = true;
      return { kind: "updated", ingredient: row };
    }
    if (hasChangedSinceAttempt) {
      // By something else, before or after the attempt or instead of it
      return { kind: "kept" };
    }
    const isUnchanged = row.updated_at === purchase.updatedAt;
    const mixesUnits = unitBefore !== "" && unitBefore !== unit;
    if (row.unit !== unit || (mixesUnits && !isUnchanged)) {
      return { kind: "kept" };
    }

    const quantity = Math.max(0, toColumnPrecision(row.quantity - added));
    const removesRow = isNewIngredient && quantity === 0;
    if (!removesRow) {
      purchase.takeBackAttempt = { quantity, updatedAt: row.updated_at };
      onAttempt?.();
    }
    const changed = await changeIfStillAsRead(
      row,
      removesRow
        ? undefined
        : { quantity, unit: isUnchanged ? unitBefore : unit }
    );
    if (!changed) {
      purchase.takeBackAttempt = undefined;
      throw new Error("Your pantry has just changed. Please try again.");
    }
    purchase.isTakenBack = true;
    return removesRow
      ? { kind: "deleted", ingredientId }
      : { kind: "updated", ingredient: changed };
  },

  async getLowStockItems(
    userId: string,
    limit: number
  ): Promise<LimitedRows<Ingredient>> {
    const { data, count, error } = await supabase
      .rpc(
        "get_low_stock_ingredients",
        { user_uuid: userId },
        { count: "exact" }
      )
      .limit(limit);

    if (error) {
      throw error;
    }

    return {
      rows: validateArrayOrThrow(lowStockRowSchema, data || []).map((row) => ({
        ...row,
        user_id: userId,
      })),
      total: validateOrThrow(countSchema, count),
    };
  },

  async updateStockThreshold(
    id: string,
    threshold: number
  ): Promise<Ingredient> {
    // Validate input using schema
    validateOrThrow(ingredientUpdateSchema, { low_stock_threshold: threshold });

    const { data, error } = await supabase
      .from("ingredients")
      .update({ low_stock_threshold: threshold })
      .eq("id", id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(ingredientSchema, data);
  },
};

/**
 * Adds a recipe, or replaces the one with this id, together with its
 * ingredients and steps. The database saves all of it or nothing, and takes the
 * owner from the session.
 */
async function saveRecipe(
  input: RecipeInput,
  { id, newId }: { id?: string; newId?: string }
): Promise<RecipeWithDetails> {
  const { data, error } = await supabase.rpc("save_recipe", {
    p_recipe: { ...validateOrThrow(recipeInputSchema, input), id: newId },
    ...(id && { p_recipe_id: id }),
  });

  if (error) {
    throw error;
  }

  return validateOrThrow(savedRecipeSchema, data);
}

// Recipe operations
export const recipeService = {
  // Shared recipes plus the user's own
  async count(userId: string): Promise<number> {
    const { count, error } = await supabase
      .from("recipes")
      .select("id", { count: "exact", head: true })
      .or(`user_id.is.null,user_id.eq.${userId}`);

    if (error) {
      throw error;
    }

    return validateOrThrow(countSchema, count);
  },

  // Calls onFirstPage with the newest recipes if loading all takes longer
  async getAll(onFirstPage?: (newest: Recipe[]) => void): Promise<Recipe[]> {
    const data = await loadAllRows("recipes", undefined, (rows) =>
      onFirstPage?.(validateArrayOrThrow(recipeSchema, rows))
    );

    // Validate all returned recipes
    return validateArrayOrThrow(recipeSchema, data);
  },

  async getById(id: string): Promise<Recipe | null> {
    try {
      const { data, error } = await supabase
        .from("recipes")
        .select("*")
        .eq("id", id)
        .single();

      if (error) {
        throw error;
      }

      // Validate output data
      return data ? validateOrThrow(recipeSchema, data) : null;
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "PGRST116"
      ) {
        return null; // Not found
      }
      if (
        typeof error === "object" &&
        error !== null &&
        "message" in error &&
        typeof (error as { message?: string }).message === "string" &&
        (error as { message?: string }).message?.includes(
          "multiple (or no) rows returned"
        )
      ) {
        return null; // Not found
      }
      console.error("Error loading recipe:", error);
      throw new Error(handleApiError(error));
    }
  },

  async getIngredients(recipeId: string): Promise<RecipeIngredient[]> {
    const { data, error } = await supabase
      .from("recipe_ingredients")
      .select("*")
      .eq("recipe_id", recipeId)
      .order("ingredient_name");

    if (error) {
      throw error;
    }

    // Validate all returned recipe ingredients
    return validateArrayOrThrow(recipeIngredientSchema, data || []);
  },

  async getInstructions(recipeId: string): Promise<RecipeInstruction[]> {
    const { data, error } = await supabase
      .from("recipe_instructions")
      .select("*")
      .eq("recipe_id", recipeId)
      .order("step_number");

    if (error) {
      throw error;
    }

    // Validate all returned recipe instructions
    return validateArrayOrThrow(recipeInstructionSchema, data || []);
  },

  // Null if the recipe is gone
  async getWithDetails(id: string): Promise<RecipeWithDetails | null> {
    const [recipe, ingredients, instructions] = await Promise.all([
      this.getById(id),
      this.getIngredients(id),
      this.getInstructions(id),
    ]);
    return recipe && { recipe, ingredients, instructions };
  },

  // Same matching rule as getCanCook, evaluated in the database against the
  // signed-in user's whole pantry
  async getCanCookSummary(limit: number): Promise<LimitedRows<Recipe>> {
    const { data, error } = await supabase.rpc("get_can_cook_summary", {
      recipe_limit: limit,
    });

    if (error) {
      throw error;
    }

    const { recipes, total } = validateOrThrow(canCookSummarySchema, data);
    return { rows: recipes, total };
  },

  async getCanCook(userIngredients: string[]): Promise<Recipe[]> {
    if (userIngredients.length === 0) {
      return [];
    }

    // Get all recipes with their ingredients
    const { data: recipesWithIngredients, error } = await supabase
      .from("recipes")
      .select(`
        *,
        recipe_ingredients (
          ingredient_name,
          quantity,
          unit
        )
      `);

    if (error) {
      throw error;
    }

    // Filter recipes that can be made with available ingredients
    const canCookRecipes =
      recipesWithIngredients?.filter(
        (recipe: { recipe_ingredients?: { ingredient_name: string }[] }) => {
          const requiredIngredients =
            recipe.recipe_ingredients?.map((ri: { ingredient_name: string }) =>
              ri.ingredient_name.toLowerCase()
            ) || [];

          return (
            requiredIngredients.length > 0 &&
            requiredIngredients.every((required: string) =>
              userIngredients.some(
                (available: string) =>
                  available.toLowerCase().includes(required) ||
                  required.includes(available.toLowerCase())
              )
            )
          );
        }
      ) || [];

    return canCookRecipes;
  },

  // With an id, adding the recipe again replaces it: see useDraftIds
  create(input: RecipeInput, newId?: string): Promise<RecipeWithDetails> {
    return saveRecipe(input, { newId });
  },

  // Replaces every field, ingredient and step
  update(id: string, input: RecipeInput): Promise<RecipeWithDetails> {
    return saveRecipe(input, { id });
  },

  // Returns false when no row was deleted, which is not an error to PostgREST
  async delete(id: string): Promise<boolean> {
    const { data, error } = await supabase
      .from("recipes")
      .delete()
      .eq("id", id)
      .select("id");

    if (error) {
      throw error;
    }

    return data.length > 0;
  },

  async getRecipeMatchesForPantry(
    userId: string,
    options?: {
      minMatchPercentage?: number;
      maxMissingIngredients?: number;
      limit?: number;
      offset?: number;
    }
  ): Promise<RecipeMatchResult[]> {
    const {
      minMatchPercentage = 0,
      maxMissingIngredients = null,
      limit = 50,
      offset = 0,
    } = options || {};
    const { data, error } = await supabase.rpc("match_recipes_to_pantry", {
      user_id: userId,
      min_match_percentage: minMatchPercentage,
      max_missing_ingredients: maxMissingIngredients,
      limit_count: limit,
      offset_count: offset,
    });
    if (error) {
      throw error;
    }
    return (data || []).map((row: RecipeMatchResult) => {
      const missing = Array.isArray(row.missing_ingredients)
        ? row.missing_ingredients
        : [];
      return {
        recipe_id: row.recipe_id,
        recipe_title: row.recipe_title,
        match_percentage: toWholePercentage(
          Number(row.match_percentage),
          missing.length === 0
        ),
        missing_ingredients: missing,
      };
    });
  },
};

// Bookmark operations
export const bookmarkService = {
  async getUserBookmarks(userId: string): Promise<string[]> {
    const bookmarks = await loadAllPages<{
      id: string;
      recipe_id: string;
    }>((last) => {
      const query = supabase
        .from("user_bookmarks")
        .select("id, recipe_id")
        .eq("user_id", userId);
      return (last ? query.gt("id", last.id) : query)
        .order("id")
        .limit(PAGE_SIZE);
    });
    return bookmarks.map((bookmark) => bookmark.recipe_id);
  },

  async addBookmark(userId: string, recipeId: string): Promise<boolean> {
    const { error } = await supabase
      .from("user_bookmarks")
      .insert([{ user_id: userId, recipe_id: recipeId }]);

    if (error) {
      if (error.code === "23505") {
        // Duplicate key error - bookmark already exists
        return false;
      }
      throw error;
    }
    return true;
  },

  async removeBookmark(userId: string, recipeId: string): Promise<void> {
    const { error } = await supabase
      .from("user_bookmarks")
      .delete()
      .eq("user_id", userId)
      .eq("recipe_id", recipeId);

    if (error) {
      throw error;
    }
  },
};

// Shopping List operations
export const shoppingListService = {
  async getAllLists(userId: string): Promise<ShoppingList[]> {
    const data = await loadAllRows("shopping_lists", {
      column: "user_id",
      value: userId,
    });

    // Validate all returned shopping lists
    return validateArrayOrThrow(shoppingListSchema, data) as ShoppingList[];
  },

  async createList(list: NewRow<ShoppingList>): Promise<ShoppingList> {
    // Validate input data
    const validatedInput = validateOrThrow(shoppingListInsertSchema, list);

    const { data, error } = await supabase
      .from("shopping_lists")
      .upsert(validatedInput)
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(shoppingListSchema, data) as ShoppingList;
  },

  async updateList(
    id: string,
    updates: Partial<ShoppingList>
  ): Promise<ShoppingList> {
    // Validate input data
    const validatedUpdates = validateOrThrow(shoppingListUpdateSchema, updates);

    const { data, error } = await supabase
      .from("shopping_lists")
      .update(validatedUpdates)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(shoppingListSchema, data) as ShoppingList;
  },

  async deleteList(id: string): Promise<void> {
    const { error } = await supabase
      .from("shopping_lists")
      .delete()
      .eq("id", id);

    if (error) {
      throw error;
    }
  },

  async getListItems(listId: string): Promise<ShoppingListItem[]> {
    const data = await loadAllRows("shopping_list_items", {
      column: "shopping_list_id",
      value: listId,
    });

    // Validate all returned shopping list items
    return validateArrayOrThrow(shoppingListItemSchema, data);
  },

  async createItem(item: NewRow<ShoppingListItem>): Promise<ShoppingListItem> {
    // Validate input data
    const validatedInput = validateOrThrow(shoppingListItemInsertSchema, item);

    const { data, error } = await supabase
      .from("shopping_list_items")
      .upsert(validatedInput)
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(shoppingListItemSchema, data);
  },

  async updateItem(
    id: string,
    updates: Partial<ShoppingListItem>
  ): Promise<ShoppingListItem> {
    // Validate input data
    const validatedUpdates = validateOrThrow(
      shoppingListItemUpdateSchema,
      updates
    );

    const { data, error } = await supabase
      .from("shopping_list_items")
      .update(validatedUpdates)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(shoppingListItemSchema, data);
  },

  async deleteItem(id: string): Promise<void> {
    const { error } = await supabase
      .from("shopping_list_items")
      .delete()
      .eq("id", id);

    if (error) {
      throw error;
    }
  },

  async togglePurchased(
    id: string,
    isPurchased: boolean
  ): Promise<ShoppingListItem> {
    const { data, error } = await supabase
      .from("shopping_list_items")
      .update({ is_purchased: isPurchased })
      .eq("id", id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(shoppingListItemSchema, data);
  },

  async createFromRecipe(
    listId: string,
    recipeId: string,
    userIngredients: Ingredient[],
    getDraftId: (key: string) => string
  ): Promise<ShoppingListItem[]> {
    // Get recipe ingredients
    const recipeIngredients = await recipeService.getIngredients(recipeId);

    // Filter out ingredients the user already has
    const neededIngredients = recipeIngredients.filter(
      (recipeIng) =>
        !userIngredients.some(
          (userIng) =>
            userIng.name
              .toLowerCase()
              .includes(recipeIng.ingredient_name.toLowerCase()) ||
            recipeIng.ingredient_name
              .toLowerCase()
              .includes(userIng.name.toLowerCase())
        )
    );

    // Create shopping list items
    const items = neededIngredients.map((ingredient) => ({
      id: getDraftId(`${listId} ${ingredient.id}`),
      shopping_list_id: listId,
      name: ingredient.ingredient_name,
      quantity: ingredient.quantity,
      unit: ingredient.unit,
      category: "Other",
      is_purchased: false,
      notes: ingredient.notes || "",
      recipe_id: recipeId,
    }));

    if (items.length === 0) {
      return [];
    }

    // Validate items before inserting
    const validatedItems = validateArrayOrThrow(
      shoppingListItemInsertSchema,
      items
    );

    const { data, error } = await supabase
      .from("shopping_list_items")
      .upsert(validatedItems)
      .select();

    if (error) {
      throw error;
    }

    // Validate returned data
    return validateArrayOrThrow(shoppingListItemSchema, data || []);
  },
  async addToPantryFromShopping(
    userId: string,
    itemName: string,
    quantity: number,
    unit: string,
    category = "Other",
    retry?: PantryRetry
  ): Promise<{ ingredient: Ingredient; purchase: PantryPurchase }> {
    return await ingredientService.addOrUpdateFromShopping(
      userId,
      itemName,
      quantity,
      unit,
      category,
      retry
    );
  },
};

// Leftover operations
export const leftoverService = {
  async count(userId: string): Promise<number> {
    const { count, error } = await supabase
      .from("leftovers")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);

    if (error) {
      throw error;
    }

    return validateOrThrow(countSchema, count);
  },

  async getAll(userId: string): Promise<Leftover[]> {
    const data = await loadAllRows("leftovers", {
      column: "user_id",
      value: userId,
    });

    // Validate all returned leftovers
    return validateArrayOrThrow(leftoverSchema, data);
  },

  async create(leftover: NewRow<Leftover>): Promise<Leftover> {
    // Validate input data
    const validatedInput = validateOrThrow(leftoverInsertSchema, leftover);

    const { data, error } = await supabase
      .from("leftovers")
      .upsert({
        ...validatedInput,
        ...emptied(leftover, ["expiration_date", "source_recipe_id"]),
      })
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(leftoverSchema, data);
  },

  async update(id: string, updates: Partial<Leftover>): Promise<Leftover> {
    // Validate input data
    const validatedUpdates = validateOrThrow(leftoverUpdateSchema, updates);

    const { data, error } = await supabase
      .from("leftovers")
      .update({
        ...validatedUpdates,
        ...emptied(updates, ["expiration_date", "source_recipe_id"]),
      })
      .eq("id", id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(leftoverSchema, data);
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase.from("leftovers").delete().eq("id", id);

    if (error) {
      throw error;
    }
  },

  async getExpiringSoon(
    userId: string,
    { days, limit }: { days: number; limit: number }
  ): Promise<LimitedRows<Leftover>> {
    const { data, count, error } = await supabase
      .from("leftovers")
      .select("*", { count: "exact" })
      .eq("user_id", userId)
      .not("expiration_date", "is", null)
      .lte("expiration_date", calendarDateFromToday(days))
      .order("expiration_date", { ascending: true })
      .limit(limit);

    if (error) {
      throw error;
    }

    return {
      rows: validateArrayOrThrow(leftoverSchema, data || []),
      total: validateOrThrow(countSchema, count),
    };
  },

  async createFromRecipe(
    userId: string,
    recipeId: string,
    recipeName: string,
    quantity = 1,
    unit = "portions",
    notes?: string,
    id?: string
  ): Promise<Leftover> {
    return await this.create({
      id,
      user_id: userId,
      name: `${recipeName} (Leftovers)`,
      quantity,
      unit,
      expiration_date: calendarDateFromToday(3), // Default 3 days for leftovers
      source_recipe_id: recipeId,
      notes: notes || "Created from recipe",
    });
  },

  async getByRecipe(userId: string, recipeId: string): Promise<Leftover[]> {
    const { data, error } = await supabase
      .from("leftovers")
      .select("*")
      .eq("user_id", userId)
      .eq("source_recipe_id", recipeId)
      .order("created_at", { ascending: false });

    if (error) {
      throw error;
    }

    // Validate all returned leftovers
    return validateArrayOrThrow(leftoverSchema, data || []);
  },
};

// User Profile operations
export const userProfileService = {
  async getProfile(userId: string): Promise<UserProfile | null> {
    try {
      const { data, error } = await supabase
        .from("user_profiles")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) {
        throw error;
      }
      if (!data) {
        return null;
      }
      return validateOrThrow(userProfileSchema, data);
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "PGRST116"
      ) {
        return null; // Not found
      }
      if (
        typeof error === "object" &&
        error !== null &&
        "message" in error &&
        typeof (error as { message?: string }).message === "string" &&
        (error as { message?: string }).message?.includes(
          "multiple (or no) rows returned"
        )
      ) {
        return null; // Not found
      }
      // The Settings page says so itself, so no message from logError.
      console.error("[Error][userProfileService.getProfile]", error);
      throw new Error(handleApiError(error));
    }
  },

  async updateProfile(
    userId: string,
    updates: Partial<UserProfile>
  ): Promise<UserProfile> {
    // Validate input data
    const validatedUpdates = validateOrThrow(userProfileUpdateSchema, updates);

    const { data, error } = await supabase
      .from("user_profiles")
      .update(validatedUpdates)
      .eq("user_id", userId)
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(userProfileSchema, data);
  },
};

// User Preferences operations
export const userPreferencesService = {
  async getPreferences(userId: string): Promise<UserPreferences | null> {
    try {
      const { data, error } = await supabase
        .from("user_preferences")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) {
        throw error;
      }
      if (!data) {
        return null;
      }
      return validateOrThrow(userPreferencesSchema, data);
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "PGRST116"
      ) {
        return null; // Not found
      }
      if (
        typeof error === "object" &&
        error !== null &&
        "message" in error &&
        typeof (error as { message?: string }).message === "string" &&
        (error as { message?: string }).message?.includes(
          "multiple (or no) rows returned"
        )
      ) {
        return null; // Not found
      }
      // The Settings page says so itself, so no message from logError.
      console.error("[Error][userPreferencesService.getPreferences]", error);
      throw new Error(handleApiError(error));
    }
  },

  async updatePreferences(
    userId: string,
    updates: Partial<UserPreferences>
  ): Promise<UserPreferences> {
    // Validate input data
    const validatedUpdates = validateOrThrow(
      userPreferencesUpdateSchema,
      updates
    );

    // Use upsert to either update existing record or create new one
    const dataToUpsert = {
      ...validatedUpdates,
      user_id: userId, // Ensure user_id is included for upsert
    };

    const { data, error } = await supabase
      .from("user_preferences")
      // The row is unique per user. Without this, upsert matches on the primary
      // key, which is not sent, and always tries to insert a second row.
      .upsert(dataToUpsert, { onConflict: "user_id" })
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(userPreferencesSchema, data);
  },
};

// Conversation operations
export const conversationService = {
  async getAll(userId: string): Promise<Conversation[]> {
    const { data, error } = await supabase
      .from("conversations")
      .select("*")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });

    if (error) {
      throw error;
    }

    // Validate all returned conversations
    return validateArrayOrThrow(
      conversationSchema,
      data || []
    ) as Conversation[];
  },

  async create(
    userId: string,
    title: string | null = null
  ): Promise<Conversation> {
    // Validate input data
    const conversationInput = validateOrThrow(conversationInsertSchema, {
      user_id: userId,
      title,
    });

    const { data, error } = await supabase
      .from("conversations")
      .insert([conversationInput])
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(conversationSchema, data) as Conversation;
  },

  async updateTitle(id: string, title: string): Promise<Conversation> {
    // Validate title using schema
    validateOrThrow(conversationUpdateSchema, { title });

    const { data, error } = await supabase
      .from("conversations")
      .update({ title })
      .eq("id", id)
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(conversationSchema, data) as Conversation;
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from("conversations")
      .delete()
      .eq("id", id);
    if (error) {
      throw error;
    }
  },
};

// Message operations
export const chatMessageService = {
  async getAll(conversationId: string): Promise<ChatMessage[]> {
    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("timestamp", { ascending: true });

    if (error) {
      throw error;
    }

    // Validate all returned chat messages
    return validateArrayOrThrow(chatMessageSchema, data || []);
  },

  async create(
    conversationId: string,
    sender: "user" | "ai",
    content: string,
    suggestions?: string[] | null,
    recipes?: Recipe[] | null
  ): Promise<ChatMessage> {
    const messageInput = {
      conversation_id: conversationId,
      sender,
      content,
      ...(suggestions === undefined ? {} : { suggestions }),
      ...(recipes === undefined ? {} : { recipes }),
    };

    const validatedInput = validateOrThrow(
      chatMessageInsertSchema,
      messageInput
    );

    const { data, error } = await supabase
      .from("messages")
      .insert([validatedInput])
      .select()
      .single();

    if (error) {
      throw error;
    }

    // Validate output data
    return validateOrThrow(chatMessageSchema, data);
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase.from("messages").delete().eq("id", id);
    if (error) {
      throw error;
    }
  },
};
