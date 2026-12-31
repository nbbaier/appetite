import { Bot } from "lucide-react";
import {
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { Message } from "./AIChat";
import { MessageRow } from "./MessageRow";

export interface StreamingReplyHandle {
  show: (text: string) => void;
}

interface StreamingReplyProps {
  onSuggestion: (text: string) => void;
  ref?: Ref<StreamingReplyHandle>;
}

/**
 * The reply being received: a typing indicator, then the text so far. Owns that
 * text, and draws it at most once per frame, so that streaming re-renders only
 * this row.
 */
export function StreamingReply({ onSuggestion, ref }: StreamingReplyProps) {
  const [message, setMessage] = useState<Message | null>(null);
  const latestTextRef = useRef("");
  const frameRef = useRef(0);

  useImperativeHandle(
    ref,
    () => ({
      show: (text) => {
        latestTextRef.current = text;
        frameRef.current ||= requestAnimationFrame(() => {
          frameRef.current = 0;
          setMessage((previous) => ({
            id: "streaming",
            type: "ai",
            timestamp: previous?.timestamp ?? new Date(),
            content: latestTextRef.current,
          }));
        });
      },
    }),
    []
  );

  useEffect(
    () => () => {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    },
    []
  );

  if (message) {
    return <MessageRow message={message} onSuggestion={onSuggestion} />;
  }
  return (
    <div className="flex justify-start">
      <div className="flex items-start space-x-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500 text-white">
          <Bot className="h-4 w-4" />
        </div>
        <div className="rounded-lg border border-gray-200 bg-white px-4 py-2">
          <div className="flex space-x-1">
            <div className="h-2 w-2 animate-bounce rounded-full bg-gray-400" />
            <div
              className="h-2 w-2 animate-bounce rounded-full bg-gray-400"
              style={{ animationDelay: "0.1s" }}
            />
            <div
              className="h-2 w-2 animate-bounce rounded-full bg-gray-400"
              style={{ animationDelay: "0.2s" }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
