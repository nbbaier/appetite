import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { beforeEach, expect, it, vi } from "vitest";
import {
  bookmarkService,
  clearCache,
  type RecipeMatchResult,
  recipeService,
  shoppingListService,
} from "../lib/database";
import type { Recipe } from "../types";
import { Recipes } from "./Recipes";

const { user, pantry, rpc } = vi.hoisted(() => ({
  user: { id: "user1" },
  pantry: {
    hasLoaded: true,
    loading: false,
    ingredients: [] as { name: string; quantity: number }[],
  },
  rpc: vi.fn(),
}));
vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({ user }) }));
vi.mock("../contexts/PantryContext", () => ({ usePantry: () => pantry }));
vi.mock("lodash.throttle", () => ({ default: (fn: () => void) => fn }));
vi.mock("../lib/supabase", () => ({ supabase: { rpc } }));

const recipe = (title: string, owner: string | null = "user1"): Recipe => ({
  id: title,
  title,
  description: `About ${title}`,
  image_url: "",
  prep_time: 10,
  cook_time: 5,
  servings: 4,
  difficulty: "Easy",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  user_id: owner,
});
const match = (
  title: string,
  percentage: number,
  missing: string[] = []
): RecipeMatchResult => ({
  recipe_id: title,
  recipe_title: title,
  match_percentage: percentage,
  missing_ingredients: missing,
});

// What the database returns: best first, filtered as asked.
let stored: RecipeMatchResult[] = [];
const respond = (options: {
  max_missing_ingredients: number | null;
  min_match_percentage: number;
}) => ({
  data: stored.filter(
    (row) =>
      row.match_percentage >= options.min_match_percentage &&
      row.missing_ingredients.length <=
        (options.max_missing_ingredients ?? Number.POSITIVE_INFINITY)
  ),
  error: null,
});

const showError = vi.spyOn(toast, "error");
const getIngredients = vi.spyOn(recipeService, "getIngredients");
const getAll = vi.spyOn(recipeService, "getAll");

beforeEach(() => {
  vi.clearAllMocks();
  clearCache();
  pantry.ingredients = [
    { name: "Feta cheese", quantity: 1 },
    { name: "Kalamata olives", quantity: 1 },
    { name: "Olive oil", quantity: 1 },
  ];
  stored = [match("Salad", 66.67, ["Cucumber"])];
  rpc.mockImplementation((_name, options) => Promise.resolve(respond(options)));
  getAll.mockResolvedValue([recipe("Salad"), recipe("Stew")]);
  getIngredients.mockResolvedValue([]);
  vi.spyOn(recipeService, "getInstructions").mockResolvedValue([]);
  vi.spyOn(bookmarkService, "getUserBookmarks").mockResolvedValue([]);
  vi.spyOn(shoppingListService, "getAllLists").mockResolvedValue([]);
  vi.spyOn(console, "error").mockReturnValue(undefined);
});

async function openCanCook() {
  const view = render(<Recipes />, { wrapper: MemoryRouter });
  await screen.findByText(/^\d+\+? recipes$/);
  fireEvent.click(screen.getByRole("button", { name: "Can Cook" }));
  return view;
}
const minMatch = () => screen.getByLabelText<HTMLInputElement>("Min Match %:");
const maxMissing = () =>
  screen.getByLabelText<HTMLInputElement>("Max Missing:");
const type = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });

