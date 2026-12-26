import { render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import App from "./App";
import { recipeService } from "./lib/database";

const auth = vi.hoisted(() => ({
  loading: false,
  isSupabaseConnected: true,
  user: null as { id: string } | null,
}));

vi.mock("./contexts/AuthContext", () => ({
  AuthProvider: ({ children }: PropsWithChildren) => children,
  useAuth: () => auth,
}));
vi.mock("./contexts/SettingsContext", () => ({
  SettingsProvider: ({ children }: PropsWithChildren) => children,
}));
vi.mock("./contexts/PantryContext", () => ({
  PantryProvider: ({ children }: PropsWithChildren) => children,
}));
vi.mock("./components/layout/Layout", () => ({
  Layout: ({ children }: PropsWithChildren) => children,
}));
vi.mock("./lib/database", () => ({
  recipeService: { getAll: vi.fn().mockResolvedValue([]) },
  bookmarkService: { getUserBookmarks: vi.fn().mockResolvedValue([]) },
}));
vi.mock("./pages/Dashboard", () => ({ Dashboard: () => <h1>Dashboard</h1> }));
vi.mock("./pages/Pantry", () => ({ Pantry: () => <h1>Pantry</h1> }));

afterEach(() => {
  auth.user = null;
  window.history.replaceState(null, "", "/");
  vi.clearAllMocks();
});

it("shows the landing page without fetching recipes", async () => {
  render(<App />);
  expect(
    await screen.findByRole("heading", { name: /Smarter Cooking/ })
  ).toBeTruthy();
  expect(recipeService.getAll).not.toHaveBeenCalled();
});

it("does not preload the recipe collection for the dashboard", async () => {
  auth.user = { id: "user" };
  render(<App />);
  expect(
    await screen.findByRole("heading", { name: "Dashboard" })
  ).toBeTruthy();
  expect(recipeService.getAll).not.toHaveBeenCalled();
});

it("keeps the protected URL and opens it after sign-in", async () => {
  window.history.replaceState(null, "", "/pantry");
  const { rerender } = render(<App />);
  expect(await screen.findByRole("button", { name: "Sign In" })).toBeTruthy();
  expect(recipeService.getAll).not.toHaveBeenCalled();
  auth.user = { id: "user" };
  rerender(<App />);
  expect(await screen.findByRole("heading", { name: "Pantry" })).toBeTruthy();
});
