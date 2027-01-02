import { Edit3, Trash2 } from "lucide-react";
import { cn } from "../../lib/utils";
import type { ShoppingListItem } from "../../types";
import { Badge } from "../ui/badge";
import { Card, CardContent } from "../ui/card";

// Makes iPhones vibrate a little when it is tapped. Others ignore it.
const IOS_SWITCH = { switch: "" };

interface ShoppingListRowProps {
  className?: string;
  /** Among the bought items, where a row cannot be edited. */
  inPurchased?: boolean;
  item: ShoppingListItem;
  /** The user just ticked or unticked this row. */
  justToggled?: boolean;
  onDelete: (itemId: string) => void;
  onEdit: (item: ShoppingListItem) => void;
  onToggle: (item: ShoppingListItem) => void;
}

export function ShoppingListRow({
  className,
  inPurchased = false,
  item,
  justToggled = false,
  onDelete,
  onEdit,
  onToggle,
}: ShoppingListRowProps) {
  const isChecked = item.is_purchased;
  return (
    <Card className={cn("transition-shadow hover:shadow-md", className)}>
      <CardContent className="flex flex-col gap-1 p-3 sm:flex-row sm:items-center sm:gap-2 sm:p-4">
        {/* The name is part of it, so that there is enough to tap. */}
        <label className="group relative -m-2 flex min-h-11 min-w-0 flex-1 cursor-pointer touch-manipulation select-none items-center gap-3 rounded-lg p-2 [-webkit-tap-highlight-color:transparent] has-focus-visible:ring-2 has-focus-visible:ring-ring">
          <input
            {...IOS_SWITCH}
            aria-label={item.name}
            checked={isChecked}
            className="sr-only"
            onChange={() => onToggle(item)}
            type="checkbox"
          />
          <span
            className={cn(
              "relative flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-[background-color,border-color,scale] duration-150 group-active:scale-85 motion-reduce:transition-none",
              isChecked
                ? "border-green-500 bg-green-500"
                : "border-secondary-300 group-hover:border-primary",
              justToggled &&
                isChecked &&
                "motion-safe:animate-check-pop motion-safe:after:absolute motion-safe:after:-inset-0.5 motion-safe:after:animate-check-ring motion-safe:after:rounded-full motion-safe:after:border-2 motion-safe:after:border-green-500"
            )}
          >
            <svg
              aria-hidden="true"
              className="size-4 text-white"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={3}
              viewBox="0 0 24 24"
            >
              <path
                className={cn(
                  "transition-[stroke-dashoffset] ease-out [stroke-dasharray:1] motion-reduce:transition-none",
                  isChecked
                    ? "delay-75 duration-200 [stroke-dashoffset:0]"
                    : "opacity-0 duration-0 [stroke-dashoffset:1]"
                )}
                d="M5 12.5l4.5 4.5L19 7.5"
                pathLength={1}
              />
            </svg>
          </span>
          <span
            className={cn(
              "min-w-0 flex-1 transition-opacity duration-300 motion-reduce:transition-none",
              isChecked && "opacity-60"
            )}
          >
            <span className="block truncate font-medium text-secondary-900 text-sm sm:text-base">
              {/* A line that is drawn from left to right */}
              <span
                className={cn(
                  "bg-[linear-gradient(currentColor,currentColor)] bg-[position:0_55%] bg-no-repeat transition-[background-size] duration-300 ease-out motion-reduce:transition-none",
                  isChecked ? "bg-[length:100%_1.5px]" : "bg-[length:0%_1.5px]"
                )}
              >
                {item.name}
              </span>
            </span>
            <span className="block text-secondary-600 text-xs sm:text-sm">
              {item.quantity} {item.unit}
              {item.notes && ` • ${item.notes}`}
            </span>
          </span>
        </label>
        <div className="flex shrink-0 items-center space-x-2 pl-9 sm:pl-0">
          {!inPurchased && (
            <>
              <Badge className="text-xs" variant="outline">
                {item.category}
              </Badge>
              <button
                aria-label={`Edit ${item.name}`}
                className="rounded p-1.5 text-secondary-400 hover:text-secondary-600 disabled:pointer-events-none disabled:opacity-40"
                disabled={isChecked}
                onClick={() => onEdit(item)}
                type="button"
              >
                <Edit3 className="h-3 w-3 sm:h-4 sm:w-4" />
              </button>
            </>
          )}
          <button
            aria-label={`Delete ${item.name}`}
            className="rounded p-1.5 text-secondary-400 hover:text-red-600"
            onClick={() => onDelete(item.id)}
            type="button"
          >
            <Trash2 className="h-3 w-3 sm:h-4 sm:w-4" />
          </button>
        </div>
      </CardContent>
    </Card>
  );
}
