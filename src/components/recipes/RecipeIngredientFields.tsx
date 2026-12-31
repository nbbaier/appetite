import { Plus, Trash2 } from "lucide-react";
import type React from "react";
import { useId, useRef } from "react";
import { useFieldArray, useFormContext } from "react-hook-form";
import { MAX_RECIPE_INGREDIENTS, type RecipeInput } from "../../lib/validation";
import { Button } from "../ui/button";
import { RecipeFormField } from "./RecipeFormField";

const UNIT_SUGGESTIONS = [
  "g",
  "kg",
  "ml",
  "l",
  "cups",
  "tbsp",
  "tsp",
  "pieces",
  "cloves",
  "slices",
  "pinch",
  "cans",
  "bottles",
];

const NEW_INGREDIENT = {
  ingredient_name: "",
  quantity: 1,
  unit: "pieces",
  notes: "",
};

/** The ingredient rows of the recipe form. Needs a FormProvider above it. */
export function RecipeIngredientFields() {
  const {
    control,
    register,
    setFocus,
    formState: { errors },
  } = useFormContext<RecipeInput>();
  const { fields, append, remove } = useFieldArray({
    control,
    name: "ingredients",
  });
  const unitListId = useId();
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const isFull = fields.length >= MAX_RECIPE_INGREDIENTS;

  const addIngredient = () => {
    if (!isFull) {
      append(NEW_INGREDIENT, {
        focusName: `ingredients.${fields.length}.ingredient_name`,
      });
    }
  };

  const removeIngredient = (index: number) => {
    remove(index);
    // The pressed button is gone, so give the keyboard a place to continue.
    if (index < fields.length - 1) {
      requestAnimationFrame(() =>
        setFocus(`ingredients.${index}.ingredient_name`)
      );
    } else {
      addButtonRef.current?.focus();
    }
  };

  // Enter would otherwise save the recipe halfway through the list.
  const addOnEnter = (event: React.KeyboardEvent) => {
    const isTyping = event.target instanceof HTMLInputElement;
    if (event.key === "Enter" && isTyping && !event.nativeEvent.isComposing) {
      event.preventDefault();
      addIngredient();
    }
  };

  return (
    <fieldset>
      <legend className="mb-2 font-semibold">Ingredients</legend>
      <datalist id={unitListId}>
        {UNIT_SUGGESTIONS.map((unit) => (
          <option key={unit} value={unit} />
        ))}
      </datalist>
      {fields.length === 0 && (
        <p className="mb-3 text-gray-600 text-sm">
          Add ingredients to see how well this recipe matches your pantry.
        </p>
      )}
      {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: only changes what Enter does in the inputs inside */}
      <ol className="space-y-3" onKeyDown={addOnEnter}>
        {fields.map((field, index) => {
          const rowErrors = errors.ingredients?.[index];
          const position = index + 1;
          return (
            <li key={field.id}>
              <fieldset
                aria-label={`Ingredient ${position}`}
                className="grid grid-cols-[1fr_1fr_auto] items-start gap-2 rounded-lg border p-3 sm:grid-cols-[2fr_5.5rem_7rem_2fr_auto]"
              >
                <RecipeFormField
                  className="col-span-2 sm:col-span-1"
                  error={rowErrors?.ingredient_name?.message}
                  label="Ingredient"
                >
                  {(props) => (
                    <input
                      autoComplete="off"
                      {...props}
                      {...register(`ingredients.${index}.ingredient_name`)}
                    />
                  )}
                </RecipeFormField>
                <Button
                  aria-label={`Remove ingredient ${position}`}
                  className="mt-6 text-gray-600 sm:order-last"
                  onClick={() => removeIngredient(index)}
                  size="icon"
                  type="button"
                  variant="ghost"
                >
                  <Trash2 />
                </Button>
                <RecipeFormField
                  error={rowErrors?.quantity?.message}
                  label="Quantity"
                >
                  {(props) => (
                    <input
                      inputMode="decimal"
                      min={0}
                      step="any"
                      type="number"
                      {...props}
                      {...register(`ingredients.${index}.quantity`, {
                        valueAsNumber: true,
                      })}
                    />
                  )}
                </RecipeFormField>
                <RecipeFormField
                  className="col-span-2 sm:col-span-1"
                  error={rowErrors?.unit?.message}
                  label="Unit"
                >
                  {(props) => (
                    <input
                      autoComplete="off"
                      list={unitListId}
                      {...props}
                      {...register(`ingredients.${index}.unit`)}
                    />
                  )}
                </RecipeFormField>
                <RecipeFormField
                  className="col-span-3 sm:col-span-1"
                  error={rowErrors?.notes?.message}
                  label="Notes (optional)"
                >
                  {(props) => (
                    <input
                      {...props}
                      {...register(`ingredients.${index}.notes`)}
                    />
                  )}
                </RecipeFormField>
              </fieldset>
            </li>
          );
        })}
      </ol>
      <Button
        className="mt-3 w-full sm:w-auto"
        disabled={isFull}
        onClick={addIngredient}
        ref={addButtonRef}
        type="button"
        variant="outline"
      >
        <Plus /> Add ingredient
      </Button>
      {isFull && (
        <p className="mt-2 text-gray-600 text-sm">
          A recipe can have at most {MAX_RECIPE_INGREDIENTS} ingredients.
        </p>
      )}
    </fieldset>
  );
}
