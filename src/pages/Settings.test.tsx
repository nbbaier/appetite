import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SettingsProvider } from "../contexts/SettingsContext";
import { userPreferencesService, userProfileService } from "../lib/database";
import { Settings } from "./Settings";

const user = vi.hoisted(() => ({ id: "user1", email: "sam@example.com" }));
vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));
vi.mock("../lib/supabase", () => ({ supabase: {} }));

const preferences = { allergies: ["Nuts", "Eggs"] };
const profile = { full_name: "Sam Lee", bio: "", avatar_color: "#10B981" };

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(userProfileService, "getProfile").mockResolvedValue(
    profile as never
  );
  vi.spyOn(userPreferencesService, "getPreferences").mockResolvedValue(
    preferences as never
  );
  vi.spyOn(userPreferencesService, "updatePreferences").mockResolvedValue(
    preferences as never
  );
});

const renderSettings = () =>
  render(
    <SettingsProvider>
      <Settings />
    </SettingsProvider>
  );

it("does not offer a blank form to save when the preferences do not load", async () => {
  vi.mocked(userPreferencesService.getPreferences)
    .mockReset()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(preferences as never);
  renderSettings();
  fireEvent.click(await screen.findByRole("button", { name: "Dietary" }));
  expect(screen.getByRole("alert").textContent).toContain(
    "Couldn't load your preferences."
  );
  expect(screen.queryByRole("button", { name: "Save Preferences" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  fireEvent.click(await screen.findByRole("button", { name: "Soy" }));
  fireEvent.click(screen.getByRole("button", { name: "Save Preferences" }));
  await waitFor(() =>
    expect(
      userPreferencesService.updatePreferences
    ).toHaveBeenCalledExactlyOnceWith("user1", {
      allergies: ["Nuts", "Eggs", "Soy"],
    })
  );
});

it("lets an account without preferences save its first ones", async () => {
  vi.mocked(userPreferencesService.getPreferences).mockResolvedValue(null);
  renderSettings();
  fireEvent.click(await screen.findByRole("button", { name: "Dietary" }));
  expect(screen.getByRole("button", { name: "Save Preferences" })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("offers a retry when the profile does not load", async () => {
  vi.mocked(userProfileService.getProfile)
    .mockReset()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(profile as never);
  renderSettings();
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Couldn't load your profile."
  );
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("SL")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});
