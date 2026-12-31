import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ingredientService } from "../lib/database";
import { PantryProvider, usePantry } from "./PantryContext";

const stableUser = { id: "user1" };
vi.mock("./AuthContext", () => ({
  useAuth: () => ({ user: stableUser }),
}));

// Mock ingredientService
vi.mock("../lib/database", () => {
  const getAll = vi.fn().mockResolvedValue([{ id: "i1", name: "Flour" }]);
  const create = vi.fn().mockResolvedValue({ id: "i2", name: "Sugar" });
  const createMany = vi.fn().mockResolvedValue([
    { id: "i3", name: "Rice" },
    { id: "i4", name: "Beans" },
  ]);
  const update = vi.fn().mockResolvedValue({ id: "i1", name: "Salt" });
  const del = vi.fn().mockResolvedValue(undefined);
  return {
    ingredientService: { getAll, create, createMany, update, delete: del },
    __mocks: { getAll, create, createMany, update, del },
  };
});

// Mock supabase.channel
const channelMock = {
  on: vi.fn(() => channelMock),
  subscribe: vi.fn(() => channelMock),
  unsubscribe: vi.fn(() => channelMock),
};
vi.mock("../lib/supabase", () => ({
  supabase: {
    channel: vi.fn(() => channelMock),
  },
}));

function TestComponent() {
  const pantry = usePantry();
  return (
    <>
      <span data-testid="loading">{String(pantry.loading)}</span>
      <span data-testid="ingredients">
        {JSON.stringify(pantry.ingredients)}
      </span>
      <button onClick={() => pantry.loadIngredients()} type="button">
        Reload
      </button>
      <button
        onClick={() =>
          pantry.addIngredient({
            name: "Sugar",
            user_id: "user1",
            quantity: 1,
            unit: "kg",
            category: "",
          })
        }
        type="button"
      >
        Add
      </button>
      <button
        onClick={() =>
          pantry.addIngredients([
            {
              name: "Rice",
              user_id: "user1",
              quantity: 2,
              unit: "kg",
              category: "Grains",
            },
            {
              name: "Beans",
              user_id: "user1",
              quantity: 1,
              unit: "kg",
              category: "Grains",
            },
          ])
        }
        type="button"
      >
        Add Batch
      </button>
      <button
        onClick={() => pantry.updateIngredient("i1", { name: "Salt" })}
        type="button"
      >
        Update
      </button>
      <button onClick={() => pantry.deleteIngredient("i1")} type="button">
        Delete
      </button>
    </>
  );
}

describe("PantryContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws error if usePantry is used outside provider", () => {
    // Suppress error output
    const spy = vi.spyOn(console, "error").mockImplementation(() => {
      // do nothing
    });
    function OutsideProvider() {
      usePantry();
      return null;
    }
    expect(() => render(<OutsideProvider />)).toThrow(
      "usePantry must be used within a PantryProvider"
    );
    spy.mockRestore();
  });

  it("provides default state and loads ingredients", async () => {
    render(
      <PantryProvider>
        <TestComponent />
      </PantryProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading").textContent).toBe("false");
      expect(screen.getByTestId("ingredients").textContent).toContain("Flour");
    });
    expect(ingredientService.getAll).toHaveBeenCalledWith("user1");
  });

  it("shows ingredient mutations without downloading the pantry again", async () => {
    render(
      <PantryProvider>
        <TestComponent />
      </PantryProvider>
    );
    const names = () =>
      JSON.parse(screen.getByTestId("ingredients").textContent ?? "[]").map(
        (item: { name: string }) => item.name
      );
    await waitFor(() => expect(names()).toEqual(["Flour"]));

    screen.getByText("Add").click();
    await waitFor(() => expect(names()).toEqual(["Sugar", "Flour"]));
    expect(ingredientService.create).toHaveBeenCalledTimes(1);

    screen.getByText("Add Batch").click();
    await waitFor(() =>
      expect(names()).toEqual(["Rice", "Beans", "Sugar", "Flour"])
    );
    expect(ingredientService.createMany).toHaveBeenCalledTimes(1); // one call for both rows
    expect(ingredientService.createMany).toHaveBeenCalledWith([
      expect.objectContaining({ name: "Rice" }),
      expect.objectContaining({ name: "Beans" }),
    ]);
    expect(ingredientService.create).toHaveBeenCalledTimes(1); // only the single add

    screen.getByText("Update").click();
    await waitFor(() =>
      expect(names()).toEqual(["Rice", "Beans", "Sugar", "Salt"])
    );
    expect(ingredientService.update).toHaveBeenCalledWith("i1", {
      name: "Salt",
    });

    screen.getByText("Delete").click();
    await waitFor(() => expect(names()).toEqual(["Rice", "Beans", "Sugar"]));
    expect(ingredientService.delete).toHaveBeenCalledWith("i1");
    expect(ingredientService.getAll).toHaveBeenCalledTimes(1); // initial load only
  });

  it("rejects a failed batch add and does not reload", async () => {
    const { result } = renderHook(() => usePantry(), {
      wrapper: PantryProvider,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.mocked(ingredientService.createMany).mockRejectedValueOnce(
      new Error("insert failed")
    );

    await expect(
      result.current.addIngredients([
        {
          name: "Rice",
          user_id: "user1",
          quantity: 2,
          unit: "kg",
          category: "Grains",
        },
      ])
    ).rejects.toThrow("insert failed");
    expect(ingredientService.getAll).toHaveBeenCalledTimes(1); // initial load only
  });

  it("rejects a failed add, update or delete and keeps the list", async () => {
    const { result } = renderHook(() => usePantry(), {
      wrapper: PantryProvider,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const before = result.current.ingredients;
    const failure = new Error("offline");
    vi.mocked(ingredientService.create).mockRejectedValueOnce(failure);
    vi.mocked(ingredientService.update).mockRejectedValueOnce(failure);
    vi.mocked(ingredientService.delete).mockRejectedValueOnce(failure);

    const { addIngredient, updateIngredient, deleteIngredient } =
      result.current;
    await expect(
      addIngredient({
        name: "Rice",
        user_id: "user1",
        quantity: 2,
        unit: "kg",
        category: "Grains",
      })
    ).rejects.toBe(failure);
    await expect(updateIngredient("i1", { name: "Salt" })).rejects.toBe(
      failure
    );
    await expect(deleteIngredient("i1")).rejects.toBe(failure);

    expect(result.current.ingredients).toBe(before);
    expect(ingredientService.getAll).toHaveBeenCalledTimes(1);
  });
});
