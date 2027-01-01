import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type * as React from "react";
import { useEffect, useRef, useState } from "react";

import { cn } from "../../lib/utils";

/** Smaller differences are browser toolbars, not an on-screen keyboard. */
const MIN_KEYBOARD_HEIGHT = 100;

interface DialogProps
  extends Omit<
    React.ComponentProps<typeof DialogPrimitive.Content>,
    "onCloseAutoFocus" | "onEscapeKeyDown" | "onInteractOutside"
  > {
  /** True while something is being saved. Nothing closes the popup then. */
  busy?: boolean;
  /** The name of the X. */
  closeLabel?: string;
  /** Set it while there are unsaved changes. It is asked before closing. */
  discardQuestion?: string | false;
  /** Called for Escape, a click outside, the X and every DialogClose. */
  onClose: () => void;
  /** Gets the focus if the element that opened the popup is gone. */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

const supportsOpenSelector = window.CSS?.supports?.("selector(:open)");

/**
 * Lets the browser close an open select. Radix would cancel the key and close the
 * popup instead. Browsers without `:open` close both or hide the key from pages.
 */
function keepEscapeForOpenSelect(event: KeyboardEvent) {
  const isForSelect =
    supportsOpenSelector &&
    event.key === "Escape" &&
    event.target instanceof HTMLSelectElement &&
    event.target.matches(":open");
  if (isForSelect) {
    event.stopPropagation();
  }
}

/** An open suggestion list inside the popup uses Escape to close itself first. */
function isForSuggestions({ target }: KeyboardEvent) {
  return target instanceof Element && target.matches("[data-takes-escape]");
}

/**
 * On phones the keyboard covers the bottom of the page without resizing it. This
 * keeps the popup, and the buttons at its end, in the part that is still visible.
 */
function fitAboveKeyboard(overlay: HTMLElement | null) {
  const viewport = window.visualViewport;
  if (!(overlay && viewport)) {
    return;
  }
  const fit = () => {
    // Not affected by zooming in, which shrinks the viewport as well
    const visibleHeight = viewport.height * viewport.scale;
    const pageHeight = document.documentElement.clientHeight;
    const hasKeyboard = pageHeight - visibleHeight > MIN_KEYBOARD_HEIGHT;
    const height = hasKeyboard ? `${visibleHeight}px` : "";
    const hasNewHeight = overlay.style.height !== height;
    overlay.style.height = height;
    overlay.style.top = hasKeyboard ? `${viewport.offsetTop}px` : "";
    if (hasNewHeight && overlay.contains(document.activeElement)) {
      document.activeElement?.scrollIntoView({ block: "nearest" });
    }
  };
  fit();
  viewport.addEventListener("resize", fit);
  viewport.addEventListener("scroll", fit);
  return () => {
    viewport.removeEventListener("resize", fit);
    viewport.removeEventListener("scroll", fit);
  };
}

/**
 * A popup over a dimmed page. Render it to open it and remove it in `onClose`.
 * Needs a DialogTitle inside. Without a DialogDescription, pass
 * `aria-describedby={undefined}`. Use AlertDialog to confirm something: that one
 * stays open on a click outside.
 */
function Dialog({
  busy = false,
  children,
  className,
  closeLabel = "Close",
  discardQuestion = false,
  onClose,
  returnFocusRef,
  ...props
}: DialogProps) {
  // Read while rendering: an autoFocus inside the popup moves the focus early.
  const [opener] = useState(() => document.activeElement);
  const isPressedOutsideRef = useRef(false);

  // On the window, so that it runs before the listener of Radix on the document
  useEffect(() => {
    window.addEventListener("keydown", keepEscapeForOpenSelect, true);
    return () =>
      window.removeEventListener("keydown", keepEscapeForOpenSelect, true);
  }, []);

  const requestClose = () => {
    if (
      busy ||
      (discardQuestion &&
        // biome-ignore lint/suspicious/noAlert: same native confirm as for deleting a recipe
        !window.confirm(discardQuestion))
    ) {
      return;
    }
    onClose();
  };

  const returnFocus = (event: Event) => {
    event.preventDefault();
    const canUseOpener =
      opener instanceof HTMLElement &&
      opener !== document.body &&
      opener.isConnected;
    const target = canUseOpener ? opener : returnFocusRef?.current;
    target?.focus({ preventScroll: true });
  };

  return (
    <DialogPrimitive.Root onOpenChange={requestClose} open>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 z-modal flex items-center justify-center bg-black/50 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-4"
          // A press that starts in the popup, such as selecting text, is not a
          // click outside. Neither is one on a toast, which is not in here.
          onClick={(event) => {
            if (
              isPressedOutsideRef.current &&
              event.target === event.currentTarget
            ) {
              requestClose();
            }
          }}
          onPointerDown={(event) => {
            isPressedOutsideRef.current = event.target === event.currentTarget;
          }}
          ref={fitAboveKeyboard}
        >
          <DialogPrimitive.Content
            className={cn(
              "relative flex max-h-full w-full flex-col overflow-hidden rounded-lg border bg-card text-card-foreground shadow-lg focus:outline-hidden",
              className
            )}
            {...props}
            onCloseAutoFocus={returnFocus}
            onEscapeKeyDown={(event) => {
              if (
                event.isComposing ||
                event.repeat ||
                isForSuggestions(event)
              ) {
                event.preventDefault();
              }
            }}
            onInteractOutside={(event) => event.preventDefault()}
          >
            <DialogPrimitive.Close
              aria-label={closeLabel}
              className="absolute top-2 right-2 z-dropdown flex size-9 items-center justify-center rounded-full border border-gray-300 bg-white text-gray-900 shadow-sm transition-colors hover:bg-gray-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
              disabled={busy}
            >
              <X aria-hidden="true" className="size-5" />
            </DialogPrimitive.Close>
            {children}
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Closes the popup like the X does, so it also asks about unsaved changes. */
const DialogClose = DialogPrimitive.Close;

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn("font-semibold text-lg leading-tight", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

export { Dialog, DialogClose, DialogDescription, DialogTitle };
