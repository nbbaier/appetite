import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";

const SCROLL_EDGE = 56;
const MAX_SCROLL_PER_FRAME = 14;
const HOLD_MS = 350;
const MAX_HOLD_MOVEMENT = 8;
const SCROLLABLE = /auto|scroll/;

interface DragState {
  from: number;
  offset: number;
  to: number;
}

interface Gesture {
  frame: number;
  from: number;
  items: { bottom: number; middle: number; top: number }[];
  pointerId: number;
  pointerY: number;
  scroller: Element;
  startScroll: number;
  startY: number;
}

function findScroller(element: Element): Element {
  let parent = element.parentElement;
  while (parent) {
    if (SCROLLABLE.test(getComputedStyle(parent).overflowY)) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return document.documentElement;
}

/** How far the item is dragged, kept within the list, and where it would land. */
function locate({
  from,
  items,
  pointerY,
  scroller,
  startScroll,
  startY,
}: Gesture): DragState & { pulled: number } {
  const { bottom, top } = items[from];
  const pulled = pointerY - startY + scroller.scrollTop - startScroll;
  const offset = Math.min(
    Math.max(pulled, items[0].top - top),
    (items.at(-1)?.bottom ?? bottom) - bottom
  );
  let to = from;
  // Only in the direction of the drag: a tall item also reaches past the middle
  // of items on its other side.
  if (offset < 0) {
    while (to > 0 && top + offset < items[to - 1].middle) {
      to -= 1;
    }
  } else {
    while (to < items.length - 1 && bottom + offset > items[to + 1].middle) {
      to += 1;
    }
  }
  return { from, offset, pulled, to };
}

/** Faster the closer the pointer is to the edge. Negative is up. */
function getScrollStep({ pointerY, scroller }: Gesture): number {
  const isPage = scroller === document.documentElement;
  const edges = scroller.getBoundingClientRect();
  const top = isPage ? 0 : edges.top;
  const bottom = isPage ? window.innerHeight : edges.bottom;
  const past =
    Math.min(pointerY - top - SCROLL_EDGE, 0) +
    Math.max(pointerY - bottom + SCROLL_EDGE, 0);
  const share = Math.min(Math.max(past / SCROLL_EDGE, -1), 1);
  return Math.round(share * MAX_SCROLL_PER_FRAME);
}

interface Hold {
  pointerId: number;
  timer: number;
  x: number;
  y: number;
}

/**
 * Reorders the children of a list by dragging: with a mouse by the handle in
 * each, with a finger by holding it anywhere but on a button or a field that is
 * being edited. A finger that moves before that scrolls. The list keeps its order until the drop: the items are
 * only shifted. Keyboard users need another way, such as move buttons.
 *
 * `items` must change whenever the order does: that ends a drag in progress.
 */
export function useDragToReorder(
  listRef: React.RefObject<HTMLElement | null>,
  items: unknown,
  onDrop: (from: number, to: number) => void
) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const holdRef = useRef<Hold | null>(null);
  // The space the dragged item leaves, including the gap to the next one
  const [draggedSpace, setDraggedSpace] = useState(0);

  const endHold = useCallback(() => {
    clearTimeout(holdRef.current?.timer);
    holdRef.current = null;
  }, []);

  const endDrag = useCallback(() => {
    endHold();
    if (gestureRef.current) {
      cancelAnimationFrame(gestureRef.current.frame);
      gestureRef.current = null;
    }
    setDrag(null);
  }, [endHold]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the positions are those of the previous items
  useEffect(() => endDrag, [items, endDrag]);

  // The browser asks whether a touch may scroll when it first moves, so this has
  // to be in place before the drag. React only adds passive touch listeners.
  useEffect(() => {
    const list = listRef.current;
    const keepFromScrolling = (event: TouchEvent) => {
      if (gestureRef.current && event.cancelable) {
        event.preventDefault();
      }
    };
    // Android opens a menu when something is held.
    const keepMenuClosed = (event: Event) => {
      if (gestureRef.current || holdRef.current) {
        event.preventDefault();
      }
    };
    list?.addEventListener("touchmove", keepFromScrolling, { passive: false });
    list?.addEventListener("contextmenu", keepMenuClosed);
    return () => {
      list?.removeEventListener("touchmove", keepFromScrolling);
      list?.removeEventListener("contextmenu", keepMenuClosed);
    };
  }, [listRef]);

  const isDragging = drag !== null;
  useEffect(() => {
    if (!isDragging) {
      return;
    }
    // On the window, so that Escape ends the drag and not also the popup.
    const cancelOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        endDrag();
      }
    };
    window.addEventListener("keydown", cancelOnEscape, true);
    return () => window.removeEventListener("keydown", cancelOnEscape, true);
  }, [isDragging, endDrag]);

  const followPointer = () => {
    const gesture = gestureRef.current;
    if (!gesture) {
      return;
    }
    const { from, offset, pulled, to } = locate(gesture);
    setDrag((current) =>
      current?.offset === offset && current.to === to
        ? current
        : { from, offset, to }
    );
    const step = getScrollStep(gesture);
    // No further once the item is at that end of the list
    if ((step < 0 && pulled >= offset) || (step > 0 && pulled <= offset)) {
      gesture.scroller.scrollTop += step;
    }
    gesture.frame = requestAnimationFrame(followPointer);
  };

  const startDrag = (from: number, pointerId: number, clientY: number) => {
    const list = listRef.current;
    if (!list || gestureRef.current) {
      return;
    }
    const measured = Array.from(list.children, (child) => {
      const { bottom, top } = child.getBoundingClientRect();
      return { bottom, middle: (top + bottom) / 2, top };
    });
    const gap = measured.length > 1 ? measured[1].top - measured[0].bottom : 0;
    setDraggedSpace(measured[from].bottom - measured[from].top + gap);
    const scroller = findScroller(list);
    gestureRef.current = {
      frame: requestAnimationFrame(followPointer),
      from,
      items: measured,
      pointerId,
      pointerY: clientY,
      scroller,
      startScroll: scroller.scrollTop,
      startY: clientY,
    };
    setDrag({ from, offset: 0, to: from });
  };

  const getItemStyle = (index: number): React.CSSProperties | undefined => {
    if (!drag) {
      return;
    }
    const { from, offset, to } = drag;
    if (index === from) {
      return { transform: `translateY(${offset}px)` };
    }
    let shift = 0;
    if (index > from && index <= to) {
      shift = -draggedSpace;
    } else if (index < from && index >= to) {
      shift = draggedSpace;
    }
    return { transform: `translateY(${shift}px)` };
  };

  const getHandleProps = (index: number) => ({
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType === "mouse" && event.button === 0) {
        // Touches are captured by the browser itself.
        event.currentTarget.setPointerCapture(event.pointerId);
        startDrag(index, event.pointerId, event.clientY);
      }
    },
  });

  const getItemProps = (index: number) => ({
    onLostPointerCapture: (event: React.PointerEvent) => {
      if (gestureRef.current?.pointerId === event.pointerId) {
        endDrag();
      }
    },
    onPointerCancel: endHold,
    onPointerDown: (event: React.PointerEvent) => {
      endHold();
      const { clientX, clientY, pointerId, pointerType, target } = event;
      const isBusy =
        target instanceof Element &&
        (target.closest("button") || target === document.activeElement);
      if (pointerType !== "mouse" && !isBusy) {
        holdRef.current = {
          pointerId,
          timer: window.setTimeout(() => {
            holdRef.current = null;
            startDrag(index, pointerId, clientY);
          }, HOLD_MS),
          x: clientX,
          y: clientY,
        };
      }
    },
    onPointerMove: ({ clientX, clientY, pointerId }: React.PointerEvent) => {
      const hold = holdRef.current;
      if (
        hold?.pointerId === pointerId &&
        Math.hypot(clientX - hold.x, clientY - hold.y) > MAX_HOLD_MOVEMENT
      ) {
        endHold();
      }
      if (gestureRef.current?.pointerId === pointerId) {
        gestureRef.current.pointerY = clientY;
      }
    },
    onPointerUp: ({ clientY, pointerId }: React.PointerEvent) => {
      endHold();
      const gesture = gestureRef.current;
      if (gesture?.pointerId !== pointerId) {
        return;
      }
      gesture.pointerY = clientY;
      const { from, to } = locate(gesture);
      endDrag();
      if (to !== from) {
        onDrop(from, to);
      }
    },
    style: getItemStyle(index),
  });

  return {
    draggedIndex: drag?.from ?? null,
    getHandleProps,
    getItemProps,
  };
}
