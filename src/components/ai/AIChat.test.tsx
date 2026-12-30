import { render, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import {
  chatMessageService,
  conversationService,
  ingredientService,
  recipeService,
  userPreferencesService,
} from "../../lib/database";
import AIChat from "./AIChat";

const user = vi.hoisted(() => ({ id: "user1" }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));
vi.mock("../../contexts/NotificationContext", () => ({
  useNotification: () => ({ notify }),
}));
vi.mock("../../contexts/PantryContext", () => ({
  usePantry: () => ({ ingredients: [] }),
}));
vi.mock("../../lib/supabase", () => ({ supabase: {} }));

it("does not download recipes or the pantry on load", async () => {
  const getRecipes = vi.spyOn(recipeService, "getAll");
  const getIngredients = vi.spyOn(ingredientService, "getAll");
  const getPreferences = vi
    .spyOn(userPreferencesService, "getPreferences")
    .mockResolvedValue(null as never);
  vi.spyOn(conversationService, "getAll").mockResolvedValue([
    { id: "c1" },
  ] as never);
  const getMessages = vi
    .spyOn(chatMessageService, "getAll")
    .mockResolvedValue([]);

  render(<AIChat />);
  await waitFor(() => expect(getMessages).toHaveBeenCalledWith("c1"));
  expect(getPreferences).toHaveBeenCalledWith("user1");
  expect(getRecipes).not.toHaveBeenCalled();
  expect(getIngredients).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
});
