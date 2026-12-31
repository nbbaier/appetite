import { type RefObject, useCallback, useEffect, useRef } from "react";

const VIEWPORT_SELECTOR = "[data-radix-scroll-area-viewport]";
// Close enough to the end to count as reading the latest message.
const BOTTOM_TOLERANCE_PX = 48;

/**
 * Keeps a ScrollArea at its end while content is added or grows, unless the
 * user has scrolled up. Returns a function that goes back to the end.
 */
export function useStickToBottom(scrollAreaRef: RefObject<HTMLElement | null>) {
  const isStuckRef = useRef(true);

  const scrollToBottom = useCallback(() => {
    isStuckRef.current = true;
    const viewport = scrollAreaRef.current?.querySelector(VIEWPORT_SELECTOR);
    if (viewport) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }, [scrollAreaRef]);

  useEffect(() => {
    const viewport = scrollAreaRef.current?.querySelector(VIEWPORT_SELECTOR);
    if (!viewport?.firstElementChild) {
      return;
    }

    let previousTop = viewport.scrollTop;
    const handleScroll = () => {
      const { clientHeight, scrollHeight, scrollTop } = viewport;
      const isAtBottom =
        scrollHeight - scrollTop - clientHeight <= BOTTOM_TOLERANCE_PX;
      // Content can grow before the event for our own scroll arrives, so being
      // away from the end only counts as leaving it when moving up.
      const movedUp = scrollTop < previousTop;
      isStuckRef.current = isAtBottom || (isStuckRef.current && !movedUp);
      previousTop = scrollTop;
    };

    const observer = new ResizeObserver(() => {
      if (isStuckRef.current) {
        viewport.scrollTop = viewport.scrollHeight;
      }
    });
    observer.observe(viewport.firstElementChild);
    observer.observe(viewport);
    viewport.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", handleScroll);
    };
  }, [scrollAreaRef]);

  return scrollToBottom;
}
