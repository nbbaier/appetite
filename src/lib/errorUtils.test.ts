import { expect, it } from "vitest";
import { handleApiError } from "./errorUtils";

const NO_ANSWER =
  "Could not reach the server. Check your connection and try again.";

it.each([
  [new TypeError("Failed to fetch"), NO_ANSWER],
  [{ message: "TypeError: Failed to fetch" }, NO_ANSWER],
  [{ message: "TypeError: Load failed" }, NO_ANSWER],
  [{ message: "NetworkError when attempting to fetch resource." }, NO_ANSWER],
  [new Error("Failed to fetch recipes"), "Failed to fetch recipes"],
  [{ message: "permission denied" }, "permission denied"],
  [{ code: "PGRST116" }, "Error code: PGRST116"],
])("turns %o into a message", (error, message) => {
  expect(handleApiError(error)).toBe(message);
});
