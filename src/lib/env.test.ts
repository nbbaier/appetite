// @vitest-environment node

import { describe, expect, it } from "vitest";
import { validateSupabaseEnv } from "./env";

const URL_VALUE = "https://project.example.com";
const MISSING = "Invalid input: expected string, received undefined";
const BAD_URL =
  "Invalid Supabase URL. Please set VITE_SUPABASE_URL in your .env file.";
const EMPTY_KEY =
  "Supabase anon key is required. Please set VITE_SUPABASE_ANON_KEY in your .env file.";
const BAD_MODE =
  'Invalid option: expected one of "development"|"production"|"test"';

describe("validateSupabaseEnv", () => {
  it("returns valid values, trimming the URL", () => {
    expect(
      validateSupabaseEnv({
        VITE_SUPABASE_URL: ` ${URL_VALUE} `,
        VITE_SUPABASE_ANON_KEY: "key",
        MODE: "production",
      })
    ).toEqual({
      VITE_SUPABASE_URL: URL_VALUE,
      VITE_SUPABASE_ANON_KEY: "key",
      MODE: "production",
    });
  });

  // Expected messages were captured from the earlier Zod-based check.
  it.each([
    [
      "missing values",
      { MODE: "production" },
      [
        `- VITE_SUPABASE_URL: ${MISSING}`,
        `- VITE_SUPABASE_ANON_KEY: ${MISSING}`,
      ],
    ],
    [
      "empty values",
      {
        VITE_SUPABASE_URL: "",
        VITE_SUPABASE_ANON_KEY: "",
        MODE: "development",
      },
      [
        `- VITE_SUPABASE_URL: ${BAD_URL}`,
        `- VITE_SUPABASE_ANON_KEY: ${EMPTY_KEY}`,
      ],
    ],
    [
      "a malformed URL",
      {
        VITE_SUPABASE_URL: "nope",
        VITE_SUPABASE_ANON_KEY: "key",
        MODE: "production",
      },
      [`- VITE_SUPABASE_URL: ${BAD_URL}`],
    ],
    [
      "an unknown mode",
      {
        VITE_SUPABASE_URL: URL_VALUE,
        VITE_SUPABASE_ANON_KEY: "key",
        MODE: "staging",
      },
      [`- MODE: ${BAD_MODE}`],
    ],
  ])("rejects %s", (_case, env, lines) => {
    expect(() => validateSupabaseEnv(env)).toThrow(
      new Error(["Environment validation failed:", ...lines].join("\n"))
    );
  });

  it("accepts missing or malformed values in test mode", () => {
    expect(validateSupabaseEnv({ MODE: "test" })).toEqual({ MODE: "test" });
    expect(
      validateSupabaseEnv({ VITE_SUPABASE_URL: "nope", MODE: "test" })
    ).toEqual({ VITE_SUPABASE_URL: "nope", MODE: "test" });
  });
});
