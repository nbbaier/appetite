// @vitest-environment node

import { expect, it, vi } from "vitest";
import { userPreferencesService } from "./database";
import { supabase } from "./supabase";

vi.mock("./supabase", () => ({ supabase: { from: vi.fn() } }));

it("returns null for an account without a preferences row", async () => {
  const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  vi.mocked(supabase.from).mockReturnValue({
    select: () => ({ eq: () => ({ maybeSingle }) }),
  } as never);

  await expect(
    userPreferencesService.getPreferences("user-1")
  ).resolves.toBeNull();
});
