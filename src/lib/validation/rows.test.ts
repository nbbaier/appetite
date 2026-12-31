import { describe, expect, it } from "vitest";
import {
  chatMessageInsertSchema,
  ingredientInsertSchema,
  ingredientSchema,
  ingredientUpdateSchema,
  leftoverSchema,
  leftoverUpdateSchema,
  recipeInputSchema,
  recipeSchema,
  shoppingListItemSchema,
  shoppingListItemUpdateSchema,
  userPreferencesSchema,
  userPreferencesUpdateSchema,
  userProfileSchema,
  userProfileUpdateSchema,
} from "./schemas";

// Row shapes copied from PostgREST responses: offset timestamps, plain dates
// and explicit nulls for empty columns.
const ID = "11111111-1111-4111-8111-111111111111";
const TIMESTAMP = "2026-12-30T19:00:00.123456+00:00";
const timestamps = { created_at: TIMESTAMP, updated_at: TIMESTAMP };

const ingredientRow = {
  id: ID,
  user_id: ID,
  name: "Egg",
  quantity: 0,
  unit: "",
  category: "Dairy",
  expiration_date: "2027-01-02",
  notes: null,
  low_stock_threshold: null,
  ...timestamps,
};

// A shared recipe with an explicit null in every nullable column.
const sparseRecipeRow = {
  id: ID,
  user_id: null,
  title: "Toast",
  description: null,
  image_url: null,
  prep_time: null,
  cook_time: null,
  servings: null,
  difficulty: null,
  cuisine_type: null,
  ...timestamps,
};

describe("database row schemas", () => {
  it("accepts an ingredient row and maps null columns to undefined", () => {
    const row = ingredientSchema.parse(ingredientRow);
    expect(row.expiration_date).toBe("2027-01-02");
    expect(row.notes).toBeUndefined();
    expect(row.low_stock_threshold).toBeUndefined();
  });

  it("keeps a null owner on shared recipes", () => {
    const row = recipeSchema.parse({
      id: ID,
      user_id: null,
      title: "Toast",
      description: "",
      image_url: "",
      prep_time: 1,
      cook_time: 1,
      servings: 1,
      difficulty: "Easy",
      cuisine_type: null,
      ...timestamps,
    });
    expect(row.user_id).toBeNull();
  });

  it("accepts leftovers and list items without a source recipe", () => {
    const common = { id: ID, name: "Soup", quantity: 1, unit: "cups" };
    expect(
      leftoverSchema.safeParse({
        ...common,
        user_id: ID,
        expiration_date: null,
        source_recipe_id: null,
        notes: "",
        ...timestamps,
      }).success
    ).toBe(true);
    expect(
      shoppingListItemSchema.safeParse({
        ...common,
        shopping_list_id: ID,
        category: "Other",
        is_purchased: false,
        notes: "",
        recipe_id: null,
        ...timestamps,
      }).success
    ).toBe(true);
  });

  it("still rejects invalid input on insert", () => {
    const { id, created_at, updated_at, ...input } = ingredientRow;
    const valid = {
      ...input,
      quantity: 1,
      unit: "g",
      notes: undefined,
      low_stock_threshold: undefined,
    };
    expect(ingredientInsertSchema.safeParse(valid).success).toBe(true);
    expect(
      ingredientInsertSchema.safeParse({ ...valid, unit: "" }).success
    ).toBe(false);
  });

  it("accepts timestamps written with Z", () => {
    expect(
      ingredientSchema.safeParse({
        ...ingredientRow,
        created_at: "2026-12-30T19:00:00Z",
      }).success
    ).toBe(true);
  });

  it("reads null in a defaulted column as the column default", () => {
    const ingredient = ingredientSchema.parse({
      ...ingredientRow,
      quantity: null,
      unit: null,
      category: null,
    });
    expect(ingredient).toMatchObject({
      quantity: 0,
      unit: "",
      category: "Other",
    });
    expect(recipeSchema.parse(sparseRecipeRow)).toMatchObject({
      description: "",
      image_url: "",
      prep_time: 0,
      servings: 1,
      difficulty: "Easy",
    });
  });

  it("accepts the empty profile a new account can start with", () => {
    const profile = userProfileSchema.parse({
      id: ID,
      user_id: ID,
      full_name: "",
      bio: null,
      avatar_color: null,
      onboarding_completed: null,
      ...timestamps,
    });
    expect(profile).toMatchObject({ full_name: "", bio: "" });
  });

  it("reads null preference lists as empty lists", () => {
    const preferences = userPreferencesSchema.parse({
      id: ID,
      user_id: ID,
      dietary_restrictions: null,
      allergies: null,
      preferred_cuisines: null,
      cooking_skill_level: null,
      measurement_units: null,
      family_size: null,
      kitchen_equipment: null,
      notification_enabled: true,
      expiration_threshold_days: 3,
      inventory_threshold: 1,
      ...timestamps,
    });
    expect(preferences.allergies).toEqual([]);
    expect(preferences.family_size).toBe(2);
  });
});

describe("input schemas", () => {
  it.each([
    ["ingredient", ingredientUpdateSchema],
    ["leftover", leftoverUpdateSchema],
    ["shopping list item", shoppingListItemUpdateSchema],
  ])("lets a saved %s keep quantity 0 and no unit", (_name, schema) => {
    expect(schema.safeParse({ quantity: 0, unit: "" }).success).toBe(true);
    expect(schema.safeParse({ quantity: -1 }).success).toBe(false);
  });

  it("does not add fields to a partial settings update", () => {
    expect(userProfileUpdateSchema.parse({ full_name: "A" })).toEqual({
      full_name: "A",
    });
    expect(userPreferencesUpdateSchema.parse({ family_size: 3 })).toEqual({
      family_size: 3,
    });
  });

  it("creates a recipe without an image but rejects a malformed URL", () => {
    const recipe = {
      title: "Toast",
      description: "Bread, toasted",
      image_url: "",
      prep_time: 1,
      cook_time: 1,
      servings: 1,
      difficulty: "Easy",
      cuisine_type: "",
      ingredients: [],
      instructions: [],
    };
    expect(recipeInputSchema.safeParse(recipe).success).toBe(true);
    expect(
      recipeInputSchema.safeParse({ ...recipe, image_url: "not a url" }).success
    ).toBe(false);
  });

  it("accepts recipe ingredients that a shopping list can take over", () => {
    const { ingredients } = recipeInputSchema.shape;
    const egg = {
      ingredient_name: " Egg ",
      quantity: 0.07,
      unit: "pieces",
      notes: "",
    };
    expect(ingredients.parse([egg])[0].ingredient_name).toBe("Egg");
    for (const wrong of [
      { ingredient_name: "  " },
      { quantity: 0 },
      { quantity: Number.NaN },
      { quantity: 0.333 },
      { quantity: 100_000 },
      { unit: " " },
      { notes: "x".repeat(501) },
    ]) {
      expect(ingredients.safeParse([{ ...egg, ...wrong }]).success).toBe(false);
    }
    expect(ingredients.safeParse(new Array(100).fill(egg)).success).toBe(true);
    expect(ingredients.safeParse(new Array(101).fill(egg)).success).toBe(false);
  });

  it("saves a chat message that suggests a shared recipe", () => {
    expect(
      chatMessageInsertSchema.safeParse({
        conversation_id: ID,
        sender: "ai",
        content: "Try this",
        recipes: [recipeSchema.parse(sparseRecipeRow)],
      }).success
    ).toBe(true);
  });
});
