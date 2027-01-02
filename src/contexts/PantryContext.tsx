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
import { type RowChange, useTableChanges } from "../hooks/useTableChanges";
import { ingredientService } from "../lib/database";
import { logError } from "../lib/errorUtils";
import type { Ingredient, NewRow } from "../types";
import { useAuth } from "./AuthContext";

/** Every change rejects if it was not saved, and then leaves the list as it was. */
interface PantryContextType {
  addIngredient: (ingredient: NewRow<Ingredient>) => Promise<void>;
  addIngredients: (ingredients: NewRow<Ingredient>[]) => Promise<void>;
  /** Puts a row that was just written elsewhere (e.g. Shopping) into the list. */
  applyDeletedIngredient: (id: string) => void;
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

const byNewestFirst = (a: Ingredient, b: Ingredient) => {
  if (a.created_at === b.created_at) {
    return 0;
  }
  return a.created_at < b.created_at ? 1 : -1;
};

/** Replaces or adds rows, in the order a download has: newest first. */
function withSavedRows(list: Ingredient[], saved: Ingredient[]): Ingredient[] {
  const unplaced = new Map(saved.map((row) => [row.id, row]));
  const updated = list.map((item) => {
    const row = unplaced.get(item.id);
    unplaced.delete(item.id);
    return row ?? item;
  });
  return [...unplaced.values(), ...updated].sort(byNewestFirst);
}

export const PantryProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const ingredientsRef = useRef(ingredients);
  /*
   * How the refs below keep the list fresh while loads and writes overlap.
   *
   * Event                       | Effect
   * ----------------------------|----------------------------------------------
   * Load N starts               | latest = N, pending + 1
   * N answers, newer than       | If a row was saved while N ran, N may lack it:
   * applied                     | keep N as fallback. Otherwise show N and set
   *                             | applied = N.
   * N answers, older            | Never shown over newer data. Can still become
   *                             | the fallback, which settling then drops.
   * N fails                     | failed = N (the highest one is kept)
   * Any load ends               | pending - 1, revision + 1
   * The last pending load ends  | Settle: show the fallback plus the rows saved
   *                             | since, if it is newer than applied. Forget
   *                             | both.
   * A write returns rows        | Show them, revision + 1. Remember them if a
   *                             | load is pending. Reload if a load is pending,
   *                             | the revision changed since the write was sent,
   *                             | or failed > applied (the list is out of date).
   * A delete succeeds           | Hide the id for good. Reload if
   *                             | failed > applied.
   * A write or delete fails     | Nothing changes here; the caller gets the
   *                             | error.
   */
  // Loads are numbered so a slow, older response never replaces newer data.
  const latestLoadRef = useRef(0);
  const appliedLoadRef = useRef(0);
  const failedLoadRef = useRef(0);
  const pendingLoadsRef = useRef(0);
  // Rows saved while loads were pending. Loads up to `loadId` may lack them.
  const savedDuringLoadsRef = useRef<{ loadId: number; rows: Ingredient[] }[]>(
    []
  );
  // Newest response that may lack a saved row. Only used if the reload fails.
  const fallbackRef = useRef<{ loadId: number; data: Ingredient[] } | null>(
    null
  );
  // Goes up whenever a load ends or a saved row is applied.
  const revisionRef = useRef(0);
  // Ids are never reused, so a row deleted here can never come back.
  const deletedIdsRef = useRef(new Set<string>());

  useEffect(() => {
    ingredientsRef.current = ingredients;
  }, [ingredients]);

  const showLoaded = useCallback((loadId: number, data: Ingredient[]) => {
    appliedLoadRef.current = loadId;
    setIngredients(data.filter((row) => !deletedIdsRef.current.has(row.id)));
    setHasLoaded(true);
  }, []);

  // Runs once no load is pending: nothing better than the fallback will arrive.
  const settleFallback = useCallback(() => {
    const fallback = fallbackRef.current;
    if (fallback && fallback.loadId > appliedLoadRef.current) {
      const savedSince = savedDuringLoadsRef.current
        .filter((saved) => saved.loadId >= fallback.loadId)
        .map((saved) => saved.rows);
      showLoaded(
        fallback.loadId,
        savedSince.reduce(withSavedRows, fallback.data)
      );
    }
    fallbackRef.current = null;
    savedDuringLoadsRef.current = [];
  }, [showLoaded]);

