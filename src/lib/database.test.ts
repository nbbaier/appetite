import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearCache,
  getFromCache,
  ingredientService,
  leftoverService,
  type PantryRetry,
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

describe("emptying a field", () => {
  const ID = "22222222-2222-4222-8222-222222222222";
  const getSentRow = () =>
    JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as object;

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        Response.json({
          ...rice,
          id: ID,
          created_at: TIMESTAMP,
          updated_at: TIMESTAMP,
        })
      )
    );
  });

  it("removes the saved value", async () => {
    await ingredientService.update(ID, { expiration_date: undefined });
    expect(getSentRow()).toEqual({ expiration_date: null });
    fetchMock.mockClear();
    await leftoverService.update(ID, {
      expiration_date: undefined,
      source_recipe_id: undefined,
    });
    expect(getSentRow()).toEqual({
      expiration_date: null,
      source_recipe_id: null,
    });
  });

  it("leaves the fields alone that are not mentioned", async () => {
    await ingredientService.update(ID, { quantity: 3 });
    expect(getSentRow()).toEqual({ quantity: 3 });
  });
});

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

describe("purchases whose answer was lost", () => {
  const stored = (fields: object) => ({
    ...rice,
    notes: "",
    expiration_date: null,
    low_stock_threshold: 1,
    id: "22222222-2222-4222-8222-222222222222",
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...fields,
  });
  let pantry: ReturnType<typeof stored>[];
  // What happens to the next writes. After that, they work.
  let outcomes: ("answer lost" | "not saved")[];
  let attempts: PantryRetry["attempts"];
  const buy = (purchaseId: string, quantity: number) =>
    ingredientService.addOrUpdateFromShopping(
      USER_ID,
      "Rice",
      quantity,
      "kg",
      "Grains",
      { attempts, purchaseId }
    );

  beforeEach(() => {
    attempts = new Map();
    let writes = 0;
    fetchMock.mockReset();
    fetchMock.mockImplementation((_url, init) => {
      if (init?.method === "GET") {
        return Promise.resolve(Response.json(pantry));
      }
      const outcome = outcomes.shift();
      const deleted = init?.method === "DELETE" ? pantry[0] : undefined;
      if (outcome !== "not saved") {
        writes += 1;
        pantry =
          init?.method === "DELETE"
            ? []
            : [
                stored({
                  ...pantry[0],
                  ...JSON.parse(String(init?.body)),
                  updated_at: `2026-12-31T00:00:0${writes}+00:00`,
                }),
              ];
      }
      return outcome
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve(Response.json(deleted ?? pantry[0]));
    });
  });

  it.each([
    ["a new ingredient", [], 2.2],
    ["one that is there", [stored({ quantity: 1.1 })], 3.3],
  ])("are counted once: %s", async (_name, before, total) => {
    pantry = before;
    outcomes = ["answer lost"];
    await expect(buy("a", 2.2)).rejects.toBeTruthy();
    expect((await buy("a", 2.2)).ingredient.quantity).toBe(total);
    // Marked as bought once more, on purpose
    expect((await buy("a", 1)).ingredient.quantity).toBeCloseTo(total + 1);
  });

  it.each(["answer lost", "not saved"] as const)(
    "are told apart from another purchase: %s",
    async (outcome) => {
      pantry = [stored({ quantity: 1 })];
      outcomes = [outcome];
      await expect(buy("a", 1)).rejects.toBeTruthy();
      await buy("b", 1);
      await buy("a", 1);
      expect(pantry[0].quantity).toBe(3);
    }
  );

  const takeBack = ingredientService.takeBackPurchase.bind(ingredientService);
  const use = (fields: object) => {
    pantry = [
      stored({
        ...pantry[0],
        updated_at: "2026-12-31T00:01:00+00:00",
        ...fields,
      }),
    ];
  };

  it("can be taken back: what was there before stays", async () => {
    pantry = [stored({ quantity: 1.1, unit: "g" })];
    outcomes = ["answer lost"];
    await expect(buy("a", 2.2)).rejects.toBeTruthy();
    const { purchase } = await buy("a", 2.2);
    expect(pantry[0]).toMatchObject({ quantity: 3.3, unit: "kg" });
    await takeBack(purchase);
    expect(pantry[0]).toMatchObject({ quantity: 1.1, unit: "g" });
  });

  it("can be taken back: an ingredient they added is removed", async () => {
    pantry = [];
    outcomes = [];
    const { purchase } = await buy("a", 2);
    expect((await takeBack(purchase)).kind).toBe("deleted");
    expect(pantry).toEqual([]);
    // It may be gone already
    expect((await takeBack(purchase)).kind).toBe("deleted");
  });

  it.each([
    ["some was used", 1, { quantity: 2 }, 0],
    ["more was added", 1, { quantity: 9 }, 7],
  ])("take back what is left: %s", async (_name, before, later, left) => {
    pantry = [stored({ quantity: before })];
    outcomes = [];
    const { purchase } = await buy("a", 2);
    use(later);
    await takeBack(purchase);
    expect(pantry[0].quantity).toBe(left);
  });

  it("leave the pantry alone when its unit has changed", async () => {
    pantry = [stored({ quantity: 1 })];
    outcomes = [];
    const { purchase } = await buy("a", 2);
    use({ quantity: 3000, unit: "g" });
    expect((await takeBack(purchase)).kind).toBe("kept");
    expect(pantry[0].quantity).toBe(3000);
  });

  it.each(["answer lost", "not saved"] as const)(
    "are taken back once: %s",
    async (outcome) => {
      pantry = [stored({ quantity: 5 })];
      outcomes = [];
      const { purchase } = await buy("a", 2);
      outcomes = [outcome];
      await expect(takeBack(purchase)).rejects.toBeTruthy();
      await takeBack(purchase);
      await takeBack(purchase);
      expect(pantry[0].quantity).toBe(5);
    }
  );

  it.each(["answer lost", "not saved"] as const)(
    "are not taken back twice after another change: %s",
    async (outcome) => {
      pantry = [stored({ quantity: 5 })];
      outcomes = [];
      const { purchase } = await buy("a", 2);
      outcomes = [outcome];
      await expect(takeBack(purchase)).rejects.toBeTruthy();
      await buy("b", 1);
      const { quantity } = pantry[0];
      expect((await takeBack(purchase)).kind).toBe("kept");
      expect(pantry[0].quantity).toBe(quantity);
    }
  );

  it.each([
    ["a new ingredient", [], 2],
    ["one that is there", [stored({ quantity: 5 })], 7],
  ])(
    "are not taken back over a change made meanwhile: %s",
    async (_name, before, bought) => {
      pantry = before;
      outcomes = [];
      const { purchase } = await buy("a", 2);
      // Another device saves a change after the amount was read
      const answer = fetchMock.getMockImplementation();
      fetchMock.mockImplementation((url, init) => {
        if (init?.method === "GET") {
          return Promise.resolve(Response.json(pantry));
        }
        const { searchParams } = new URL(String(url));
        expect(searchParams.get("updated_at")).toBe(
          `eq.${pantry[0].updated_at}`
        );
        return Promise.resolve(Response.json([]));
      });
      await expect(takeBack(purchase)).rejects.toThrow("try again");
      expect(pantry[0].quantity).toBe(bought);

      // Trying again starts from the amount that is there now
      fetchMock.mockImplementation(answer as NonNullable<typeof answer>);
      use({ quantity: bought + 1 });
      await takeBack(purchase);
      expect(pantry[0].quantity).toBe(bought - 1);
    }
  );

  it("are taken back once when the page is closed meanwhile", async () => {
    pantry = [stored({ quantity: 5 })];
    outcomes = [];
    const { purchase } = await buy("a", 2);
    let saved = "";
    outcomes = ["answer lost"];
    const takingBack = takeBack(purchase, () => {
      saved = JSON.stringify(purchase);
    });
    await expect(takingBack).rejects.toBeTruthy();
    // All that is left after a reload
    await takeBack(JSON.parse(saved));
    expect(pantry[0].quantity).toBe(5);
  });

  it.each([
    [1, 9],
    [Number.POSITIVE_INFINITY, undefined],
  ])(
    "keep what another phone adds meanwhile, %d times",
    async (interruptions, total) => {
      pantry = [stored({ quantity: 5 })];
      outcomes = [];
      let count = 0;
      const answer = fetchMock.getMockImplementation();
      fetchMock.mockImplementation((url, init) => {
        const isWrite = init?.method === "PATCH";
        if (isWrite && count < interruptions) {
          count += 1;
          use({
            quantity: pantry[0].quantity + 2,
            updated_at: `2026-12-31T00:02:0${count}+00:00`,
          });
        }
        const readAt = new URL(String(url)).searchParams.get("updated_at");
        return isWrite && readAt !== `eq.${pantry[0].updated_at}`
          ? Promise.resolve(Response.json([]))
          : (answer as NonNullable<typeof answer>)(url, init);
      });
      const buying = buy("a", 2);
      if (total === undefined) {
        await expect(buying).rejects.toThrow("try again");
        expect(attempts.size).toBe(0);
      } else {
        expect((await buying).ingredient.quantity).toBe(total);
      }
      expect(pantry[0].quantity).toBe(total ?? 5 + 2 * count);
    }
  );
});
