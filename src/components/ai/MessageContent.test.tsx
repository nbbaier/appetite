import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MessageContent, WELCOME_MESSAGE_ID } from "./MessageContent";

const loadMarkdown = vi.hoisted(() => vi.fn());
vi.mock("react-markdown", async (importOriginal) => {
  loadMarkdown();
  return await importOriginal<typeof import("react-markdown")>();
});

it("loads Markdown only when an assistant reply needs it", async () => {
  const content = "**Dinner**";
  const { rerender } = render(
    <MessageContent message={{ id: WELCOME_MESSAGE_ID, type: "ai", content }} />
  );
  expect(screen.getByText(content).tagName).toBe("P");

  rerender(
    <MessageContent message={{ id: "question", type: "user", content }} />
  );
  expect(screen.getByText(content).tagName).toBe("P");
  expect(loadMarkdown).not.toHaveBeenCalled();

  rerender(<MessageContent message={{ id: "reply", type: "ai", content }} />);
  expect(screen.getByText(content)).toBeTruthy();
  expect((await screen.findByText("Dinner")).tagName).toBe("STRONG");
  expect(loadMarkdown).toHaveBeenCalledOnce();
});
