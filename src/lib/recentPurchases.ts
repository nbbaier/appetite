import type { PantryPurchase } from "./database";

const STORAGE_KEY = "recentPurchases";
const RECENT_MS = 24 * 60 * 60 * 1000;

// Long enough for the requests. After that, the page that claimed it is gone.
const CLAIM_MS = 10_000;

interface RecentPurchase {
  boughtAt: number;
  claimedAt?: number;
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
  /**
   * For taking the purchase back. Another tab cannot claim it meanwhile. It stays
   * stored, in case the page is closed before that is done.
   */
  claim(itemId: string): PantryPurchase | undefined {
    const all = readAll();
    const recent = all[itemId];
    if (!recent) {
      return;
    }
    if (Date.now() - (recent.claimedAt ?? 0) < CLAIM_MS) {
      throw new Error("It is being changed already. Try again in a moment.");
    }
    writeAll({ ...all, [itemId]: { ...recent, claimedAt: Date.now() } });
    return recent.purchase;
  },

  /** Stores how far taking it back has come. */
  update(itemId: string, purchase: PantryPurchase, isClaimed: boolean) {
    const all = readAll();
    const recent = all[itemId];
    if (recent) {
      const claimedAt = isClaimed ? recent.claimedAt : undefined;
      writeAll({ ...all, [itemId]: { ...recent, claimedAt, purchase } });
    }
  },

  add(itemId: string, purchase: PantryPurchase) {
    writeAll({ ...readAll(), [itemId]: { boughtAt: Date.now(), purchase } });
  },

  remove(itemId: string) {
    const { [itemId]: _removed, ...others } = readAll();
    writeAll(others);
  },
};
