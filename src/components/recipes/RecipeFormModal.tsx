import { zodResolver } from "@hookform/resolvers/zod";
import type React from "react";
import { FormProvider, useForm } from "react-hook-form";
import { type RecipeInput, recipeInputSchema } from "../../lib/validation";
import type { RecipeWithDetails } from "../../types";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogTitle } from "../ui/dialog";
import { RecipeFormField } from "./RecipeFormField";
import { RecipeIngredientFields } from "./RecipeIngredientFields";
import { RecipeStepFields } from "./RecipeStepFields";

const EMPTY_RECIPE: RecipeInput = {
  title: "",
  description: "",
  image_url: "",
  prep_time: 0,
  cook_time: 0,
  servings: 1,
  difficulty: "Easy",
  cuisine_type: "",
  ingredients: [],
  instructions: [],
};

function toRecipeInput({
  recipe,
  ingredients,
  instructions,
}: RecipeWithDetails): RecipeInput {
  return {
    title: recipe.title,
    description: recipe.description,
    image_url: recipe.image_url,
    prep_time: recipe.prep_time,
    cook_time: recipe.cook_time,
    servings: recipe.servings,
    difficulty: recipe.difficulty,
    cuisine_type: recipe.cuisine_type ?? "",
    ingredients: ingredients.map((ingredient) => ({
      ingredient_name: ingredient.ingredient_name,
      quantity: ingredient.quantity,
      unit: ingredient.unit,
      notes: ingredient.notes ?? "",
    })),
    instructions: instructions.map(({ instruction }) => ({ instruction })),
  };
}

interface RecipeFormModalProps {
  /** The saved recipe to edit. Without it, the form adds a recipe. */
  editing?: RecipeWithDetails;
  onClose: () => void;
  /** Must handle its own errors. The form stays as typed until it is closed. */
  onSave: (input: RecipeInput) => Promise<void>;
}

export function RecipeFormModal({
  editing,
  onClose,
  onSave,
}: RecipeFormModalProps) {
  const form = useForm<RecipeInput>({
    resolver: zodResolver(recipeInputSchema),
    defaultValues: editing ? toRecipeInput(editing) : EMPTY_RECIPE,
  });
  const {
    handleSubmit,
    register,
    formState: { errors, isDirty, isSubmitting },
  } = form;
  const submitLabel = editing ? "Update" : "Add";

  const handleSave = (event: React.FormEvent) => {
    if (isSubmitting) {
      event.preventDefault();
      return;
    }
    handleSubmit(onSave)(event);
  };

  return (
    <Dialog
      aria-describedby={undefined}
      busy={isSubmitting}
      className="max-w-3xl"
      discardQuestion={isDirty && "Discard your changes to this recipe?"}
      onClose={onClose}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        form.setFocus("title");
      }}
    >
      <FormProvider {...form}>
        <form
          className="flex min-h-0 flex-1 flex-col"
          noValidate
          onSubmit={handleSave}
        >
          <DialogTitle className="border-b py-3.5 pr-14 pl-4 font-bold">
            {editing ? "Edit Recipe" : "Add Recipe"}
          </DialogTitle>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
            <RecipeFormField error={errors.title?.message} label="Title">
              {(props) => <input {...props} {...register("title")} />}
            </RecipeFormField>
            <RecipeFormField
              error={errors.description?.message}
              label="Description"
            >
              {(props) => (
                <textarea rows={2} {...props} {...register("description")} />
              )}
            </RecipeFormField>
            <div className="grid grid-cols-3 items-start gap-3">
              <RecipeFormField
                error={errors.prep_time?.message}
                label="Prep (min)"
              >
                {(props) => (
                  <input
                    min={0}
                    type="number"
                    {...props}
                    {...register("prep_time", { valueAsNumber: true })}
                  />
                )}
              </RecipeFormField>
              <RecipeFormField
                error={errors.cook_time?.message}
                label="Cook (min)"
              >
                {(props) => (
                  <input
                    min={0}
                    type="number"
                    {...props}
                    {...register("cook_time", { valueAsNumber: true })}
                  />
                )}
              </RecipeFormField>
              <RecipeFormField
                error={errors.servings?.message}
                label="Servings"
              >
                {(props) => (
                  <input
                    min={1}
                    type="number"
                    {...props}
                    {...register("servings", { valueAsNumber: true })}
                  />
                )}
              </RecipeFormField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <RecipeFormField
                error={errors.difficulty?.message}
                label="Difficulty"
              >
                {(props) => (
                  <select {...props} {...register("difficulty")}>
                    <option value="Easy">Easy</option>
                    <option value="Medium">Medium</option>
                    <option value="Hard">Hard</option>
                  </select>
                )}
              </RecipeFormField>
              <RecipeFormField
                error={errors.cuisine_type?.message}
                label="Cuisine (optional)"
              >
                {(props) => <input {...props} {...register("cuisine_type")} />}
              </RecipeFormField>
            </div>
            <RecipeFormField
              error={errors.image_url?.message}
              label="Image URL (optional)"
            >
              {(props) => (
                <input
                  inputMode="url"
                  placeholder="https://"
                  {...props}
                  {...register("image_url")}
                />
              )}
            </RecipeFormField>
            <RecipeIngredientFields />
            <RecipeStepFields />
          </div>
          <div className="flex justify-end gap-2 border-t px-4 py-3">
            <DialogClose asChild>
              <Button disabled={isSubmitting} type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button disabled={isSubmitting} type="submit">
              {isSubmitting ? "Saving..." : submitLabel}
            </Button>
          </div>
        </form>
      </FormProvider>
    </Dialog>
  );
}
