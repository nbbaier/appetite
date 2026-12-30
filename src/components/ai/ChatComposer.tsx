import { Send } from "lucide-react";
import {
  type KeyboardEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Button } from "../ui/button";

export interface ChatComposerHandle {
  setDraft: (text: string) => void;
}

interface ChatComposerProps {
  disabled: boolean;
  onSend: (text: string) => void;
  ref?: Ref<ChatComposerHandle>;
}

/** Owns the draft so that typing re-renders only the composer, not the chat. */
export function ChatComposer({ disabled, onSend, ref }: ChatComposerProps) {
  const [draft, setDraft] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => ({ setDraft }), []);

  // Auto-resize textarea based on content
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
    }
  }, []);

  const send = () => {
    const text = draft.trim();
    if (text) {
      onSend(text);
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
    // Allow Shift+Enter for new lines (default textarea behavior)
  };

  return (
    <div className="flex space-x-2">
      <textarea
        className="max-h-[120px] min-h-[40px] flex-1 resize-none overflow-hidden rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Ask me about recipes, ingredients, or cooking tips..."
        ref={textareaRef}
        rows={1}
        value={draft}
      />
      <Button
        className="px-4"
        disabled={!draft.trim() || disabled}
        onClick={send}
      >
        <Send className="h-4 w-4" />
      </Button>
    </div>
  );
}
