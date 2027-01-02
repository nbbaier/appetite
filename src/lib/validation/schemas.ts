import { z } from "zod";

/**
 * Base schemas for common patterns
 */
const uuidSchema = z.string().uuid("Invalid UUID format");
const emailSchema = z.string().email("Invalid email address");
const urlSchema = z.string().url("Invalid URL format").optional();
// PostgREST serializes timestamptz with a numeric offset ("+00:00"), not "Z".
const dateStringSchema = z
  .string()
  .datetime({ offset: true, message: "Invalid datetime format" });
const calendarDateSchema = z.string().date("Invalid date format");
const positiveNumberSchema = z.number().positive("Must be a positive number");
const nonNegativeNumberSchema = z.number().nonnegative("Must be non-negative");

/**
 * Nullable database columns arrive as null, while the app types model them as
 * optional. Row schemas accept null and hand the app undefined.
 */
const nullableColumn = <T extends z.ZodType>(schema: T) =>
  schema.nullish().transform((value) => value ?? undefined);

/**
 * Columns with a default still allow an explicit null. Row schemas read that
 * null as the column's default.
 */
const defaultedColumn = <T extends z.ZodType>(
  schema: T,
  columnDefault: z.output<T>
) => schema.nullish().transform((value) => value ?? columnDefault);

/**
 * Saved items can have quantity 0 or no unit, so edits have to accept both.
 */
const savedAmountFields = {
  quantity: nonNegativeNumberSchema,
  unit: z.string().max(50, "Unit name too long").trim(),
};

/**
 * Ingredient Schema
 */
const ingredientFields = z.object({
  id: uuidSchema,
  user_id: uuidSchema,
  name: z
    .string()
    .min(1, "Ingredient name is required")
    .max(255, "Ingredient name too long")
    .trim(),
  quantity: positiveNumberSchema,
  unit: z
    .string()
    .min(1, "Unit is required")
    .max(50, "Unit name too long")
    .trim(),
  category: z
    .string()
    .min(1, "Category is required")
    .max(100, "Category name too long")
    .trim(),
  expiration_date: calendarDateSchema.optional(),
  notes: z.string().max(1000, "Notes too long").optional(),
  low_stock_threshold: nonNegativeNumberSchema.optional(),
  created_at: dateStringSchema,
  updated_at: dateStringSchema,
});

// Database rows are looser than user input: columns can be null, empty or zero.
export const ingredientSchema = ingredientFields.extend({
  name: z.string(),
  quantity: defaultedColumn(z.number(), 0),
  unit: defaultedColumn(z.string(), ""),
  category: defaultedColumn(z.string(), "Other"),
  expiration_date: nullableColumn(calendarDateSchema),
  notes: nullableColumn(z.string()),
  low_stock_threshold: nullableColumn(z.number()),
});

export const ingredientInsertSchema = ingredientFields
  .omit({
    created_at: true,
    updated_at: true,
  })
  .partial({ id: true });

export const ingredientUpdateSchema = ingredientInsertSchema
  .extend(savedAmountFields)
  .partial()
  .omit({
    id: true,
    user_id: true,
  });

/**
 * Recipe Schema
 */
const recipeDifficultySchema = z.enum(["Easy", "Medium", "Hard"]);

// Database rows are looser than user input: columns can be null, empty or zero.
export const recipeSchema = z.object({
  id: uuidSchema,
  // Shared recipes have no owner.
  user_id: uuidSchema.nullable(),
  title: z.string(),
  description: defaultedColumn(z.string(), ""),
  image_url: defaultedColumn(z.string(), ""),
  prep_time: defaultedColumn(z.number(), 0),
  cook_time: defaultedColumn(z.number(), 0),
  servings: defaultedColumn(z.number(), 1),
  difficulty: defaultedColumn(recipeDifficultySchema, "Easy"),
  cuisine_type: nullableColumn(z.string()),
  created_at: dateStringSchema,
  updated_at: dateStringSchema,
});

/**
 * Recipe Ingredient Schema
 */
