import { beforeEach, describe, expect, it, vi } from "vitest";
import { ingredientService, recipeService } from "./database";

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("./supabase", () => ({ supabase: { from, rpc } }));

const ID = "11111111-1111-4111-8111-111111111111";
const TIMESTAMP = "2026-12-30T19:00:00.123456+00:00";
const recipeRow = {
  id: ID,
  user_id: null,
  title: "Toast",
  description: "",
  image_url: null,
  prep_time: 1,
  cook_time: 1,
  servings: 1,
  difficulty: "Easy",
  cuisine_type: null,
  created_at: TIMESTAMP,
  updated_at: TIMESTAMP,
};
const lowStockRow = {
  id: ID,
  name: "Egg",
  quantity: 0,
  unit: "",
  category: "Dairy",
  low_stock_threshold: 1,
  stock_level: "out_of_stock",
  created_at: TIMESTAMP,
  updated_at: TIMESTAMP,
};

describe("dashboard queries", () => {
  beforeEach(() => {
    from.mockReset();
    rpc.mockReset();
  });

  it("counts rows without fetching them", async () => {
    const eq = vi.fn().mockResolvedValue({ count: 5000, error: null });
    const select = vi.fn(() => ({ eq }));
    from.mockReturnValue({ select });

    await expect(ingredientService.count(ID)).resolves.toBe(5000);
    expect(select).toHaveBeenCalledWith("id", { count: "exact", head: true });
    expect(eq).toHaveBeenCalledWith("user_id", ID);
  });

  it("rejects a missing count instead of reporting zero", async () => {
    const eq = vi.fn().mockResolvedValue({ count: null, error: null });
    from.mockReturnValue({ select: () => ({ eq }) });

    await expect(ingredientService.count(ID)).rejects.toThrow();
  });

  it("returns limited low-stock rows with the full total", async () => {
    const limit = vi
      .fn()
      .mockResolvedValue({ data: [lowStockRow], count: 374, error: null });
    rpc.mockReturnValue({ limit });

    const result = await ingredientService.getLowStockItems(ID, 1);
    expect(limit).toHaveBeenCalledWith(1);
    expect(result.total).toBe(374);
    expect(result.rows[0]).toMatchObject({ name: "Egg", user_id: ID });
  });

  it("validates the can-cook summary", async () => {
    rpc.mockResolvedValueOnce({
      data: { total: 7, recipes: [recipeRow] },
      error: null,
    });
    const result = await recipeService.getCanCookSummary(3);
    expect(rpc).toHaveBeenCalledWith("get_can_cook_summary", {
      recipe_limit: 3,
    });
    expect(result.total).toBe(7);
    expect(result.rows[0].title).toBe("Toast");

    rpc.mockResolvedValueOnce({ data: { total: "7" }, error: null });
    await expect(recipeService.getCanCookSummary(3)).rejects.toThrow();
  });

  it("does not count a recipe without ingredients as one you can cook", async () => {
    const data = [
      { ...recipeRow, title: "Empty", recipe_ingredients: [] },
      {
        ...recipeRow,
        title: "Omelette",
        recipe_ingredients: [{ ingredient_name: "Egg" }],
      },
    ];
    from.mockReturnValue({ select: () => ({ data, error: null }) });
    const recipes = await recipeService.getCanCook(["large egg"]);
    expect(recipes.map(({ title }) => title)).toEqual(["Omelette"]);
  });

  it("throws when the can-cook function is not deployed", async () => {
    const error = { code: "PGRST202", message: "function not found" };
    rpc.mockResolvedValue({ data: null, error });
    await expect(recipeService.getCanCookSummary(3)).rejects.toBe(error);
  });
});

describe("recipeService.getRecipeMatchesForPantry", () => {
  it.each([
    [66.67, ["a"], 67],
    [66.4, ["a"], 66],
    [99.67, ["a"], 99],
    [100, [], 100],
  ])("turns %d with %j missing into %d", async (stored, missing, shown) => {
    rpc.mockResolvedValue({
      data: [
        {
          recipe_id: ID,
          recipe_title: "Toast",
          match_percentage: stored,
          missing_ingredients: missing,
        },
      ],
      error: null,
    });
    const [match] = await recipeService.getRecipeMatchesForPantry(ID);
    expect(match.match_percentage).toBe(shown);
  });
});
