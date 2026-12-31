import { expect, it, vi } from "vitest";
import { ingredientService } from "./database";
import { supabase } from "./supabase";

vi.mock("./supabase", () => ({ supabase: { rpc: vi.fn() } }));

const USER_ID = "22222222-2222-4222-8222-222222222222";

it("adds the owner to low-stock rows, which arrive without one", async () => {
  const row = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Egg",
    quantity: 0,
    unit: "",
    category: "Dairy",
    low_stock_threshold: 1,
    expiration_date: null,
    notes: "",
    created_at: "2026-12-30T19:00:00+00:00",
    updated_at: "2026-12-30T19:00:00+00:00",
  };
  vi.mocked(supabase.rpc).mockResolvedValue({
    data: [row],
    error: null,
  } as never);

  const items = await ingredientService.getLowStockItems(USER_ID);

  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ name: "Egg", user_id: USER_ID });
});