export const recipeIngredientSchema = z.object({
  id: uuidSchema,
  recipe_id: uuidSchema,
  ingredient_name: z.string(),
  quantity: defaultedColumn(z.number(), 0),
  unit: defaultedColumn(z.string(), ""),
  notes: nullableColumn(z.string()),
});

/**
 * Recipe Instruction Schema
 */
export const recipeInstructionSchema = z.object({
  id: uuidSchema,
  recipe_id: uuidSchema,
  step_number: z.number(),
  instruction: z.string(),
});

/**
 * What the recipe form saves. The database checks the same limits: see
 * save_recipe in supabase/migrations.
 */
export const MAX_RECIPE_INGREDIENTS = 100;
export const MAX_RECIPE_STEPS = 100;
const MAX_RECIPE_MINUTES = 525_600; // One year
const MAX_RECIPE_SERVINGS = 1000;
const MAX_INGREDIENT_QUANTITY = 99_999.99;

const recipeMinutesSchema = z
  .number("Enter a number")
  .int("Use whole minutes")
  .min(0, "Must be 0 or more")
  .max(MAX_RECIPE_MINUTES, "At most a year (525600)");

// A quantity and a unit are required because shopping list items need both.
const recipeIngredientInputSchema = z.object({
  ingredient_name: z
    .string()
    .trim()
    .min(1, "Enter an ingredient name")
    .max(255, "Use at most 255 characters"),
  quantity: z
    .number("Enter a quantity")
    .positive("Must be more than 0")
    .max(MAX_INGREDIENT_QUANTITY, "At most 99999.99")
    .multipleOf(0.01, "Use at most 2 decimals"),
  unit: z
    .string()
    .trim()
    .min(1, "Enter a unit")
    .max(50, "Use at most 50 characters"),
  notes: z.string().trim().max(500, "Use at most 500 characters"),
});

const recipeStepInputSchema = z.object({
  instruction: z
    .string()
    .trim()
    .min(1, "Describe this step or remove it")
    .max(2000, "Use at most 2000 characters"),
});

export const recipeInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Enter a title")
    .max(255, "Use at most 255 characters"),
  description: z
    .string()
    .trim()
    .min(1, "Enter a description")
    .max(5000, "Use at most 5000 characters"),
  // "" for a recipe without an image; the column stores "" too.
  image_url: z
    .string()
    .trim()
    .max(2048, "Use at most 2048 characters")
    .pipe(
      z.union([
        z.literal(""),
        z.url("Enter a full address, such as https://example.com/soup.jpg"),
      ])
    ),
  prep_time: recipeMinutesSchema,
  cook_time: recipeMinutesSchema,
  servings: z
    .number("Enter a number")
    .int("Use a whole number")
    .min(1, "Must be 1 or more")
    .max(MAX_RECIPE_SERVINGS, "At most 1000"),
  difficulty: recipeDifficultySchema,
  cuisine_type: z.string().trim().max(100, "Use at most 100 characters"),
  ingredients: z
    .array(recipeIngredientInputSchema)
    .max(MAX_RECIPE_INGREDIENTS, "Use at most 100 ingredients"),
  instructions: z
    .array(recipeStepInputSchema)
    .max(MAX_RECIPE_STEPS, "Use at most 100 steps"),
});

export type RecipeInput = z.infer<typeof recipeInputSchema>;

/**
 * Shopping List Schema
 */
const shoppingListFields = z.object({
  id: uuidSchema,
  user_id: uuidSchema,
  name: z
    .string()
    .min(1, "Shopping list name is required")
    .max(255, "Shopping list name too long")
    .trim(),
  description: z.string().max(1000, "Description too long").optional(),
  created_at: dateStringSchema,
  updated_at: dateStringSchema,
});

// Database rows are looser than user input: columns can be null, empty or zero.
export const shoppingListSchema = shoppingListFields.extend({
  name: z.string(),
  description: nullableColumn(z.string()),
});

export const shoppingListInsertSchema = shoppingListFields
  .omit({
    created_at: true,
    updated_at: true,
  })
  .partial({ id: true });

