import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ingredientService } from "../lib/database";
import type { Ingredient } from "../types";
import { PantryProvider, usePantry } from "./PantryContext";

const stableUser = { id: "user1" };
vi.mock("./AuthContext", () => ({ useAuth: () => ({ user: stableUser }) }));
vi.mock("../lib/database", () => ({ ingredientService: { getAll: vi.fn() } }));
vi.mock("../lib/supabase", () => {
  const channel = {
    on: () => channel,
    subscribe: () => channel,
    unsubscribe: () => channel,
  };
  return { supabase: { channel: () => channel } };
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

const item = (id: string, name: string, quantity = 1): Ingredient => ({
  id,
  name,
  quantity,
  category: "Other",
  created_at: "2026-01-01T00:00:00Z",
  unit: "pieces",
  updated_at: "2026-01-01T00:00:00Z",
  user_id: "user1",
});

const renderPantry = () =>
  renderHook(() => usePantry(), { wrapper: PantryProvider }).result;

const getAll = vi.mocked(ingredientService.getAll);
let responses: ReturnType<typeof deferred<Ingredient[]>>[];

beforeEach(() => {
  responses = [];
  getAll.mockReset().mockImplementation(() => {
    const response = deferred<Ingredient[]>();
    responses.push(response);
    return response.promise;
  });
});

it("applies saved rows in place or on top without another download", async () => {
  const pantry = renderPantry();
  await act(async () => responses[0].resolve([item("a", "Rice")]));
  act(() => pantry.current.applySavedIngredient(item("a", "Rice", 3)));
  act(() => pantry.current.applySavedIngredient(item("b", "Milk")));

  expect(pantry.current.ingredients).toEqual([
    item("b", "Milk"),
    item("a", "Rice", 3),
  ]);
  expect(getAll).toHaveBeenCalledTimes(1);
});

it("does not lose a saved row to a load that started before it", async () => {
  const pantry = renderPantry();
  act(() => pantry.current.applySavedIngredient(item("b", "Milk")));
  expect(getAll).toHaveBeenCalledTimes(2);

  await act(async () => responses[0].resolve([item("a", "Rice")]));
  expect(pantry.current.ingredients).toEqual([item("b", "Milk")]);
  expect(pantry.current.hasLoaded).toBe(false);

  const fresh = [item("b", "Milk"), item("a", "Rice")];
  await act(async () => responses[1].resolve(fresh));
  expect(pantry.current.ingredients).toEqual(fresh);
  expect(pantry.current.hasLoaded).toBe(true);
  expect(pantry.current.loading).toBe(false);
});

it("ignores an older response that arrives after a newer one", async () => {
  const pantry = renderPantry();
  act(() => {
    pantry.current.loadIngredients();
  });
  await act(async () => responses[1].resolve([item("b", "New")]));
  await act(async () => responses[0].resolve([item("a", "Old")]));
  expect(pantry.current.ingredients).toEqual([item("b", "New")]);
});

it("reports a failed load and does not count it as loaded", async () => {
  const consoleError = vi.spyOn(console, "error").mockReturnValue(undefined);
  const pantry = renderPantry();
  await act(async () => responses[0].reject(new Error("offline")));
  expect(pantry.current.loading).toBe(false);
  expect(pantry.current.hasLoaded).toBe(false);
  expect(consoleError).toHaveBeenCalledOnce();
  consoleError.mockRestore();
});

it("does not lose a saved row to an older load after a newer one fails", async () => {
  const consoleError = vi.spyOn(console, "error").mockReturnValue(undefined);
  const pantry = renderPantry();
  act(() => {
    pantry.current.loadIngredients();
  });
  await act(async () => responses[1].reject(new Error("offline")));
  act(() => pantry.current.applySavedIngredient(item("b", "Milk")));
  await act(async () => responses[0].resolve([item("a", "Rice")]));
  expect(pantry.current.ingredients).toEqual([item("b", "Milk")]);

  const fresh = [item("b", "Milk"), item("a", "Rice")];
  await act(async () => responses[2].resolve(fresh));
  expect(pantry.current.ingredients).toEqual(fresh);
  consoleError.mockRestore();
});
