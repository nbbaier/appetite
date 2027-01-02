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

it.each([
  ["a new ingredient", []],
  ["an ingredient that is there", [{ ...rice, quantity: 1.1 }]],
])(
  "counts a purchase once when the first answer was lost: %s",
  async (_name, pantry) => {
    const row = (fields: object) => ({
      notes: "",
      expiration_date: null,
      low_stock_threshold: 1,
      id: "22222222-2222-4222-8222-222222222222",
      created_at: TIMESTAMP,
      updated_at: TIMESTAMP,
      ...fields,
    });
    let stored = pantry.map(row);
    let writes = 0;
    fetchMock.mockReset();
    fetchMock.mockImplementation((_url, init) => {
      if (init?.method === "GET") {
        return Promise.resolve(Response.json(stored));
      }
      writes += 1;
      stored = [row({ ...stored[0], ...JSON.parse(String(init?.body)) })];
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    const attempt = {};
    const add = () =>
      ingredientService.addOrUpdateFromShopping(
        USER_ID,
        "Rice",
        2.2,
        "kg",
        "Grains",
        attempt
      );
    await expect(add()).rejects.toMatchObject({
      message: expect.stringContaining("Failed to fetch"),
    });
    const saved = await add();
    expect(saved.quantity).toBe(pantry.length > 0 ? 3.3 : 2.2);
    expect(writes).toBe(1);
  }
);
