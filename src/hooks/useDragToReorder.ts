import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";

const SCROLL_EDGE = 56;
const MAX_SCROLL_PER_FRAME = 14;
const SCROLLABLE = /auto|scroll/;

interface DragState {
  from: number;
  offset: number;
  to: number;
}

interface Gesture {
  frame: number;
  from: number;
  handle: HTMLElement;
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

/**
 * Reorders the children of a list by dragging a handle in each, with a mouse or
 * a finger. The list keeps its order until the drop: `getItemStyle` only shifts
 * the items. Keyboard users need another way, such as move buttons.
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
  // The space the dragged item leaves, including the gap to the next one
  const [draggedSpace, setDraggedSpace] = useState(0);

  const endDrag = useCallback(() => {
    const gesture = gestureRef.current;
    if (gesture) {
      gestureRef.current = null;
      cancelAnimationFrame(gesture.frame);
      if (gesture.handle.hasPointerCapture(gesture.pointerId)) {
        gesture.handle.releasePointerCapture(gesture.pointerId);
      }
    }
    setDrag(null);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the positions are those of the previous items
  useEffect(() => endDrag, [items, endDrag]);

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

  const startDrag = (from: number, event: React.PointerEvent<HTMLElement>) => {
    const list = listRef.current;
    if (!list || gestureRef.current || event.button !== 0) {
      return;
    }
    const handle = event.currentTarget;
    const measured = Array.from(list.children, (child) => {
      const { bottom, top } = child.getBoundingClientRect();
      return { bottom, middle: (top + bottom) / 2, top };
    });
    const gap = measured.length > 1 ? measured[1].top - measured[0].bottom : 0;
    setDraggedSpace(measured[from].bottom - measured[from].top + gap);
    const scroller = findScroller(list);
    handle.setPointerCapture(event.pointerId);
    gestureRef.current = {
      frame: requestAnimationFrame(followPointer),
      from,
      handle,
      items: measured,
      pointerId: event.pointerId,
      pointerY: event.clientY,
      scroller,
      startScroll: scroller.scrollTop,
      startY: event.clientY,
    };
    setDrag({ from, offset: 0, to: from });
  };

  const getHandleProps = (index: number) => ({
    onLostPointerCapture: () => {
      if (gestureRef.current) {
        endDrag();
      }
    },
    onPointerDown: (event: React.PointerEvent<HTMLElement>) =>
      startDrag(index, event),
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      if (gestureRef.current?.pointerId === event.pointerId) {
        gestureRef.current.pointerY = event.clientY;
      }
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      const gesture = gestureRef.current;
      if (gesture?.pointerId !== event.pointerId) {
        return;
      }
      gesture.pointerY = event.clientY;
      const { from, to } = locate(gesture);
      endDrag();
      if (to !== from) {
        onDrop(from, to);
      }
    },
  });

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

  return {
    draggedIndex: drag?.from ?? null,
    getHandleProps,
    getItemStyle,
  };
}
