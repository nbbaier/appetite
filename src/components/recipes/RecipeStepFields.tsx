import {
  ChevronDown,
  ChevronUp,
  GripVertical,
  Plus,
  Trash2,
} from "lucide-react";
import type React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFieldArray, useFormContext } from "react-hook-form";
import { useDragToReorder } from "../../hooks/useDragToReorder";
import { cn } from "../../lib/utils";
import { MAX_RECIPE_STEPS, type RecipeInput } from "../../lib/validation";
import { Button } from "../ui/button";
import { RecipeFormField } from "./RecipeFormField";

type Direction = "up" | "down";

// The rest of the browsers grow the text boxes with their text through CSS.
const NEEDS_FIT_TO_TEXT = !globalThis.CSS?.supports?.(
  "field-sizing",
  "content"
);

function fitToText(element: HTMLTextAreaElement) {
  if (NEEDS_FIT_TO_TEXT) {
    const borders = element.offsetHeight - element.clientHeight;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight + borders}px`;
  }
}

/** Holding a step moves it, so on a phone a tap has to start the editing. */
function editTappedStep(event: React.MouseEvent<HTMLLIElement>) {
  const isOnControl =
    event.target instanceof Element && event.target.closest("button, textarea");
  const text = event.currentTarget.querySelector("textarea");
  if (!isOnControl && text) {
    text.focus();
    text.setSelectionRange(text.value.length, text.value.length);
  }
}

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
    /** Null after a drag, which leaves the focus where it was. */
    direction: Direction | null;
    to: number;
  } | null>(null);
  const isFull = fields.length >= MAX_RECIPE_STEPS;

  // biome-ignore lint/correctness/useExhaustiveDependencies: for the steps that are new
  useLayoutEffect(() => {
    for (const text of listRef.current?.querySelectorAll("textarea") ?? []) {
      fitToText(text);
    }
  }, [fields]);

  // Follows the moved step, so that it can be moved again with the same key.
  useEffect(() => {
    if (!lastMove?.direction) {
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

  const { draggedIndex, getHandleProps, getItemProps } = useDragToReorder(
    listRef,
    fields,
    (from, to) => {
      move(from, to);
      setLastMove({ direction: null, to });
    }
  );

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
    // Relative, so that the hidden status text below scrolls with the form.
    <fieldset className="relative">
      <legend className="mb-2 font-semibold">Steps</legend>
      {fields.length > 1 && (
        <p className="mb-2 hidden text-gray-600 text-sm pointer-coarse:block">
          Hold a step to move it.
        </p>
      )}
      <ol className="space-y-1" ref={listRef}>
        {fields.map((field, index) => {
          const position = index + 1;
          const canMove = fields.length > 1;
          return (
            // biome-ignore lint/a11y/noNoninteractiveElementInteractions lint/a11y/useKeyWithClickEvents: the keyboard reaches the text and the buttons inside directly
            <li
              className={cn(
                "flex select-none items-start gap-2 rounded-md bg-card py-0.5 [-webkit-touch-callout:none]",
                draggedIndex === index &&
                  "relative z-10 shadow-lg ring-1 ring-border",
                draggedIndex !== null &&
                  draggedIndex !== index &&
                  "transition-transform motion-reduce:transition-none"
              )}
              key={field.id}
              onClick={editTappedStep}
              {...getItemProps(index)}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-10 shrink-0 items-center gap-1 pl-1",
                  canMove && "cursor-grab",
                  draggedIndex === index && "cursor-grabbing"
                )}
                data-drag-handle={canMove || undefined}
                title={canMove ? "Drag to move" : undefined}
                {...(canMove && getHandleProps(index))}
              >
                {canMove && (
                  <GripVertical className="size-4 text-gray-500 pointer-coarse:hidden" />
                )}
                <span className="flex size-7 items-center justify-center rounded-full bg-primary font-medium text-sm text-white tabular-nums">
                  {position}
                </span>
              </span>
              <RecipeFormField
                className="flex-1"
                error={errors.instructions?.[index]?.instruction?.message}
                hideLabel
                label={`Step ${position}`}
              >
                {({ className, ...props }) => (
                  <textarea
                    placeholder="Describe this step"
                    rows={1}
                    {...props}
                    className={cn(
                      className,
                      "block select-text resize-none border-transparent bg-transparent px-2 leading-relaxed field-sizing-content placeholder-shown:border-input hover:border-input focus:border-input pointer-coarse:not-focus:pointer-events-none"
                    )}
                    onInput={(event) => fitToText(event.currentTarget)}
                    {...register(`instructions.${index}.instruction`)}
                  />
                )}
              </RecipeFormField>
              <div className="flex shrink-0 items-start text-gray-600">
                {canMove && (
                  <div className="flex flex-col">
                    <Button
                      aria-label={`Move step ${position} up`}
                      className="h-5 w-8 rounded-b-none pointer-coarse:h-6"
                      data-move="up"
                      disabled={index === 0}
                      onClick={() => moveStep(index, "up")}
                      size="icon"
                      type="button"
                      variant="ghost"
                    >
                      <ChevronUp />
                    </Button>
                    <Button
                      aria-label={`Move step ${position} down`}
                      className="h-5 w-8 rounded-t-none pointer-coarse:h-6"
                      data-move="down"
                      disabled={index === fields.length - 1}
                      onClick={() => moveStep(index, "down")}
                      size="icon"
                      type="button"
                      variant="ghost"
                    >
                      <ChevronDown />
                    </Button>
                  </div>
                )}
                <Button
                  aria-label={`Remove step ${position}`}
                  className="w-9"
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
