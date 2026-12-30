import { describe, expect, it } from "vitest";
import {
  ingredientInsertSchema,
  ingredientSchema,
  leftoverSchema,
  recipeSchema,
  shoppingListItemSchema,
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
});
