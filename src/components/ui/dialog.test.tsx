import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AutocompleteInput } from "./AutocompleteInput";
import { Dialog, DialogClose, DialogTitle } from "./dialog";

const HISTORY: string[] = [];
const onClose = vi.fn();
const confirm = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("confirm", confirm);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function Popup(props: Partial<ComponentProps<typeof Dialog>>) {
  return (
    <Dialog aria-describedby={undefined} onClose={onClose} {...props}>
      <DialogTitle>Popup</DialogTitle>
      {props.children ?? <p>Some text</p>}
      <DialogClose>Cancel</DialogClose>
    </Dialog>
  );
}

const overlay = () => screen.getByRole("dialog").parentElement as HTMLElement;
const pressEscape = (init?: KeyboardEventInit) =>
  fireEvent.keyDown(document.activeElement ?? document, {
    key: "Escape",
    ...init,
  });
const clickOutside = () => {
  fireEvent.pointerDown(overlay());
  fireEvent.click(overlay());
};
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

const WAYS_TO_CLOSE: [string, () => void][] = [
  ["Escape", () => pressEscape()],
  ["a click outside", clickOutside],
  ["the X", () => press("Close")],
  ["a cancel button", () => press("Cancel")],
];

it.each(WAYS_TO_CLOSE)("closes on %s", (_way, close) => {
  render(<Popup />);
  expect(screen.getByRole("dialog", { name: "Popup" })).toBeTruthy();
  close();
  expect(onClose).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
});

it.each(WAYS_TO_CLOSE)(
  "asks once about unsaved changes on %s",
  (_way, close) => {
    render(<Popup discardQuestion="Discard?" />);
    confirm.mockReturnValueOnce(false);
    close();
    expect(onClose).not.toHaveBeenCalled();
    confirm.mockReturnValueOnce(true);
    close();
    expect(onClose).toHaveBeenCalledOnce();
    expect(confirm.mock.calls).toEqual([["Discard?"], ["Discard?"]]);
  }
);

it.each(WAYS_TO_CLOSE)("stays open while saving on %s", (_way, close) => {
  render(<Popup busy discardQuestion="Discard?" />);
  close();
  expect(onClose).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
});

it("stays open when a press starts inside, and on a toast", () => {
  render(
    <>
      <div>Toast</div>
      <Popup />
    </>
  );
  // The browser sends the click to what contains both ends of the press.
  fireEvent.pointerDown(screen.getByText("Some text"));
  fireEvent.click(overlay());
  fireEvent.pointerDown(screen.getByText("Toast"));
  fireEvent.click(screen.getByText("Toast"));
  expect(onClose).not.toHaveBeenCalled();
});

it("ignores Escape that is held down or cancels typed characters", () => {
  render(<Popup />);
  pressEscape({ repeat: true });
  pressEscape({ isComposing: true });
  expect(onClose).not.toHaveBeenCalled();
});

it("lets an open suggestion list take Escape first", () => {
  render(
    <Popup>
      <AutocompleteInput onChange={vi.fn()} userHistory={HISTORY} value="Tom" />
    </Popup>
  );
  const input = screen.getByRole("textbox");
  input.focus();
  expect(screen.getByText("Tomato")).toBeTruthy();
  pressEscape();
  expect(screen.queryByText("Tomato")).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  pressEscape();
  expect(onClose).toHaveBeenCalledOnce();
});

it("takes the focus, also past an autoFocus, and gives it back", async () => {
  function Page() {
    const [isOpen, setIsOpen] = useState(false);
    return (
      <>
        <button onClick={() => setIsOpen(true)} type="button">
          Open
        </button>
        {isOpen && (
          <Popup onClose={() => setIsOpen(false)}>
            <input aria-label="Name" autoFocus />
          </Popup>
        )}
      </>
    );
  }
  render(<Page />);
  const opener = screen.getByRole("button", { name: "Open" });
  opener.focus();
  fireEvent.click(opener);
  expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  pressEscape();
  await waitFor(() => expect(document.activeElement).toBe(opener));
});

it("stays above an on-screen keyboard", () => {
  const viewport = Object.assign(new EventTarget(), {
    height: 800,
    offsetTop: 0,
    scale: 1,
  });
  vi.stubGlobal("visualViewport", viewport);
  const height = vi
    .spyOn(document.documentElement, "clientHeight", "get")
    .mockReturnValue(800);
  const addListener = vi.spyOn(viewport, "addEventListener");
  const removeListener = vi.spyOn(viewport, "removeEventListener");
  const scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  const { unmount } = render(<Popup />);
  expect(overlay().style.height).toBe("");

  Object.assign(viewport, { height: 450, offsetTop: 30 });
  viewport.dispatchEvent(new Event("resize"));
  expect(overlay().style.height).toBe("450px");
  expect(overlay().style.top).toBe("30px");
  expect(scrollIntoView).toHaveBeenCalledOnce();

  // Zooming in is not a keyboard.
  Object.assign(viewport, { height: 400, offsetTop: 0, scale: 2 });
  viewport.dispatchEvent(new Event("resize"));
  expect(overlay().style.height).toBe("");
  expect(overlay().style.top).toBe("");

  unmount();
  expect(addListener).toHaveBeenCalled();
  expect(removeListener).toHaveBeenCalledTimes(addListener.mock.calls.length);
  height.mockRestore();
});