export const shoppingListUpdateSchema = shoppingListInsertSchema
  .partial()
  .omit({
    id: true,
    user_id: true,
  });

/**
 * Shopping List Item Schema
 */
const shoppingListItemFields = z.object({
  id: uuidSchema,
  shopping_list_id: uuidSchema,
  name: z
    .string()
    .min(1, "Item name is required")
    .max(255, "Item name too long")
    .trim(),
  quantity: positiveNumberSchema,
  unit: z
    .string()
    .min(1, "Unit is required")
    .max(50, "Unit name too long")
    .trim(),
  category: z
    .string()
    .min(1, "Category is required")
    .max(100, "Category name too long")
    .trim(),
  is_purchased: z.boolean(),
  notes: z.string().max(500, "Notes too long").optional(),
  recipe_id: uuidSchema.optional(),
  created_at: dateStringSchema,
  updated_at: dateStringSchema,
});

// Database rows are looser than user input: columns can be null, empty or zero.
export const shoppingListItemSchema = shoppingListItemFields.extend({
  name: z.string(),
  quantity: defaultedColumn(z.number(), 1),
  unit: defaultedColumn(z.string(), ""),
  category: defaultedColumn(z.string(), "Other"),
  is_purchased: defaultedColumn(z.boolean(), false),
  notes: nullableColumn(z.string()),
  recipe_id: nullableColumn(uuidSchema),
});

export const shoppingListItemInsertSchema = shoppingListItemFields
  .omit({
    created_at: true,
    updated_at: true,
  })
  .partial({ id: true });

export const shoppingListItemUpdateSchema = shoppingListItemInsertSchema
  .extend(savedAmountFields)
  .partial()
  .omit({
    id: true,
    shopping_list_id: true,
  });

/**
 * User Profile Schema
 */
const userProfileFields = z.object({
  id: uuidSchema,
  user_id: uuidSchema,
  full_name: z
    .string()
    .min(1, "Full name is required")
    .max(255, "Full name too long")
    .trim(),
  bio: z.string().max(1000, "Bio too long").trim(),
  avatar_color: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, "Invalid color format (use #RRGGBB)"),
  onboarding_completed: z.boolean(),
  avatar_url: urlSchema,
  created_at: dateStringSchema,
  updated_at: dateStringSchema,
});

// Database rows are looser than user input: columns can be null, empty or zero.
export const userProfileSchema = userProfileFields.extend({
  full_name: defaultedColumn(z.string(), ""),
  bio: defaultedColumn(z.string(), ""),
  avatar_color: defaultedColumn(z.string(), "#10B981"),
  onboarding_completed: defaultedColumn(z.boolean(), false),
});

const userProfileInsertSchema = userProfileFields.omit({
  id: true,
  created_at: true,
  updated_at: true,
});

export const userProfileUpdateSchema = userProfileInsertSchema.partial().omit({
  user_id: true,
});

/**
 * User Preferences Schema
 */
const userPreferencesFields = z.object({
  id: uuidSchema,
  user_id: uuidSchema,
  dietary_restrictions: z.array(z.string().max(100)),
  allergies: z.array(z.string().max(100)),
  preferred_cuisines: z.array(z.string().max(100)),
  cooking_skill_level: z.enum([
    "Beginner",
    "Intermediate",
    "Advanced",
    "Expert",
  ]),
  measurement_units: z.enum(["Metric", "Imperial"]),
  family_size: positiveNumberSchema.int("Family size must be a whole number"),
  kitchen_equipment: z.array(z.string().max(100)),
  created_at: dateStringSchema,
  updated_at: dateStringSchema,
  notification_enabled: z.boolean(),
  expiration_threshold_days: positiveNumberSchema
    .int("Expiration threshold must be a whole number")
    .max(365, "Expiration threshold too high"),
  inventory_threshold: nonNegativeNumberSchema,
});

