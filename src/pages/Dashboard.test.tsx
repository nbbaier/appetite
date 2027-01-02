import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ingredientService, recipeService } from "../lib/database";
import type { Recipe } from "../types";
import { Dashboard } from "./Dashboard";

const stableUser = { id: "user1" };
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ user: stableUser }),
}));
vi.mock("../contexts/SettingsContext", () => ({
  useSettings: () => ({ settings: null }),
}));

vi.mock("../lib/database", () => ({
  ingredientService: {
    count: vi.fn(async () => 5000),
    getExpiringSoon: vi.fn(async () => ({ rows: [], total: 0 })),
    getLowStockItems: vi.fn(async () => ({ rows: [], total: 374 })),
  },
  leftoverService: {
    count: vi.fn(async () => 300),
    getExpiringSoon: vi.fn(async () => ({ rows: [], total: 0 })),
  },
  recipeService: {
    count: vi.fn(async () => 5020),
    getCanCookSummary: vi.fn(),
  },
}));

const getCanCookSummary = vi.mocked(recipeService.getCanCookSummary);

const toast: Recipe = {
  id: "r1",
  user_id: "user1",
  title: "Toast",
  description: "",
  image_url: "",
  prep_time: 1,
  cook_time: 2,
  servings: 1,
  difficulty: "Easy",
  created_at: "2026-12-30T00:00:00+00:00",
  updated_at: "2026-12-30T00:00:00+00:00",
};

const LocationState = () => (
  <output>{JSON.stringify(useLocation().state)}</output>
);

function renderDashboard() {
  render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>
  );
}

describe("Dashboard", () => {
  beforeEach(() => {
    getCanCookSummary.mockReset();
  });

  it("shows totals rather than the number of rows fetched", async () => {
    getCanCookSummary.mockResolvedValue({ rows: [toast], total: 4321 });
    renderDashboard();

    expect(await screen.findByText("Toast")).toBeInTheDocument();
    for (const total of ["5000", "5020", "300", "374", "4321"]) {
      expect(screen.getByText(total)).toBeInTheDocument();
    }
  });

  it("links each recipe it lists to its details", async () => {
    getCanCookSummary.mockResolvedValue({ rows: [toast], total: 1 });
    render(
      <MemoryRouter>
        <Routes>
          <Route element={<Dashboard />} path="/" />
          <Route element={<LocationState />} path="/recipes" />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByRole("link", { name: /Toast/ }));
    expect(JSON.parse(screen.getByRole("status").textContent ?? "")).toEqual({
      openRecipe: toast,
    });
  });

  it("shows the rest of the page while can-cook is still loading", async () => {
    let finishCanCook: (value: { rows: Recipe[]; total: number }) => void =
      () => undefined;
    getCanCookSummary.mockReturnValue(
      new Promise((resolve) => {
        finishCanCook = resolve;
      })
    );
    renderDashboard();

    expect(await screen.findByText("5020")).toBeInTheDocument();
    expect(screen.queryByText("Toast")).not.toBeInTheDocument();

    finishCanCook({ rows: [toast], total: 1 });
    expect(await screen.findByText("Toast")).toBeInTheDocument();
  });

  it("only degrades the can-cook card when its query fails", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    getCanCookSummary.mockRejectedValue(new Error("function not found"));
    renderDashboard();

    expect(
      await screen.findByText(/couldn't check which recipes/i)
    ).toBeInTheDocument();
    expect(await screen.findByText("5020")).toBeInTheDocument();
    expect(screen.getByText("–")).toBeInTheDocument();
    consoleError.mockRestore();
  });

  it("says the load failed instead of showing zeros, and retries", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    getCanCookSummary.mockResolvedValue({ rows: [], total: 0 });
    vi.mocked(ingredientService.count).mockRejectedValueOnce(
      new Error("network down")
    );
    renderDashboard();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /couldn't load your pantry and recipes/i
    );
    expect(screen.queryByText(/well managed/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Pantry Items")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("5020")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    consoleError.mockRestore();
  });
});