it("applies both filters in both directions without a request", async () => {
  await openCanCook();
  expect(screen.queryByText("Salad")).toBeNull();
  screen.getByText("Your filters hide every recipe");
  screen.getByText(/best match is 67%.*lower Min Match %/);

  type(minMatch(), "67");
  screen.getByText("Salad");
  screen.getByText("67% match");
  type(minMatch(), "68");
  expect(screen.queryByText("Salad")).toBeNull();
  type(minMatch(), "60");
  screen.getByText("Salad");

  type(maxMissing(), "0");
  expect(screen.queryByText("Salad")).toBeNull();
  type(maxMissing(), "1");
  screen.getByText("Salad");
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("treats an emptied filter as off and corrects one out of range", async () => {
  stored = [match("Toast", 100), match("Stew", 10, ["a", "b", "c", "d"])];
  await openCanCook();
  type(minMatch(), "");
  expect(screen.queryByText("Stew")).toBeNull();
  type(maxMissing(), "");
  screen.getByText("Stew");
  expect(minMatch().value).toBe("");

  type(minMatch(), "150");
  screen.getByText("Toast");
  expect(screen.queryByText("Stew")).toBeNull();
  fireEvent.blur(minMatch());
  expect(minMatch().value).toBe("100");
  type(minMatch(), "-5");
  screen.getByText("Stew");
  fireEvent.blur(minMatch());
  expect(minMatch().value).toBe("0");
});

it("lists more matches page by page, with all their details", async () => {
  stored = Array.from({ length: 36 }, (_, i) => match(`Dish ${i}`, 50, ["x"]));
  await openCanCook();
  type(minMatch(), "50");
  expect(screen.getAllByText("50% match")).toHaveLength(12);
  fireEvent.click(screen.getByRole("button", { name: "Load More" }));
  expect(screen.getAllByText("50% match")).toHaveLength(24);
  fireEvent.click(screen.getByRole("button", { name: "Load More" }));
  screen.getByText("Dish 35");
  expect(screen.getAllByText("Missing")).toHaveLength(36);
  expect(screen.queryByRole("button", { name: "Load More" })).toBeNull();
});

it("loads the matches again when the pantry names change, not amounts", async () => {
  const { rerender } = await openCanCook();
  type(minMatch(), "60");
  screen.getByText("67% match");

  pantry.ingredients = pantry.ingredients.map((item) => ({
    ...item,
    quantity: 5,
  }));
  rerender(<Recipes />);
  expect(rpc).toHaveBeenCalledTimes(1);

  stored = [match("Salad", 100)];
  pantry.ingredients = [
    ...pantry.ingredients,
    { name: "Cucumber", quantity: 1 },
  ];
  rerender(<Recipes />);
  await screen.findByText("100% match");
  screen.getByText("1 recipes");
  expect(screen.queryByText(/Cucumber/)).toBeNull();
});

it("ignores slow matches for an older pantry", async () => {
  let answerFirst: (value: unknown) => void = vi.fn();
  rpc.mockReturnValueOnce(
    new Promise((resolve) => {
      answerFirst = resolve;
    })
  );
  const { rerender } = render(<Recipes />, { wrapper: MemoryRouter });
  await screen.findByText("Salad");
  screen.getByText("– recipes");
  stored = [match("Salad", 100)];
  pantry.ingredients = [{ name: "Cucumber", quantity: 1 }];
  rerender(<Recipes />);
  await screen.findByText("1 recipes");
  await act(async () => answerFirst({ data: [], error: null }));
  screen.getByText("1 recipes");
});

it("shows and opens the full recipe, with its owner's buttons", async () => {
  await openCanCook();
  type(minMatch(), "60");
  screen.getByText("About Salad");
  screen.getByText("15 min");
  getIngredients.mockResolvedValueOnce([
    {
      id: "i1",
      recipe_id: "Salad",
      ingredient_name: "Cucumber",
      quantity: 1,
      unit: "pieces",
    },
  ]);
  fireEvent.click(screen.getByText("Salad"));
  await screen.findByText("Cucumber");
  expect(getIngredients).toHaveBeenCalledWith("Salad");
  screen.getByRole("heading", { name: "Salad", level: 2 });
  screen.getByRole("button", { name: "Edit Recipe" });
  screen.getByRole("button", { name: "Delete Recipe" });
});

it("loads a matched recipe that is not in the list when it is opened", async () => {
  stored = [match("Elsewhere", 100), match("Gone", 100)];
  const details = {
    recipe: recipe("Elsewhere", null),
    ingredients: [],
    instructions: [],
  };
  vi.spyOn(recipeService, "getWithDetails").mockImplementation(async (id) =>
    id === "Gone" ? null : details
  );
  await openCanCook();
  fireEvent.click(screen.getByText("Gone"));
  await waitFor(() => expect(screen.queryByText("Gone")).toBeNull());
  expect(showError).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText("Elsewhere"));
  await screen.findByRole("heading", { name: "Elsewhere", level: 2 });
  screen.getByText("No ingredients listed for this recipe.");
});

it("counts and badges only recipes with nothing missing", async () => {
  stored = [match("Stew", 100), match("Salad", 75, ["Cucumber"])];
  render(<Recipes />, { wrapper: MemoryRouter });
  await screen.findByText("1 recipes");
  screen.getByText(/You can cook 1 recipe with/);
  // The badge is the same whether or not the list is filtered.
  for (const isFiltered of [false, true]) {
    if (isFiltered) {
      fireEvent.click(screen.getByRole("button", { name: "Can Cook" }));
    }
    for (const [title, badges] of [
      ["Stew", 1],
      ["Salad", 0],
    ] as const) {
      fireEvent.click(screen.getByText(title));
      // biome-ignore lint/performance/noAwaitInLoops: one recipe is open at a time
      await screen.findByText("No ingredients listed for this recipe.");
      expect(
        screen.queryAllByText("Can Cook", { ignore: "button *" })
      ).toHaveLength(badges);
      fireEvent.click(
        screen.getByRole("button", { name: "Close recipe details" })
      );
    }
  }
});

it("does not call a failed load an empty pantry, and can retry", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: new Error("offline") });
  render(<Recipes />, { wrapper: MemoryRouter });
  await waitFor(() => expect(showError).toHaveBeenCalledOnce());
  await screen.findByText("– recipes");
  fireEvent.click(screen.getByRole("button", { name: "Can Cook" }));
  screen.getByText("Could not compare recipes with your pantry");
  stored = [match("Salad", 100)];
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Perfect Match!");
});

