import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import debounce from "lodash.debounce";
import { useEffect } from "react";
import { supabase } from "../lib/supabase";

const QUIET_MS = 300;
const MAX_WAIT_MS = 2000;

/** Deletes only carry the id of the row. */
export type RowChange = RealtimePostgresChangesPayload<{
  id: string;
  updated_at: string;
}>;

interface TableChangesOptions {
  /** Column that `value` is matched against. */
  column: string;
  /**
   * Says whether the screen already shows this change, for example because this
   * device made it. `onChange` is skipped if that holds for every changed row.
   * Asked once per row, about its last change. Must be stable.
   */
  isAlreadyShown?: (change: RowChange) => boolean;
  /** Must be stable: the subscription restarts when it changes. */
  onChange: () => void;
  table: string;
  /** Nothing is watched while this is undefined. */
  value: string | undefined;
}

/**
 * Calls `onChange` when rows of a table change on any device, and after the
 * connection comes back, since changes made while it was down are not replayed.
 * Changes close together cause one call: a bulk insert sends one event per row.
 */
export function useTableChanges({
  column,
  isAlreadyShown,
  onChange,
  table,
  value,
}: TableChangesOptions) {
  useEffect(() => {
    if (!value) {
      return;
    }

    const lastChanges = new Map<string, RowChange>();
    let mustReload = false;
    const notify = debounce(
      () => {
        const hasNews =
          mustReload ||
          [...lastChanges.values()].some((change) => !isAlreadyShown?.(change));
        mustReload = false;
        lastChanges.clear();
        if (hasNews) {
          onChange();
        }
      },
      QUIET_MS,
      { maxWait: MAX_WAIT_MS }
    );
    const recordChange = (change: RowChange) => {
      const row = change?.eventType === "DELETE" ? change.old : change?.new;
      if (isAlreadyShown && row?.id) {
        lastChanges.set(row.id, change);
      } else {
        mustReload = true;
      }
      notify();
    };
    let hasSubscribed = false;
    const channel = supabase
      .channel(`${table}-changes-${value}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          filter: `${column}=eq.${value}`,
        },
        recordChange
      )
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") {
          return;
        }
        if (hasSubscribed) {
          mustReload = true;
          notify();
        }
        hasSubscribed = true;
      });

    return () => {
      notify.cancel();
      channel.unsubscribe();
    };
  }, [column, isAlreadyShown, onChange, table, value]);
}
