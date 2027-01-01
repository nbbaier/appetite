import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Recipe } from "../../types";
import { RecipeCard } from "./RecipeCard";

const baseRecipe = {
  id: "1",
  user_id: "u1",
  title: "Test Recipe",
  description: "A delicious test recipe.",
  image_url: "https://example.com/image.jpg",
  prep_time: 10,
  cook_time: 20,
  servings: 4,
  difficulty: "Easy",
  cuisine_type: "Italian",
  created_at: "2024-01-01",
  updated_at: "2024-01-01",
} satisfies Recipe;

describe("RecipeCard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("renders recipe info and image", () => {
    render(
      <RecipeCard
        isBookmarked={false}
        onBookmark={vi.fn()}
        recipe={baseRecipe}
      />
    );
    expect(screen.getByText("Test Recipe")).toBeInTheDocument();
    expect(screen.getByText("A delicious test recipe.")).toBeInTheDocument();
    expect(screen.getByAltText("Test Recipe")).toBeInTheDocument();
    expect(screen.getByText("30 min")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("Easy")).toBeInTheDocument();
    expect(screen.getByText("Italian")).toBeInTheDocument();
  });

  it("calls onBookmark when heart is clicked", () => {
    const onBookmark = vi.fn();
    render(
      <RecipeCard
        isBookmarked={false}
        onBookmark={onBookmark}
        recipe={baseRecipe}
      />
    );
    const btn = screen.getAllByRole("button")[0];
    fireEvent.click(btn);
    expect(onBookmark).toHaveBeenCalledWith("1");
  });

  it("shows Can Cook badge and match percentage", () => {
    render(
      <RecipeCard
        canCook={true}
        isBookmarked={false}
        matchPercentage={90}
        onBookmark={vi.fn()}
        recipe={baseRecipe}
      />
    );
    expect(screen.getByText(/can cook/i)).toBeInTheDocument();
    expect(screen.getByText(/90% match/i)).toBeInTheDocument();
  });

  it("shows Perfect Match badge at 100%", () => {
    render(
      <RecipeCard
        isBookmarked={false}
        matchPercentage={100}
        onBookmark={vi.fn()}
        recipe={baseRecipe}
      />
    );
    expect(screen.getByText(/perfect match/i)).toBeInTheDocument();
  });

  it("shows missing ingredients and more count", () => {
    render(
      <RecipeCard
        isBookmarked={false}
        missingIngredients={["Eggs", "Milk", "Flour", "Sugar"]}
        onBookmark={vi.fn()}
        recipe={baseRecipe}
      />
    );
    expect(screen.getByText(/missing/i)).toBeInTheDocument();
    expect(screen.getByText(/Eggs, Milk, Flour/)).toBeInTheDocument();
    expect(screen.getByText(/\+1 more/)).toBeInTheDocument();
  });

  it("calls onEdit and onDelete when buttons are clicked", () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(
      <RecipeCard
        isBookmarked={false}
        onBookmark={vi.fn()}
        onDelete={onDelete}
        onEdit={onEdit}
        recipe={baseRecipe}
      />
    );
    // Edit is the second button, Delete is the third
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[1]);
    expect(onEdit).toHaveBeenCalledWith(baseRecipe);
    fireEvent.click(buttons[2]);
    expect(onDelete).toHaveBeenCalledWith(baseRecipe);
  });

  it("opens from the button in the title, and once per click", () => {
    const onClick = vi.fn();
    const { container } = render(
      <RecipeCard
        isBookmarked={false}
        onBookmark={vi.fn()}
        onClick={onClick}
        recipe={baseRecipe}
      />
    );
    const open = screen.getByRole("button", { name: "Test Recipe" });
    fireEvent.click(open);
    expect(onClick).toHaveBeenCalledTimes(1);

    // A click elsewhere focuses the button, so that the focus returns to it.
    open.blur();
    fireEvent.click(screen.getByAltText("Test Recipe"));
    expect(onClick).toHaveBeenCalledTimes(2);
    expect(open).toHaveFocus();
    expect(container.querySelector("button button")).toBeNull();
  });

  it("does not open when text is selected or a bookmark is clicked", () => {
    const onClick = vi.fn();
    render(
      <RecipeCard
        isBookmarked
        onBookmark={vi.fn()}
        onClick={onClick}
        recipe={baseRecipe}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Remove Test Recipe from bookmarks" })
    );
    const description = screen.getByText("A delicious test recipe.");
    window.getSelection()?.selectAllChildren(description);
    fireEvent.mouseDown(description, { clientX: 10 });
    fireEvent.click(description, { clientX: 60, detail: 1 });
    expect(onClick).not.toHaveBeenCalled();

    // Text that is still selected stops neither the keyboard nor a later click.
    fireEvent.click(screen.getByRole("button", { name: "Test Recipe" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(description, { clientX: 60 });
    fireEvent.click(description, { clientX: 61, detail: 1 });
    expect(onClick).toHaveBeenCalledTimes(2);
    window.getSelection()?.removeAllRanges();
  });
});
