import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { leftoverService, recipeService } from "../lib/database";
import { Leftovers } from "./Leftovers";

const user = vi.hoisted(() => ({ id: "user1" }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));
vi.mock("../contexts/NotificationContext", () => ({
  useNotification: () => ({ notify }),
}));
vi.mock("../contexts/SettingsContext", () => ({
  useSettings: () => ({ settings: null }),
}));
vi.mock("../lib/supabase", () => ({ supabase: {} }));

const soup = {
  id: "lo1",
  user_id: "user1",
  name: "Soup",
  quantity: 2,
  unit: "portions",
};
const offline = { type: "error", description: "offline" };

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(leftoverService, "getAll").mockResolvedValue([soup] as never);
  vi.spyOn(recipeService, "getAll").mockResolvedValue([]);
});

it("reports a failed save and keeps what was typed", async () => {
  vi.spyOn(leftoverService, "create").mockRejectedValue(new Error("offline"));
  render(<Leftovers />);
  await screen.findByText("Soup");
  fireEvent.click(screen.getByRole("button", { name: "Add Leftover" }));
  fireEvent.change(screen.getByLabelText("Leftover Name"), {
    target: { value: "Curry" },
  });
  fireEvent.submit(screen.getByRole("form", { name: "Add leftover" }));
  await waitFor(() =>
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      "Could not add the leftover",
      offline
    )
  );
  expect(screen.getByDisplayValue("Curry")).toBeTruthy();
});

it("reports a failed delete", async () => {
  vi.spyOn(leftoverService, "delete").mockRejectedValue(new Error("offline"));
  render(<Leftovers />);
  const card = (await screen.findByText("Soup")).closest('[class*="p-"]');
  const deleteButton = Array.from(card?.querySelectorAll("button") ?? []).at(
    -1
  );
  fireEvent.click(deleteButton as HTMLButtonElement);
  fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
  await waitFor(() =>
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      "Could not delete the leftover",
      offline
    )
  );
  expect(screen.getByText("Soup")).toBeTruthy();
});

it("offers a retry when the leftovers do not load", async () => {
  vi.spyOn(leftoverService, "getAll")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue([soup] as never);
  render(<Leftovers />);
  await screen.findByRole("alert");
  expect(screen.queryByText("No leftovers yet")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Soup")).toBeTruthy();
});

it("adds a leftover once when the answer to the first try was lost", async () => {
  const create = vi
    .spyOn(leftoverService, "create")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(soup as never);
  render(<Leftovers />);
  await screen.findByText("Soup");
  fireEvent.click(screen.getByRole("button", { name: "Add Leftover" }));
  fireEvent.change(screen.getByLabelText("Leftover Name"), {
    target: { value: "Curry" },
  });
  const form = screen.getByRole("form", { name: "Add leftover" });
  fireEvent.submit(form);
  await waitFor(() => expect(notify).toHaveBeenCalledOnce());
  fireEvent.submit(form);
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  const [first, retry] = create.mock.calls.map(([leftover]) => leftover.id);
  expect(first).toBeTruthy();
  expect(retry).toBe(first);
});
