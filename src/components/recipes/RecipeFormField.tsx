import type React from "react";
import { useId } from "react";
import { cn } from "../../lib/utils";

interface ControlProps {
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  className: string;
  id: string;
}

interface RecipeFormFieldProps {
  /** Renders the input, which must take these props. */
  children: (control: ControlProps) => React.ReactNode;
  className?: string;
  error?: string;
  /** For fields that show what they are in another way */
  hideLabel?: boolean;
  label: string;
}

/** A label, its input and, below it, what is wrong with the value. */
export function RecipeFormField({
  children,
  className,
  error,
  hideLabel = false,
  label,
}: RecipeFormFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className={cn("min-w-0", className)}>
      <label
        className={hideLabel ? "sr-only" : "mb-1 block font-medium text-sm"}
        htmlFor={id}
      >
        {label}
      </label>
      {children({
        id,
        className: cn(
          "w-full rounded-md border border-input bg-background px-3 py-2 text-base focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:text-sm",
          error && "border-red-600"
        ),
        ...(error && { "aria-describedby": errorId, "aria-invalid": true }),
      })}
      {error && (
        <p className="mt-1 text-red-700 text-sm" id={errorId}>
          {error}
        </p>
      )}
    </div>
  );
}
