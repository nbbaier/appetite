import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { RecipeFilters } from "./recipes/RecipeFilters";
import { SearchAndFilterBar } from "./shopping/SearchAndFilterBar";

// The pages pass on the search term with a delay, so it lags behind the typing.
const boxes = {
  recipes: (searchTerm: string) => (
    <RecipeFilters
      onDifficultyChange={vi.fn()}
      onSearchChange={vi.fn()}
      onSortKeyChange={vi.fn()}
      onToggleCanCook={vi.fn()}
      searchTerm={searchTerm}
      selectedDifficulty="All"
      showCanCookOnly={false}
      sortKey="recent"
    />
  ),
  shopping: (searchTerm: string) => (
    <SearchAndFilterBar
      categories={[]}
      categoryCounts={{}}
      onCategoryChange={vi.fn()}
      onSearchChange={vi.fn()}
      searchTerm={searchTerm}
      selectedCategory="All"
    />
  ),
};

it.each(Object.entries(boxes))(
  "keeps the letters typed while the %s search lags behind",
  (_name, renderBox) => {
    const { rerender, unmount } = render(renderBox(""));
    const box = () => screen.getByPlaceholderText<HTMLInputElement>(/^Search/);
    fireEvent.change(box(), { target: { value: "be" } });
    expect(box().value).toBe("be");
    fireEvent.change(box(), { target: { value: "beef" } });
    rerender(renderBox("be"));
    expect(box().value).toBe("beef");

    // A box that is shown again starts with the search that is active.
    unmount();
    render(renderBox("beef"));
    expect(box().value).toBe("beef");
  }
);
