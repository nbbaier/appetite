import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearCache,
  getFromCache,
  ingredientService,
  recipeService,
  startCacheLoad,
} from "./database";

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn<typeof fetch>() }));

// A real client over a fake fetch, so the tests see the actual HTTP request.
vi.mock("./supabase", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return {
    supabase: createClient("http://supabase.test", "anon-key", {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: fetchMock },
    }),
  };
});

const USER_ID = "11111111-1111-4111-8111-111111111111";
const TIMESTAMP = "2026-12-30T19:00:00.123456+00:00";

const rice = {
  user_id: USER_ID,
  name: "Rice",
  quantity: 2,
  unit: "kg",
  category: "Grains",
};
const beans = { ...rice, name: "Beans", notes: "Dried" };

describe("ingredientService.createMany", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("inserts all rows in one request and returns the saved rows", async () => {
    const savedRows = [rice, beans].map((row, index) => ({
      notes: "",
      expiration_date: null,
      low_stock_threshold: 1,
      ...row,
      id: `22222222-2222-4222-8222-22222222222${index}`,
      created_at: TIMESTAMP,
      updated_at: TIMESTAMP,
    }));
    fetchMock.mockResolvedValue(Response.json(savedRows, { status: 201 }));

    const result = await ingredientService.createMany([rice, beans]);

    expect(result.map(({ name }) => name)).toEqual(["Rice", "Beans"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0][1];
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual([rice, beans]);
    // Rice has no notes: ask for the column default rather than null.
    expect(new Headers(init?.headers).get("Prefer")).toContain(
      "missing=default"
    );
  });

  it("sends nothing when any row is invalid", async () => {
    await expect(
      ingredientService.createMany([rice, { ...beans, quantity: 0 }])
    ).rejects.toThrow("Must be a positive number");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws when the insert is rejected", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ message: "row rejected" }, { status: 400 })
    );
    await expect(
      ingredientService.createMany([rice, beans])
    ).rejects.toMatchObject({ message: "row rejected" });
  });
});

describe("startCacheLoad", () => {
  const KEY = "test-key";

  beforeEach(() => {
    clearCache();
  });

  it("stores the result of an undisturbed load", () => {
    expect(startCacheLoad<string>(KEY)("fresh")).toBe(true);
    expect(getFromCache(KEY)).toBe("fresh");
  });

  it("drops a load that started before the key or the cache was cleared", () => {
    for (const clear of [() => clearCache(KEY), () => clearCache()]) {
      const store = startCacheLoad<string>(KEY);
      clear();
      expect(store("stale")).toBe(false);
      expect(getFromCache(KEY)).toBeUndefined();
    }
  });

  it("drops an older load that finishes after a newer one", () => {
    const storeOld = startCacheLoad<string>(KEY);
    const storeNew = startCacheLoad<string>(KEY);
    expect(storeNew("new")).toBe(true);
    expect(storeOld("old")).toBe(false);
    expect(getFromCache(KEY)).toBe("new");
  });
});

describe("recipeService.delete", () => {
  it.each([
    [[{ id: USER_ID }], true],
    [[], false],
  ])("reports whether a row was deleted: %j", async (rows, expected) => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(Response.json(rows));
    expect(await recipeService.delete(USER_ID)).toBe(expected);
  });
});

it("loads a list that is longer than one request may return", async () => {
  const PAGE_SIZE = 1000;
  const SAME_TIME = 7;
  // Newest first. Some rows share a time, as after a bulk insert.
  const stored = Array.from({ length: 2 * PAGE_SIZE + 5 }, (_, index) => ({
    ...rice,
    notes: "",
    expiration_date: null,
    low_stock_threshold: 1,
    id: `22222222-2222-4222-8222-${String(999_999 - index)}000000`,
    created_at: new Date(
      Date.UTC(2026, 0, 1) - Math.floor(index / SAME_TIME) * 1000
    ).toISOString(),
    updated_at: TIMESTAMP,
  }));
  const NEXT_PAGE =
    /^\(created_at\.lt\."(?<time>.+)",and\(created_at\.eq\."\k<time>",id\.lt\.(?<lastId>.+)\)\)$/;
  fetchMock.mockReset();
  fetchMock.mockImplementation((url) => {
    const { searchParams } = new URL(String(url));
    expect(searchParams.get("user_id")).toBe(`eq.${USER_ID}`);
    expect(searchParams.get("order")).toBe("created_at.desc,id.desc");
    const last = NEXT_PAGE.exec(searchParams.get("or") ?? "")?.groups;
    const start = last
      ? stored.findIndex(
          ({ created_at, id }) =>
            created_at < last.time ||
            (created_at === last.time && id < last.lastId)
        )
      : 0;
    return Promise.resolve(
      Response.json(stored.slice(start, start + PAGE_SIZE))
    );
  });

  const rows = await ingredientService.getAll(USER_ID);

  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(rows.map(({ id }) => id)).toEqual(stored.map(({ id }) => id));
});
