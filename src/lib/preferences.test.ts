import { expect, it, vi } from "vitest";
import { userPreferencesService } from "./database";

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn<typeof fetch>() }));

// A real client over a fake fetch, so the test sees the actual HTTP request.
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
const savedRow = {
  id: "22222222-2222-4222-8222-222222222222",
  user_id: USER_ID,
  dietary_restrictions: [],
  allergies: [],
  preferred_cuisines: [],
  cooking_skill_level: "Beginner",
  measurement_units: "Metric",
  family_size: 4,
  kitchen_equipment: [],
  notification_enabled: true,
  expiration_threshold_days: 3,
  inventory_threshold: 1,
  created_at: TIMESTAMP,
  updated_at: TIMESTAMP,
};

it("updates the user's existing preferences row instead of adding one", async () => {
  fetchMock.mockResolvedValue(Response.json(savedRow, { status: 200 }));

  const saved = await userPreferencesService.updatePreferences(USER_ID, {
    ...savedRow,
    cooking_skill_level: "Beginner",
    measurement_units: "Metric",
  });

  expect(saved.family_size).toBe(4);
  const [url, init] = fetchMock.mock.calls[0];
  expect(new URL(String(url)).searchParams.get("on_conflict")).toBe("user_id");
  expect(new Headers(init?.headers).get("Prefer")).toContain(
    "resolution=merge-duplicates"
  );
  expect(JSON.parse(String(init?.body))).toMatchObject({
    user_id: USER_ID,
    family_size: 4,
  });
});
