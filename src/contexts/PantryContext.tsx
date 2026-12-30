import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ingredientService } from "../lib/database";
import { logError } from "../lib/errorUtils";
import { supabase } from "../lib/supabase";
import type { Ingredient } from "../types";
import { useAuth } from "./AuthContext";

interface PantryContextType {
  addIngredient: (
    ingredient: Omit<Ingredient, "id" | "created_at" | "updated_at">
  ) => Promise<void>;
  addIngredients: (
    ingredients: Omit<Ingredient, "id" | "created_at" | "updated_at">[]
  ) => Promise<void>;
  /** Puts a row that was just written elsewhere (e.g. Shopping) into the list. */
  applySavedIngredient: (saved: Ingredient) => void;
  deleteIngredient: (id: string) => Promise<void>;
  /** False until a load succeeds, so an empty list is not mistaken for an empty pantry. */
  hasLoaded: boolean;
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
  const [hasLoaded, setHasLoaded] = useState(false);
  // Loads are numbered so a slow, older response never replaces newer data.
  const latestLoadRef = useRef(0);
  const appliedLoadRef = useRef(0);
  const loadInFlightRef = useRef(false);

  const loadIngredients = useCallback(async () => {
    if (!user) {
      return;
    }
    latestLoadRef.current += 1;
    const loadId = latestLoadRef.current;
    loadInFlightRef.current = true;
    try {
      setLoading(true);
      const data = await ingredientService.getAll(user.id);
      if (loadId > appliedLoadRef.current) {
        appliedLoadRef.current = loadId;
        setIngredients(data);
        setHasLoaded(true);
      }
    } catch (error) {
      if (loadId === latestLoadRef.current) {
        logError(
          new Error("Could not load your pantry. Please try again.", {
            cause: error,
          }),
          "PantryContext.loadIngredients"
        );
      }
    } finally {
      if (loadId === latestLoadRef.current) {
        loadInFlightRef.current = false;
        setLoading(false);
      }
    }
  }, [user]);

  const applySavedIngredient = useCallback(
    (saved: Ingredient) => {
      setIngredients((current) =>
        current.some((item) => item.id === saved.id)
          ? current.map((item) => (item.id === saved.id ? saved : item))
          : [saved, ...current]
      );
      if (loadInFlightRef.current) {
        // That load may have read the table before this write: drop it, reload.
        appliedLoadRef.current = latestLoadRef.current;
        loadIngredients();
      }
    },
    [loadIngredients]
  );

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

  useEffect(() => {
    if (!user) {
      return;
    }
    // Subscribe to real-time changes for the user's ingredients
    const channel = supabase
      .channel("ingredients-changes")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "ingredients",
          filter: `user_id=eq.${user.id}`,
        },
        (_payload) => {
          // Reload ingredients on any change
          loadIngredients();
        }
      )
      .subscribe();
    return () => {
      channel.unsubscribe();
    };
  }, [user, loadIngredients]);

  const contextValue = useMemo(
    () => ({
      ingredients,
      loading,
      hasLoaded,
      loadIngredients,
      applySavedIngredient,
      addIngredient,
      addIngredients,
      updateIngredient,
      deleteIngredient,
      setIngredients,
    }),
    [
      ingredients,
      loading,
      hasLoaded,
      loadIngredients,
      applySavedIngredient,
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
