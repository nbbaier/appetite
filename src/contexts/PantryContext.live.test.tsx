import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ingredientService } from "../lib/database";
import type { Ingredient } from "../types";
import { PantryProvider, usePantry } from "./PantryContext";

const stableUser = { id: "user1" };
vi.mock("./AuthContext", () => ({ useAuth: () => ({ user: stableUser }) }));
vi.mock("../lib/database", () => ({
  ingredientService: {
    getAll: vi.fn(),
    create: vi.fn(),
    createMany: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));
const { channel } = vi.hoisted(() => {
  const mock = { on: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn() };
  mock.on.mockReturnValue(mock);
  mock.subscribe.mockReturnValue(mock);
  return { channel: mock };
});
vi.mock("../lib/supabase", () => ({ supabase: { channel: () => channel } }));

function queueResponses<T>(mock: {
  mockReset: () => { mockImplementation: (fn: () => Promise<T>) => unknown };
}) {
  const queue: { resolve: (value: T) => void; reject: (e: Error) => void }[] =
    [];
  mock.mockReset().mockImplementation(
    () =>
      new Promise<T>((resolve, reject) => {
        queue.push({ resolve, reject });
      })
  );
  return queue;
}

/** `version` stands for the write that produced the row. */
const item = (id: string, version = 1, day = 1): Ingredient => ({
  id,
  name: `${id}${version}`,
  quantity: 1,
  category: "Other",
  created_at: `2026-01-0${day}T00:00:00+00:00`,
  unit: "pieces",
  updated_at: `2026-02-0${version}T00:00:00+00:00`,
  user_id: "user1",
});

const service = vi.mocked(ingredientService);
let loads: ReturnType<typeof queueResponses<Ingredient[]>>;
let creates: ReturnType<typeof queueResponses<Ingredient>>;
let updates: ReturnType<typeof queueResponses<Ingredient>>;
let deletes: ReturnType<typeof queueResponses<void>>;

const sendSaved = (row: Ingredient, eventType = "UPDATE") =>
  channel.on.mock.lastCall?.[2]({ eventType, new: row, old: {} });
const sendDeleted = (id: string) =>
  channel.on.mock.lastCall?.[2]({ eventType: "DELETE", new: {}, old: { id } });
const flushEvents = () => act(async () => vi.advanceTimersByTime(1000));

async function renderPantry(rows?: Ingredient[]) {
  const pantry = renderHook(() => usePantry(), {
    wrapper: PantryProvider,
  }).result;
  if (rows) {
    await act(async () => loads[0].resolve(rows));
  }
  return {
    pantry,
    names: () => pantry.current.ingredients.map((row) => row.name),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockReturnValue(undefined);
  loads = queueResponses(service.getAll);
  creates = queueResponses(service.create);
  updates = queueResponses(service.update);
  deletes = queueResponses(service.delete);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);
});

it("does not reload for the events of its own add, edit and delete", async () => {
  const { pantry, names } = await renderPantry([item("a")]);

  act(() => {
    pantry.current.addIngredient(item("b"));
  });
  expect(names()).toEqual(["a1"]); // not shown before the write succeeds
  await act(async () => creates[0].resolve(item("b", 1, 2)));
  sendSaved(item("b", 1, 2), "INSERT");
  await flushEvents();
  expect(names()).toEqual(["b1", "a1"]);

  act(() => {
    pantry.current.updateIngredient("a", {});
  });
  // The event may arrive before the response
  sendSaved(item("a", 2));
  await act(async () => updates[0].resolve(item("a", 2)));
  await flushEvents();
  expect(names()).toEqual(["b1", "a2"]);

  act(() => {
    pantry.current.deleteIngredient("b");
  });
  expect(names()).toEqual(["b1", "a2"]);
  await act(async () => deletes[0].resolve());
  sendDeleted("b");
  await flushEvents();
  expect(names()).toEqual(["a2"]);

  expect(service.getAll).toHaveBeenCalledTimes(1);
  expect(pantry.current.loading).toBe(false);
});

it.each([
  ["insert", () => sendSaved(item("c"), "INSERT")],
  ["update", () => sendSaved(item("a", 2))],
  // An update that started earlier but was saved later has an older time
  ["late update", () => sendSaved(item("b", 1))],
  ["delete", () => sendDeleted("a")],
])("reloads for a foreign %s mixed with its own event", async (_, send) => {
  const { pantry } = await renderPantry([item("a"), item("b")]);
  act(() => {
    pantry.current.updateIngredient("b", {});
  });
  await act(async () => updates[0].resolve(item("b", 2)));
  sendSaved(item("b", 2));
  send();
  await flushEvents();
  expect(service.getAll).toHaveBeenCalledTimes(2);
});

it("reloads when a load finished while the write was on its way", async () => {
  const { pantry, names } = await renderPantry([item("a")]);
  act(() => {
    pantry.current.updateIngredient("a", {});
  });
  // Saved as version 2, then changed elsewhere to 3, before our response is in
  sendSaved(item("a", 2));
  sendSaved(item("a", 3));
  await flushEvents();
  await act(async () => loads[1].resolve([item("a", 3)]));

  await act(async () => updates[0].resolve(item("a", 2)));
  expect(service.getAll).toHaveBeenCalledTimes(3);
  await act(async () => loads[2].resolve([item("a", 3)]));
  expect(names()).toEqual(["a3"]);
});

it("does not trust its own event while a load is pending", async () => {
  const { pantry } = await renderPantry([item("a")]);
  act(() => {
    pantry.current.loadIngredients();
  });
  sendSaved(item("a", 1));
  await flushEvents();
  expect(service.getAll).toHaveBeenCalledTimes(3);
});

it("never brings back a deleted row", async () => {
  const { pantry, names } = await renderPantry([item("a"), item("b")]);
  act(() => {
    pantry.current.updateIngredient("a", {});
    pantry.current.loadIngredients();
    pantry.current.deleteIngredient("a");
  });
  await act(async () => deletes[0].resolve());
  await act(async () => loads[1].resolve([item("a"), item("b")]));
  await act(async () => updates[0].resolve(item("a", 2)));
  expect(names()).toEqual(["b1"]);
});

it("puts a new row where a download would", async () => {
  const { pantry, names } = await renderPantry([
    item("a", 1, 5),
    item("b", 1, 2),
  ]);
  act(() => pantry.current.applySavedIngredient(item("c", 1, 3)));
  expect(names()).toEqual(["a1", "c1", "b1"]);
});

it.each(["before", "after"])(
  "falls back to the first load when it arrives %s the reload fails",
  async (order) => {
    const { pantry, names } = await renderPantry();
    act(() => {
      pantry.current.addIngredient(item("b"));
    });
    await act(async () => creates[0].resolve(item("b", 1, 2)));
    expect(service.getAll).toHaveBeenCalledTimes(2);

    const settle = [
      () => loads[0].resolve([item("a")]),
      () => loads[1].reject(new Error("offline")),
    ];
    const [first, second] = order === "before" ? settle : settle.reverse();
    await act(async () => first());
    await act(async () => second());
    expect(names()).toEqual(["b1", "a1"]);
    expect(pantry.current.hasLoaded).toBe(true);
    expect(pantry.current.loading).toBe(false);

    // The reload is still owed: the next event triggers it, even our own
    sendSaved(item("b", 1, 2), "INSERT");
    await flushEvents();
    expect(service.getAll).toHaveBeenCalledTimes(3);
  }
);

it.each(["add", "delete"])(
  "retries a failed load after a successful %s",
  async (action) => {
    const { pantry, names } = await renderPantry();
    await act(async () => loads[0].reject(new Error("offline")));
    act(() => {
      if (action === "add") {
        pantry.current.addIngredient(item("b"));
      } else {
        pantry.current.deleteIngredient("b");
      }
    });
    await act(async () => {
      creates[0]?.resolve(item("b"));
      deletes[0]?.resolve();
    });
    await act(async () => loads[1].resolve([item("a")]));
    expect(names()).toEqual(["a1"]);
  }
);
