/**
 * The assistant, "Add from Text" and category suggestions. Off unless the site is
 * built with VITE_AI_FEATURES=true, which also needs the edge functions deployed.
 */
export const AI_ENABLED = import.meta.env.VITE_AI_FEATURES === "true";
