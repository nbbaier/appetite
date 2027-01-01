import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import type { Recipe } from "../../types";
import { RecipeDetailModal } from "./RecipeDetailModal";

const recipe = {
  id: "1",
  user_id: "u1",
  title: "Test Recipe",
  description: "A test description.",
  image_url: "https://example.com/image.jpg",
  prep_time: 10,
  cook_time: 20,
  servings: 4,
  difficulty: "Easy",
  created_at: "2024-01-01",
  updated_at: "2024-01-01",
} satisfies Recipe;

const baseProps = {
  open: true,
  onClose: vi.fn(),
  recipe,
  ingredients: [],
  instructions: [],
  loading: false,
  isBookmarked: false,
  onBookmark: vi.fn(),
  canCook: false,
  userShoppingLists: [],
  showAddToShoppingModal: false,
  setShowAddToShoppingModal: vi.fn(),
  selectedShoppingListId: "",
  setSelectedShoppingListId: vi.fn(),
  addMissingToShoppingList: vi.fn(),
  addingToShopping: false,
  showCreateLeftoverModal: false,
  setShowCreateLeftoverModal: vi.fn(),
  createLeftoverFromRecipe: vi.fn(),
  creatingLeftover: false,
  getMissingIngredients: () => [],
};

describe("RecipeDetailModal", () => {
  it("renders recipe details", () => {
    render(<RecipeDetailModal {...baseProps} />);
    expect(screen.getByText("Test Recipe")).toBeInTheDocument();
    expect(screen.getByText("A test description.")).toBeInTheDocument();
    expect(screen.getByAltText("Test Recipe")).toBeInTheDocument();
  });

  it("calls onClose when close button is clicked", () => {
    const onClose = vi.fn();
    render(<RecipeDetailModal {...baseProps} onClose={onClose} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Close recipe details" })
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("says that the details could not be loaded, and can retry", () => {
    const onRetry = vi.fn();
    render(<RecipeDetailModal {...baseProps} loadFailed onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/could not load/i);
    expect(screen.queryByText(/no ingredients listed/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it.each([
    ["own", "u1", ["Create Leftover", "Edit Recipe", "Delete Recipe"]],
    ["shared", null, ["Create Leftover"]],
  ])("lists the actions for %s recipes together", (_kind, owner, actions) => {
    const setShowCreateLeftoverModal = vi.fn();
    render(
      <RecipeDetailModal
        {...baseProps}
        currentUserId="u1"
        onDelete={vi.fn()}
        onEdit={vi.fn()}
        recipe={{ ...recipe, user_id: owner }}
        setShowCreateLeftoverModal={setShowCreateLeftoverModal}
      />
    );
    const create = screen.getByRole("button", { name: "Create Leftover" });
    expect(
      Array.from(create.parentElement?.children ?? [], (e) => e.textContent)
    ).toEqual(actions);
    fireEvent.click(create);
    expect(setShowCreateLeftoverModal).toHaveBeenCalledWith(true);
  });
});
