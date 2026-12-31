import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useTableChanges } from "../hooks/useTableChanges";
import { ingredientService } from "../lib/database";
import type { Ingredient } from "../types";
import { useAuth } from "./AuthContext";

interface PantryContextType {
  addIngredient: (
    ingredient: Omit<Ingredient, "id" | "created_at" | "updated_at">
  ) => Promise<void>;
  addIngredients: (
    ingredients: Omit<Ingredient, "id" | "created_at" | "updated_at">[]
  ) => Promise<void>;
  deleteIngredient: (id: string) => Promise<void>;
  ingredients: Ingredient[];
  loadIngredients: () => Promise<void>;
  loading: boolean;
  setIngredients: React.Dispatch<React.SetStateAction<Ingredient[]>>;
  updateIngredient: (id: string, updates: Partial<Ingredient>) => Promise<void>;
}

const PantryContext = createContext<PantryContextType | undefined>(undefined);

export const PantryProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [loading, setLoading] = useState(true);

  // Leaves `loading` alone, so that the list stays on screen.
  const refreshIngredients = useCallback(async () => {
    if (!user) {
      return;
    }
    try {
      setIngredients(await ingredientService.getAll(user.id));
    } catch (error) {
      console.error("Error loading ingredients:", error);
    }
  }, [user]);

  const loadIngredients = useCallback(async () => {
    if (!user) {
      return;
    }
    setLoading(true);
    await refreshIngredients();
    setLoading(false);
  }, [user, refreshIngredients]);

  const addIngredient = useCallback(
    async (
      ingredient: Omit<Ingredient, "id" | "created_at" | "updated_at">
    ) => {
      if (!user) {
        return;
      }
      try {
        await ingredientService.create(ingredient);
        await loadIngredients();
      } catch (error) {
        console.error("Error adding ingredient:", error);
      }
    },
    [user, loadIngredients]
  );

  const addIngredients = useCallback(
    async (
      ingredientsToCreate: Omit<
        Ingredient,
        "id" | "created_at" | "updated_at"
      >[]
    ) => {
      if (!user || ingredientsToCreate.length === 0) {
        return;
      }
      try {
        await Promise.all(
          ingredientsToCreate.map((ingredient) =>
            ingredientService.create(ingredient)
          )
        );
        await loadIngredients();
      } catch (error) {
        console.error("Error adding ingredients:", error);
      }
    },
    [user, loadIngredients]
  );

  const updateIngredient = useCallback(
    async (id: string, updates: Partial<Ingredient>) => {
      if (!user) {
        return;
      }
      try {
        await ingredientService.update(id, updates);
        await loadIngredients();
      } catch (error) {
        console.error("Error updating ingredient:", error);
      }
    },
    [user, loadIngredients]
  );

  const deleteIngredient = useCallback(
    async (id: string) => {
      if (!user) {
        return;
      }
      try {
        await ingredientService.delete(id);
        await loadIngredients();
      } catch (error) {
        console.error("Error deleting ingredient:", error);
      }
    },
    [user, loadIngredients]
  );

  useEffect(() => {
    if (user) {
      loadIngredients();
    }
  }, [user, loadIngredients]);

  useTableChanges({
    table: "ingredients",
    column: "user_id",
    value: user?.id,
    onChange: refreshIngredients,
  });

  const contextValue = useMemo(
    () => ({
      ingredients,
      loading,
      loadIngredients,
      addIngredient,
      addIngredients,
      updateIngredient,
      deleteIngredient,
      setIngredients,
    }),
    [
      ingredients,
      loading,
      loadIngredients,
      addIngredient,
      addIngredients,
      updateIngredient,
      deleteIngredient,
    ]
  );

  return (
    <PantryContext.Provider value={contextValue}>
      {children}
    </PantryContext.Provider>
  );
};

export function usePantry() {
  const context = useContext(PantryContext);
  if (!context) {
    throw new Error("usePantry must be used within a PantryProvider");
  }
  return context;
}
