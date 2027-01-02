import { useCallback, useState } from "react";

/**
 * Ids for rows that a form is about to add. When the answer to a save is lost,
 * nobody knows whether the row was saved. Saving again with the same id then
 * replaces that row, where a new id would add it twice.
 *
 * `draft` identifies what is being added, such as whether the form is open: the
 * ids are new whenever it changes. Pass a `key` for each row if there are more.
 */
export function useDraftIds(draft: unknown): (key?: string) => string {
  const [current, setCurrent] = useState(() => ({
    draft,
    ids: new Map<string, string>(),
  }));
  if (current.draft !== draft) {
    setCurrent({ draft, ids: new Map() });
  }
  const { ids } = current;
  return useCallback(
    (key = "") => {
      const id = ids.get(key) ?? crypto.randomUUID();
      ids.set(key, id);
      return id;
    },
    [ids]
  );
}