  // Never turns `loading` on, so that the list stays on screen. The newest load
  // turns it off.
  const refreshIngredients = useCallback(async () => {
    if (!user) {
      return;
    }
    latestLoadRef.current += 1;
    const loadId = latestLoadRef.current;
    pendingLoadsRef.current += 1;
    try {
      const data = await ingredientService.getAll(user.id);
      const mayLackSavedRow = savedDuringLoadsRef.current.some(
        (saved) => saved.loadId >= loadId
      );
      if (!mayLackSavedRow && loadId > appliedLoadRef.current) {
        showLoaded(loadId, data);
      } else if (loadId > (fallbackRef.current?.loadId ?? 0)) {
        fallbackRef.current = { loadId, data };
      }
    } catch (error) {
      failedLoadRef.current = Math.max(failedLoadRef.current, loadId);
      if (loadId === latestLoadRef.current) {
        logError(
          new Error("Could not load your pantry. Please try again.", {
            cause: error,
          }),
          "PantryContext.loadIngredients"
        );
      }
    } finally {
      pendingLoadsRef.current -= 1;
      revisionRef.current += 1;
      if (pendingLoadsRef.current === 0) {
        settleFallback();
      }
      if (loadId === latestLoadRef.current) {
        setLoading(false);
      }
    }
  }, [user, showLoaded, settleFallback]);

  const loadIngredients = useCallback(async () => {
    if (!user) {
      return;
    }
    setLoading(true);
    await refreshIngredients();
  }, [user, refreshIngredients]);

  /**
   * Shows rows that the server just returned. `revisionBefore` is the revision
   * at the moment the write was sent: if it has changed since, the list may hold
   * something newer than this response, and only a reload can tell.
   */
  const applySavedRows = useCallback(
    (saved: Ingredient[], revisionBefore: number) => {
      const isLoading = pendingLoadsRef.current > 0;
      const mustReload =
        isLoading ||
        revisionRef.current !== revisionBefore ||
        failedLoadRef.current > appliedLoadRef.current;
      revisionRef.current += 1;
      const rows = saved.filter((row) => !deletedIdsRef.current.has(row.id));
      setIngredients((current) => withSavedRows(current, rows));
      if (isLoading) {
        savedDuringLoadsRef.current.push({
          loadId: latestLoadRef.current,
          rows,
        });
      }
      if (mustReload) {
        refreshIngredients();
      }
    },
    [refreshIngredients]
  );

  const applySavedIngredient = useCallback(
    (saved: Ingredient) => applySavedRows([saved], revisionRef.current),
    [applySavedRows]
  );

  // Recognises the live events of our own writes. When in doubt: false, reload.
  const isAlreadyShown = useCallback((change: RowChange) => {
    if (
      pendingLoadsRef.current > 0 ||
      failedLoadRef.current > appliedLoadRef.current
    ) {
      return false;
    }
    if (change.eventType === "DELETE") {
      return deletedIdsRef.current.has(change.old.id ?? "");
    }
    // Every write gets a new updated_at. Compare for equality only: it is set
    // when a write starts, so the later write can have the earlier time.
    const { id, updated_at } = change.new;
    return ingredientsRef.current.some(
      (item) => item.id === id && item.updated_at === updated_at
    );
  }, []);

  const addIngredient = useCallback(
    async (ingredient: NewRow<Ingredient>) => {
      if (!user) {
        return;
      }
      const revision = revisionRef.current;
      const saved = await ingredientService.create(ingredient);
      applySavedRows([saved], revision);
    },
    [user, applySavedRows]
  );

  const addIngredients = useCallback(
    async (ingredientsToCreate: NewRow<Ingredient>[]) => {
      if (!user || ingredientsToCreate.length === 0) {
        return;
      }
      // All or nothing: a failure means that none of the ingredients were saved.
      const revision = revisionRef.current;
      const saved = await ingredientService.createMany(ingredientsToCreate);
      applySavedRows(saved, revision);
    },
    [user, applySavedRows]
  );

  const updateIngredient = useCallback(
    async (id: string, updates: Partial<Ingredient>) => {
      if (!user) {
        return;
      }
      const revision = revisionRef.current;
      const saved = await ingredientService.update(id, updates);
      applySavedRows([saved], revision);
    },
    [user, applySavedRows]
  );

  const applyDeletedIngredient = useCallback(
    (id: string) => {
      deletedIdsRef.current.add(id);
      setIngredients((current) => current.filter((item) => item.id !== id));
      if (failedLoadRef.current > appliedLoadRef.current) {
        refreshIngredients();
      }
    },
    [refreshIngredients]
  );

  const deleteIngredient = useCallback(
    async (id: string) => {
      if (!user) {
        return;
      }
      await ingredientService.delete(id);
      applyDeletedIngredient(id);
    },
    [user, applyDeletedIngredient]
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
    isAlreadyShown,
  });

  const contextValue = useMemo(
    () => ({
      ingredients,
      loading,
      hasLoaded,
      loadIngredients,
      applyDeletedIngredient,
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
      applyDeletedIngredient,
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
