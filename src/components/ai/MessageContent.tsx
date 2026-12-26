import { lazy, Suspense } from "react";
import type { Message } from "./AIChat";

export const WELCOME_MESSAGE_ID = "welcome";
const Markdown = lazy(() => import("react-markdown"));

interface MessageContentProps {
  message: Pick<Message, "content" | "id" | "type">;
}

export function MessageContent({ message }: MessageContentProps) {
  const { content, id, type } = message;
  if (type === "user" || id === WELCOME_MESSAGE_ID) {
    return (
      <p className="whitespace-pre-wrap text-sm leading-relaxed">{content}</p>
    );
  }

  return (
    <div className="whitespace-pre-wrap text-sm leading-relaxed">
      <Suspense fallback={content}>
        <Markdown>{content}</Markdown>
      </Suspense>
    </div>
  );
}
