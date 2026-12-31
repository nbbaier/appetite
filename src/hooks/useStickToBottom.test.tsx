import { fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useStickToBottom } from "./useStickToBottom";

const VIEW_HEIGHT = 100;
let notifyResize: () => void = () => undefined;

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      disconnect = vi.fn();
      observe = vi.fn();
      constructor(callback: () => void) {
        notifyResize = callback;
      }
    }
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderScrollArea() {
  let scrollToBottom: () => void = () => undefined;
  function Harness() {
    const ref = useRef<HTMLDivElement>(null);
    scrollToBottom = useStickToBottom(ref);
    return (
      <div ref={ref}>
        <div data-radix-scroll-area-viewport="">
          <div />
        </div>
      </div>
    );
  }
  const { container } = render(<Harness />);
  const viewport = container.querySelector(
    "[data-radix-scroll-area-viewport]"
  ) as HTMLElement;
  let height = VIEW_HEIGHT;
  Object.defineProperties(viewport, {
    clientHeight: { value: VIEW_HEIGHT },
    scrollHeight: { get: () => height },
  });
  return {
    grow: (nextHeight: number, notify = true) => {
      height = nextHeight;
      if (notify) {
        notifyResize();
      }
    },
    scrollTo: (top: number) => {
      viewport.scrollTop = top;
      fireEvent.scroll(viewport);
    },
    scrollToBottom: () => scrollToBottom(),
    viewport,
  };
}

it("follows content that grows", () => {
  const { grow, viewport } = renderScrollArea();
  grow(500);
  expect(viewport.scrollTop).toBe(500);
  grow(900);
  expect(viewport.scrollTop).toBe(900);
});

it("stays put after the user scrolls up, until asked to go back", () => {
  const { grow, scrollTo, scrollToBottom, viewport } = renderScrollArea();
  grow(500);
  scrollTo(400);
  scrollTo(150);
  grow(900);
  expect(viewport.scrollTop).toBe(150);

  scrollToBottom();
  grow(1000);
  expect(viewport.scrollTop).toBe(1000);
});

it("keeps following when content grows before the scroll event arrives", () => {
  const { grow, scrollTo, viewport } = renderScrollArea();
  grow(500);
  grow(1500, false);
  scrollTo(500);
  grow(1600);
  expect(viewport.scrollTop).toBe(1600);
});
