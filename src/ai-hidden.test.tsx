import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { SmartCategorySelector } from "./components/categories/SmartCategorySelector";
import { Sidebar } from "./components/layout/Sidebar";
import { AI_ENABLED } from "./lib/features";
import LandingPage from "./pages/LandingPage";

it("offers no AI features unless the site is built with them", () => {
  expect(AI_ENABLED).toBe(false);
  render(
    <MemoryRouter>
      <Sidebar />
      <LandingPage />
      <SmartCategorySelector
        currentCategory="Dairy"
        ingredientName="Milk"
        onCategoryChange={vi.fn()}
      />
    </MemoryRouter>
  );
  expect(screen.getByRole("link", { name: "Pantry" })).toBeTruthy();
  expect(screen.getByRole("combobox")).toBeTruthy();
  expect(screen.queryByText(/\bAI\b/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Smart Suggest" })).toBeNull();
});