// Database rows are looser than user input: columns can be null, empty or zero.
export const userPreferencesSchema = userPreferencesFields.extend({
  dietary_restrictions: defaultedColumn(z.array(z.string()), []),
  allergies: defaultedColumn(z.array(z.string()), []),
  preferred_cuisines: defaultedColumn(z.array(z.string()), []),
  cooking_skill_level: defaultedColumn(
    userPreferencesFields.shape.cooking_skill_level,
    "Beginner"
  ),
  measurement_units: defaultedColumn(
    userPreferencesFields.shape.measurement_units,
    "Metric"
  ),
  family_size: defaultedColumn(z.number(), 2),
  kitchen_equipment: defaultedColumn(z.array(z.string()), []),
  expiration_threshold_days: z.number(),
  inventory_threshold: z.number(),
});

const userPreferencesInsertSchema = userPreferencesFields.omit({
  id: true,
  created_at: true,
  updated_at: true,
});

export const userPreferencesUpdateSchema = userPreferencesInsertSchema
  .partial()
  .omit({
    user_id: true,
  });

/**
 * Leftover Schema
 */
const leftoverFields = z.object({
  id: uuidSchema,
  user_id: uuidSchema,
  name: z
    .string()
    .min(1, "Leftover name is required")
    .max(255, "Leftover name too long")
    .trim(),
  quantity: positiveNumberSchema,
  unit: z
    .string()
    .min(1, "Unit is required")
    .max(50, "Unit name too long")
    .trim(),
  expiration_date: calendarDateSchema.optional(),
  source_recipe_id: uuidSchema.optional(),
  notes: z.string().max(1000, "Notes too long").optional(),
  created_at: dateStringSchema,
  updated_at: dateStringSchema,
});

// Database rows are looser than user input: columns can be null, empty or zero.
export const leftoverSchema = leftoverFields.extend({
  name: z.string(),
  quantity: defaultedColumn(z.number(), 0),
  unit: defaultedColumn(z.string(), ""),
  expiration_date: nullableColumn(calendarDateSchema),
  source_recipe_id: nullableColumn(uuidSchema),
  notes: nullableColumn(z.string()),
});

export const leftoverInsertSchema = leftoverFields
  .omit({
    created_at: true,
    updated_at: true,
  })
  .partial({ id: true });

export const leftoverUpdateSchema = leftoverInsertSchema
  .extend(savedAmountFields)
  .partial()
  .omit({
    id: true,
    user_id: true,
  });

/**
 * Conversation Schema
 */
export const conversationSchema = z.object({
  id: uuidSchema,
  user_id: uuidSchema,
  created_at: dateStringSchema,
  updated_at: dateStringSchema,
  title: z.string().max(255, "Title too long").trim().nullable(),
});

export const conversationInsertSchema = conversationSchema.omit({
  id: true,
  created_at: true,
  updated_at: true,
});

export const conversationUpdateSchema = z.object({
  title: z.string().max(255, "Title too long").nullable(),
});

/**
 * Chat Message Schema
 */
export const chatMessageSchema = z.object({
  id: uuidSchema,
  conversation_id: uuidSchema,
  sender: z.enum(["user", "ai"]),
  content: z
    .string()
    .min(1, "Message content is required")
    .max(10_000, "Message content too long")
    .trim(),
  timestamp: dateStringSchema,
  suggestions: z.array(z.string().max(500)).nullable().optional(),
  // Copies of stored recipes, including shared ones without an owner, so these
  // follow the row rules on insert as well.
  recipes: z.array(recipeSchema).nullable().optional(),
});

export const chatMessageInsertSchema = chatMessageSchema.omit({
  id: true,
  timestamp: true,
});

/**
 * Authentication Schemas
 */

export const signUpSchema = z
  .object({
    email: emailSchema,
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password too long")
      // Require at least one lowercase, one uppercase, one digit, and one special character
      .regex(
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+=[\]{}|;':",.<>/?-])/,
        "Password must contain uppercase, lowercase, number, and special character"
      ),
    confirmPassword: z.string(),
    fullName: z
      .string()
      .min(2, "Full name must be at least 2 characters")
      .max(255, "Full name too long")
      .trim(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });

export type SignUpFormData = z.infer<typeof signUpSchema>;
