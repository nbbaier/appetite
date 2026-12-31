interface SupabaseEnv {
  MODE?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_URL?: string;
}

const VALID_MODES = ["development", "production", "test"] as const;
const MISSING_MESSAGE = "Invalid input: expected string, received undefined";

function isUrl(value: string): boolean {
  try {
    // URL.canParse is missing in browsers the app otherwise still runs in.
    return Boolean(new URL(value));
  } catch {
    return false;
  }
}

function getUrlError(url: string | undefined): string | undefined {
  if (url === undefined) {
    return MISSING_MESSAGE;
  }
  if (!isUrl(url)) {
    return "Invalid Supabase URL. Please set VITE_SUPABASE_URL in your .env file.";
  }
}

function getAnonKeyError(anonKey: string | undefined): string | undefined {
  if (anonKey === undefined) {
    return MISSING_MESSAGE;
  }
  if (anonKey === "") {
    return "Supabase anon key is required. Please set VITE_SUPABASE_ANON_KEY in your .env file.";
  }
}

function getModeError(mode: string | undefined): string | undefined {
  if (mode !== undefined && !VALID_MODES.some((valid) => valid === mode)) {
    return `Invalid option: expected one of ${VALID_MODES.map((valid) => `"${valid}"`).join("|")}`;
  }
}

/**
 * Checks the Supabase environment variables, which are optional in test mode.
 *
 * Written without Zod on purpose: this runs in the entry chunk, and importing
 * Zod here would make every visitor download it before the first paint.
 */
export function validateSupabaseEnv(env: SupabaseEnv): SupabaseEnv {
  if (env.MODE === "test") {
    return env;
  }

  const errors = [
    ["VITE_SUPABASE_URL", getUrlError(env.VITE_SUPABASE_URL)],
    ["VITE_SUPABASE_ANON_KEY", getAnonKeyError(env.VITE_SUPABASE_ANON_KEY)],
    ["MODE", getModeError(env.MODE)],
  ].filter(([, message]) => message !== undefined);

  if (errors.length > 0) {
    throw new Error(
      `Environment validation failed:\n${errors.map(([field, message]) => `- ${field}: ${message}`).join("\n")}`
    );
  }

  return { ...env, VITE_SUPABASE_URL: env.VITE_SUPABASE_URL?.trim() };
}
