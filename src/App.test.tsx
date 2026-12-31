import { act, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import App from "./App";
import { recipeService } from "./lib/database";

const auth = vi.hoisted(() => ({
  loading: false,
  signIn: vi.fn(),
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
  clearCache: vi.fn(),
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

it.each([
  ["/pantry?sort=name#items", "/pantry?sort=name#items", "Pantry"],
  ["/signin", "/", "Dashboard"],
])(
  "submits the sign-in form at %s and opens %s",
  async (start, destination, heading) => {
    window.history.replaceState(null, "", start);
    auth.signIn.mockImplementationOnce(async () => {
      auth.user = { id: "user" };
      return { error: null };
    });
    const { rerender } = render(<App />);
    const submit = await screen.findByRole("button", { name: "Sign In" });
    expect(recipeService.getAll).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "test@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password" },
    });
    await act(async () => {
      fireEvent.click(submit);
    });
    expect(auth.signIn).toHaveBeenCalledWith("test@example.com", "password");
    rerender(<App />);
    expect(window.location.href).toBe(
      new URL(destination, window.location.origin).href
    );
    expect(await screen.findByRole("heading", { name: heading })).toBeTruthy();
  }
);
