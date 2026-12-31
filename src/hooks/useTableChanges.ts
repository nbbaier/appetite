import debounce from "lodash.debounce";
import { useEffect } from "react";
import { supabase } from "../lib/supabase";

const QUIET_MS = 300;
const MAX_WAIT_MS = 2000;

interface TableChangesOptions {
  /** Column that `value` is matched against. */
  column: string;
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
  onChange,
  table,
  value,
}: TableChangesOptions) {
  useEffect(() => {
    if (!value) {
      return;
    }

    const notify = debounce(onChange, QUIET_MS, { maxWait: MAX_WAIT_MS });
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
        () => notify()
      )
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") {
          return;
        }
        if (hasSubscribed) {
          notify();
        }
        hasSubscribed = true;
      });

    return () => {
      notify.cancel();
      channel.unsubscribe();
    };
  }, [column, onChange, table, value]);
}
