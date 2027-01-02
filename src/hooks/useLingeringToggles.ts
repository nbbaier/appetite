import { useCallback, useEffect, useRef, useState } from "react";

const LINGER_MS = 900;
const LEAVE_MS = 200;

interface Lingering {
  isLeaving: boolean;
  /** By item, the section it is still shown in. */
  sections: ReadonlyMap<string, boolean>;
}

const NONE: Lingering = { isLeaving: false, sections: new Map() };

/**
 * Keeps ticked items where they are until the user pauses. That leaves time to
 * see the tick, and nothing moves under a finger that is about to tap the next.
 */
export function useLingeringToggles() {
  const [lingering, setLingering] = useState(NONE);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const linger = useCallback((id: string, section: boolean) => {
    setLingering(({ sections }) => ({
      isLeaving: false,
      sections: sections.has(id)
        ? sections
        : new Map(sections).set(id, section),
    }));
    clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setLingering((current) => ({ ...current, isLeaving: true }));
      timerRef.current = window.setTimeout(() => setLingering(NONE), LEAVE_MS);
    }, LINGER_MS);
  }, []);

  return { ...lingering, linger };
}