it("filters by difficulty, and leaves out matches where it is unknown", async () => {
  stored = [match("Salad", 100), match("Stew", 90), match("Elsewhere", 80)];
  getAll.mockResolvedValue([
    recipe("Salad"),
    { ...recipe("Stew"), difficulty: "Hard" },
  ]);
  await openCanCook();
  screen.getByText("Elsewhere");

  fireEvent.change(screen.getByDisplayValue("All Difficulties"), {
    target: { value: "Hard" },
  });
  screen.getByText("Stew");
  expect(screen.queryByText("Salad")).toBeNull();
  expect(screen.queryByText("Elsewhere")).toBeNull();
  screen.getByText(
    /^1 more match not listed, because the difficulty could not be checked$/
  );
});

it("says which filter hides every match", async () => {
  stored = [match("Salad", 100), match("Stew", 50)];
  getAll.mockResolvedValue([
    recipe("Salad"),
    { ...recipe("Stew"), difficulty: "Hard" },
  ]);
  await openCanCook();
  const difficulty = screen.getByDisplayValue("All Difficulties");

  // Only the match % hides Stew. The 100% match is not a hard recipe.
  type(difficulty, "Hard");
  screen.getByText("Your filters hide every recipe");
  screen.getByText(/best match is 50%.*lower Min Match %/);

  type(difficulty, "Medium");
  screen.getByText("Your filters hide every recipe");
  screen.getByText("Try adjusting your search or the difficulty");
  expect(screen.queryByText(/best match is/)).toBeNull();

  type(difficulty, "All");
  type(screen.getByPlaceholderText("Search recipes..."), "zzz");
  await screen.findByText("Try adjusting your search or the difficulty");
});

it("offers only the sort menu that has an effect", async () => {
  render(<Recipes />, { wrapper: MemoryRouter });
  await screen.findByText("Salad");
  screen.getByDisplayValue("Most Recent");
  fireEvent.click(screen.getByRole("button", { name: "Can Cook" }));
  expect(screen.queryByDisplayValue("Most Recent")).toBeNull();
  expect(screen.getAllByText("Sort by:")).toHaveLength(1);
});
