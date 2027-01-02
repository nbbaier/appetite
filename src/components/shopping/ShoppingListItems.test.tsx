import { act, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShoppingListItem } from "../../types";
import { ShoppingListItems } from "./ShoppingListItems";

const items = [
  {
    id: "1",
    name: "Eggs",
    quantity: 1,
    unit: "dozen",
    is_purchased: false,
    category: "Dairy",
    shopping_list_id: "list-1",
    created_at: "2024-01-01",
    updated_at: "2024-01-01",
  },
  {
    id: "2",
    name: "Milk",
    quantity: 2,
    unit: "liters",
    is_purchased: true,
    category: "Dairy",
    shopping_list_id: "list-1",
    created_at: "2024-01-01",
    updated_at: "2024-01-01",
  },
] satisfies ShoppingListItem[];

describe("ShoppingListItems", () => {
  it("renders all items", () => {
    render(
      <ShoppingListItems
        items={items}
        onDelete={vi.fn()}
        onEdit={vi.fn()}
        onTogglePurchased={vi.fn()}
      />
    );
    expect(screen.getByText("Eggs")).toBeInTheDocument();
    expect(screen.getByText("Milk")).toBeInTheDocument();
  });

  it("shows purchased state", () => {
    render(
      <ShoppingListItems
        items={items}
        onDelete={vi.fn()}
        onEdit={vi.fn()}
        onTogglePurchased={vi.fn()}
      />
    );
    expect(screen.getByRole("checkbox", { name: "Milk" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Eggs" })).not.toBeChecked();
  });

  it("calls onTogglePurchased when item is clicked", () => {
    const onTogglePurchased = vi.fn();
    render(
      <ShoppingListItems
        items={items}
        onDelete={vi.fn()}
        onEdit={vi.fn()}
        onTogglePurchased={onTogglePurchased}
      />
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Eggs" }));
    expect(onTogglePurchased).toHaveBeenCalledWith("1", false);
  });
});

describe("a ticked item", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("stays in its place until the user pauses, then joins the others", () => {
    vi.useFakeTimers();
    const props = { onDelete: vi.fn(), onEdit: vi.fn() };
    let current: ShoppingListItem[] = ["Eggs", "Flour", "Rice"].map((name) => ({
      ...items[0],
      id: name,
      name,
    }));
    const show = () => (
      <ShoppingListItems
        {...props}
        items={current}
        onTogglePurchased={(id, wasPurchased) => {
          current = current.map((item) =>
            item.id === id ? { ...item, is_purchased: !wasPurchased } : item
          );
        }}
      />
    );
    const { rerender } = render(show());
    const tick = (name: string) => {
      fireEvent.click(screen.getByRole("checkbox", { name }));
      rerender(show());
    };
    const getNames = () =>
      screen.getAllByRole("checkbox").map((box) => box.ariaLabel);

    tick("Eggs");
    expect(screen.getByRole("checkbox", { name: "Eggs" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Edit Eggs" })).toBeDisabled();
    act(() => vi.advanceTimersByTime(800));
    tick("Flour");
    act(() => vi.advanceTimersByTime(800));
    expect(screen.queryByText(/Purchased/)).toBeNull();

    act(() => vi.advanceTimersByTime(400));
    act(() => vi.advanceTimersByTime(400));
    expect(screen.getByText(/Purchased/).textContent).toContain("(2)");
    expect(screen.getAllByRole("button", { name: /^Edit/ })).toHaveLength(1);
    expect(getNames()).toEqual(["Rice", "Eggs", "Flour"]);
  });
});
