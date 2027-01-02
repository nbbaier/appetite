import type { PantryPurchase } from "./database";

const STORAGE_KEY = "recentPurchases";
const RECENT_MS = 24 * 60 * 60 * 1000;

interface RecentPurchase {
  boughtAt: number;
  purchase: PantryPurchase;
}

function readAll(): Record<string, RecentPurchase> {
  try {
    const stored: Record<string, RecentPurchase> = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "{}"
    );
    return Object.fromEntries(
      Object.entries(stored).filter(
        ([, { boughtAt }]) => Date.now() - boughtAt < RECENT_MS
      )
    );
  } catch {
    return {};
  }
}

function writeAll(purchases: Record<string, RecentPurchase>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(purchases));
  } catch {
    // Storage is full or blocked. Unticking then leaves the pantry as it is.
  }
}

/**
 * What ticking a shopping item added to the pantry, so that unticking it can
 * take that back. Only for a day: later, unticking means that the list is used
 * again, and what was bought last time is still there.
 */
export const recentPurchases = {
  get: (itemId: string): PantryPurchase | undefined =>
    readAll()[itemId]?.purchase,

  save(itemId: string, purchase: PantryPurchase) {
    const all = readAll();
    const boughtAt = all[itemId]?.boughtAt ?? Date.now();
    writeAll({ ...all, [itemId]: { boughtAt, purchase } });
  },

  remove(itemId: string) {
    const { [itemId]: _removed, ...others } = readAll();
    writeAll(others);
  },
};
