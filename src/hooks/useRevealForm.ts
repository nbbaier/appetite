import { useCallback, useEffect, useRef, useState } from "react";

/**
 * For a form at the top of a page that can be opened from further down. Calling
 * revealForm moves the focus to its first field, which scrolls it into view.
 */
export function useRevealForm() {
  const formRef = useRef<HTMLDivElement>(null);
  const [requests, setRequests] = useState(0);

  // After the render that opens the form
  useEffect(() => {
    if (requests > 0) {
      formRef.current?.querySelector("input")?.focus();
    }
  }, [requests]);

  const revealForm = useCallback(() => setRequests((count) => count + 1), []);
  return { formRef, revealForm };
}
