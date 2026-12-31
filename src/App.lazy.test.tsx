import { render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { Outlet } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import App from "./App";

const auth = vi.hoisted(() => ({
  loading: false,
  isSupabaseConnected: true,
  user: null as { id: string } | null,
}));
// Module factories run when a chunk is first requested, so they record downloads.
const chunks = vi.hoisted(() => {
  let releaseLayout: () => void = () => undefined;
  const layoutGate = new Promise<void>((resolve) => {
    releaseLayout = resolve;
  });
  return { layoutGate, releaseLayout, requested: [] as string[] };
});

vi.mock("./contexts/AuthContext", () => ({
  AuthProvider: ({ children }: PropsWithChildren) => children,
  useAuth: () => auth,
}));
vi.mock("./components/layout/ProtectedLayout", async () => {
  chunks.requested.push("layout");
  await chunks.layoutGate;
  return { ProtectedLayout: () => <Outlet /> };
});
vi.mock("./pages/Pantry", () => {
  chunks.requested.push("pantry");
  return { Pantry: () => <h1>Pantry</h1> };
});

afterEach(() => {
  auth.user = null;
  window.history.replaceState(null, "", "/");
});

it("does not load the signed-in layout for the landing page", async () => {
  render(<App />);
  expect(
    await screen.findByRole("heading", { name: /Smarter Cooking/ })
  ).toBeTruthy();
  expect(chunks.requested).toEqual([]);
});

it("requests the page while the layout is still loading", async () => {
  auth.user = { id: "user" };
  window.history.replaceState(null, "", "/pantry");
  render(<App />);

  await waitFor(() => expect(chunks.requested).toEqual(["pantry", "layout"]));
  expect(screen.queryByRole("heading", { name: "Pantry" })).toBeNull();

  chunks.releaseLayout();
  expect(await screen.findByRole("heading", { name: "Pantry" })).toBeTruthy();
});
