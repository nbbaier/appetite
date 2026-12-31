import { render } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { getFromCache, setToCache } from "../../lib/database";
import { ProtectedLayout } from "./ProtectedLayout";

const auth = vi.hoisted(() => ({ user: { id: "user-1" } }));

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../contexts/PantryContext", () => ({
  PantryProvider: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../../contexts/SettingsContext", () => ({
  SettingsProvider: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../../lib/supabase", () => ({ supabase: {} }));
vi.mock("./Layout", () => ({ Layout: () => null }));

beforeEach(() => {
  auth.user = { id: "user-1" };
});

it("drops cached data on sign-out", () => {
  const { unmount } = render(<ProtectedLayout />);
  setToCache("recipes_all", ["private"]);
  unmount();
  expect(getFromCache("recipes_all")).toBeUndefined();
});

it("drops cached data when another user signs in, but not on other updates", () => {
  const { rerender } = render(<ProtectedLayout />);
  setToCache("recipes_all", ["private"]);

  auth.user = { id: "user-1" };
  rerender(<ProtectedLayout />);
  expect(getFromCache("recipes_all")).toEqual(["private"]);

  auth.user = { id: "user-2" };
  rerender(<ProtectedLayout />);
  expect(getFromCache("recipes_all")).toBeUndefined();
});
