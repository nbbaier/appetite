import { Check } from "lucide-react";
import React from "react";
import { List, type RowComponentProps } from "react-window";
import { useLingeringToggles } from "../../hooks/useLingeringToggles";
import { cn } from "../../lib/utils";
import type { ShoppingListItem } from "../../types";
import { Card, CardContent } from "../ui/card";
import { ShoppingListRow } from "./ShoppingListRow";

interface ShoppingListItemsProps {
  items: ShoppingListItem[];
  loading?: boolean;
  onDelete: (itemId: string) => void;
  onEdit: (item: ShoppingListItem) => void;
  onTogglePurchased: (itemId: string, isPurchased: boolean) => void;
}

interface VirtualizedShoppingRowData {
  items: ShoppingListItem[];
  onDelete: (itemId: string) => void;
  onEdit: (item: ShoppingListItem) => void;
  onToggle: (item: ShoppingListItem) => void;
  toggled: ReadonlyMap<string, boolean>;
}

const TICK_VIBRATION_MS = 10;

const SHOPPING_LIST_SKELETON_KEYS = [
  "shopping-list-skeleton-1",
  "shopping-list-skeleton-2",
  "shopping-list-skeleton-3",
  "shopping-list-skeleton-4",
  "shopping-list-skeleton-5",
  "shopping-list-skeleton-6",
  "shopping-list-skeleton-7",
  "shopping-list-skeleton-8",
];

const VirtualizedShoppingRow = ({
  ariaAttributes,
  index,
  style,
  items,
  onEdit,
  onDelete,
  onToggle,
  toggled,
}: RowComponentProps<VirtualizedShoppingRowData>) => {
  const item = items[index];

  if (!item) {
    return <div aria-hidden="true" style={style} />;
  }

  return (
    <div style={style} {...ariaAttributes}>
      <ShoppingListRow
        item={item}
        justToggled={toggled.has(item.id)}
        onDelete={onDelete}
        onEdit={onEdit}
        onToggle={onToggle}
      />
    </div>
  );
};

const ShoppingListItemsComponent: React.FC<ShoppingListItemsProps> = ({
  items,
  onEdit,
  onDelete,
  onTogglePurchased,
  loading = false,
}) => {
  const { isLeaving, linger, sections } = useLingeringToggles();

  if (loading) {
    // Render 8 skeleton cards
    return (
      <div className="space-y-3">
        {SHOPPING_LIST_SKELETON_KEYS.map((key) => (
          <Card className="animate-pulse bg-gray-100" key={key}>
            <CardContent className="p-3 sm:p-4">
              <div className="mb-2 h-4 w-1/3 rounded bg-gray-300" />
              <div className="mb-2 h-3 w-2/3 rounded bg-gray-200" />
              <div className="h-3 w-1/4 rounded bg-gray-200" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  const isInPurchased = (item: ShoppingListItem) =>
    sections.get(item.id) ?? item.is_purchased;

  const toggle = (item: ShoppingListItem) => {
    if (!item.is_purchased) {
      // iPhones do not have this: see IOS_SWITCH
      navigator.vibrate?.(TICK_VIBRATION_MS);
    }
    linger(item.id, isInPurchased(item));
    onTogglePurchased(item.id, item.is_purchased);
  };

  // Virtualize if list is long
  if (items.length > 30) {
    return (
      <List
        rowComponent={VirtualizedShoppingRow}
        rowCount={items.length}
        rowHeight={120}
        rowProps={{
          items,
          onEdit,
          onDelete,
          onToggle: toggle,
          toggled: sections,
        }}
        style={{ height: 600, width: "100%" }}
      />
    );
  }

  const unpurchased = items.filter((item) => !isInPurchased(item));
  const purchased = items.filter(isInPurchased);

  const renderRow = (item: ShoppingListItem) => {
    const inPurchased = isInPurchased(item);
    // Not if it was ticked and unticked again
    const leaves = isLeaving && inPurchased !== item.is_purchased;
    return (
      <div
        className={cn(
          "grid grid-rows-[1fr] pb-2 transition-[grid-template-rows,opacity,padding] duration-200 ease-in motion-reduce:transition-none sm:pb-3",
          leaves && "grid-rows-[0fr] pb-0 opacity-0 sm:pb-0"
        )}
        key={item.id}
      >
        <div className={cn("min-h-0 min-w-0", leaves && "overflow-hidden")}>
          <ShoppingListRow
            inPurchased={inPurchased}
            item={item}
            justToggled={sections.has(item.id)}
            onDelete={onDelete}
            onEdit={onEdit}
            onToggle={toggle}
          />
        </div>
      </div>
    );
  };

  // Fallback to normal rendering for small lists
  return (
    <div>
      {/* Unpurchased Items */}
      <div>{unpurchased.map(renderRow)}</div>

      {/* Purchased Items */}
      {purchased.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-3 flex items-center font-medium text-secondary-600 text-sm">
            <Check className="mr-1 h-4 w-4" />
            Purchased ({purchased.length})
          </h3>
          <div>{purchased.map(renderRow)}</div>
        </div>
      )}
    </div>
  );
};

export const ShoppingListItems = React.memo(ShoppingListItemsComponent);
