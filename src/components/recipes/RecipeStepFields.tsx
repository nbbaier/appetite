import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useFieldArray, useFormContext } from "react-hook-form";
import { MAX_RECIPE_STEPS, type RecipeInput } from "../../lib/validation";
import { Button } from "../ui/button";
import { RecipeFormField } from "./RecipeFormField";

type Direction = "up" | "down";

/** The ordered steps of the recipe form. Needs a FormProvider above it. */
export function RecipeStepFields() {
  const {
    control,
    register,
    setFocus,
    formState: { errors },
  } = useFormContext<RecipeInput>();
  const { fields, append, move, remove } = useFieldArray({
    control,
    name: "instructions",
  });
  const listRef = useRef<HTMLOListElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const [lastMove, setLastMove] = useState<{
    direction: Direction;
    to: number;
  } | null>(null);
  const isFull = fields.length >= MAX_RECIPE_STEPS;

  // Follows the moved step, so that it can be moved again with the same key.
  useEffect(() => {
    if (!lastMove) {
      return;
    }
    const buttons = listRef.current?.children[
      lastMove.to
    ]?.querySelectorAll<HTMLButtonElement>("button[data-move]:enabled");
    const sameDirection = [...(buttons ?? [])].find(
      (button) => button.dataset.move === lastMove.direction
    );
    // At either end only the other direction is left.
    (sameDirection ?? buttons?.[0])?.focus();
  }, [lastMove]);

  const moveStep = (index: number, direction: Direction) => {
    const to = direction === "up" ? index - 1 : index + 1;
    move(index, to);
    setLastMove({ direction, to });
  };

  const addStep = () => {
    setLastMove(null);
    append(
      { instruction: "" },
      { focusName: `instructions.${fields.length}.instruction` }
    );
  };

  const removeStep = (index: number) => {
    setLastMove(null);
    remove(index);
    // The pressed button is gone, so give the keyboard a place to continue.
    if (index < fields.length - 1) {
      requestAnimationFrame(() =>
        setFocus(`instructions.${index}.instruction`)
      );
    } else {
      addButtonRef.current?.focus();
    }
  };

  return (
    <fieldset>
      <legend className="mb-2 font-semibold">Steps</legend>
      <ol className="space-y-3" ref={listRef}>
        {fields.map((field, index) => {
          const position = index + 1;
          return (
            <li className="rounded-lg border p-3" key={field.id}>
              <RecipeFormField
                error={errors.instructions?.[index]?.instruction?.message}
                label={`Step ${position}`}
              >
                {(props) => (
                  <textarea
                    rows={2}
                    {...props}
                    {...register(`instructions.${index}.instruction`)}
                  />
                )}
              </RecipeFormField>
              <div className="mt-1 flex justify-end gap-1 text-gray-600">
                <Button
                  aria-label={`Move step ${position} up`}
                  data-move="up"
                  disabled={index === 0}
                  onClick={() => moveStep(index, "up")}
                  size="icon"
                  type="button"
                  variant="ghost"
                >
                  <ArrowUp />
                </Button>
                <Button
                  aria-label={`Move step ${position} down`}
                  data-move="down"
                  disabled={index === fields.length - 1}
                  onClick={() => moveStep(index, "down")}
                  size="icon"
                  type="button"
                  variant="ghost"
                >
                  <ArrowDown />
                </Button>
                <Button
                  aria-label={`Remove step ${position}`}
                  onClick={() => removeStep(index)}
                  size="icon"
                  type="button"
                  variant="ghost"
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
      <p aria-live="polite" className="sr-only">
        {lastMove &&
          `Step moved to position ${lastMove.to + 1} of ${fields.length}`}
      </p>
      <Button
        className="mt-3 w-full sm:w-auto"
        disabled={isFull}
        onClick={addStep}
        ref={addButtonRef}
        type="button"
        variant="outline"
      >
        <Plus /> Add step
      </Button>
      {isFull && (
        <p className="mt-2 text-gray-600 text-sm">
          A recipe can have at most {MAX_RECIPE_STEPS} steps.
        </p>
      )}
    </fieldset>
  );
}
