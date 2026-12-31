import { Pencil, Trash } from "lucide-react";
import { type Dispatch, memo, type SetStateAction } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { useChatDispatch } from "../../contexts/ChatContext";
import { useNotification } from "../../contexts/NotificationContext";
import { conversationService } from "../../lib/database";
import { handleApiError } from "../../lib/errorUtils";
import type { Conversation } from "../../types";
import { Button } from "../ui/button";
import type { APIError } from "./AIChat";

interface ConversationBarProps {
  activeConversationId: string | null;
  conversations: Conversation[];
  setConversations: Dispatch<SetStateAction<Conversation[]>>;
  setError: Dispatch<SetStateAction<APIError | null>>;
}

// Takes the active id as a prop instead of calling useChat, which would
// re-render the whole list on every message.
export const ConversationBar = memo(function ConversationBar({
  activeConversationId,
  conversations,
  setConversations,
  setError,
}: ConversationBarProps) {
  const { user } = useAuth();
  const dispatch = useChatDispatch();
  const { notify } = useNotification();

  return (
    <div className="flex items-center gap-2 overflow-x-auto border-border border-b bg-white px-4 py-2">
      <Button
        className="shrink-0"
        onClick={async () => {
          if (!user) {
            return;
          }
          try {
            const newConv = await conversationService.create(user.id, null);
            setConversations((prev) => [newConv, ...prev]);
            dispatch({ type: "SET_CONVERSATION", payload: newConv.id });
            dispatch({ type: "SET_MESSAGES", payload: [] });
          } catch (err) {
            setError({
              code: "conversation_create_error",
              message: handleApiError(err),
            });
            notify(handleApiError(err), { type: "error" });
          }
        }}
        variant="outline"
      >
        + New Conversation
      </Button>
      <div className="flex gap-2 overflow-x-auto">
        {conversations.map((conv: Conversation, idx: number) => (
          <div className="group relative flex items-center" key={conv.id}>
            <Button
              className={`shrink-0 ${conv.id === activeConversationId ? "font-bold" : ""}`}
              onClick={() =>
                dispatch({ type: "SET_CONVERSATION", payload: conv.id })
              }
              variant={conv.id === activeConversationId ? "default" : "outline"}
            >
              {conv.title || "Untitled"}
              <span className="ml-2 text-gray-400 text-xs">
                {new Date(conv.updated_at).toLocaleDateString()}
              </span>
            </Button>
            <button
              className="absolute top-1/2 right-10 -translate-y-1/2 p-1 opacity-0 transition-opacity group-hover:opacity-100"
              onClick={async (e) => {
                e.stopPropagation();
                // biome-ignore lint/suspicious/noAlert: native prompt is intentional; TODO replace with an input modal
                const newTitle = window.prompt(
                  "Rename conversation",
                  conv.title || "Untitled"
                );
                if (newTitle !== null && newTitle.trim() !== "") {
                  try {
                    await conversationService.updateTitle(
                      conv.id,
                      newTitle.trim()
                    );
                    setConversations((prev) =>
                      prev.map((c, i) =>
                        i === idx ? { ...c, title: newTitle.trim() } : c
                      )
                    );
                  } catch (err) {
                    setError({
                      code: "conversation_rename_error",
                      message: handleApiError(err),
                    });
                    notify(handleApiError(err), { type: "error" });
                  }
                }
              }}
              tabIndex={0}
              type="button"
            >
              <Pencil className="h-4 w-4 text-gray-400 hover:text-blue-500" />
            </button>
            <button
              className="absolute top-1/2 right-2 -translate-y-1/2 p-1 opacity-0 transition-opacity group-hover:opacity-100"
              // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: TODO refactor; tracked separately
              onClick={async (e) => {
                e.stopPropagation();
                // biome-ignore lint/suspicious/noAlert: native confirm is intentional; TODO replace with a confirm dialog
                if (window.confirm("Delete this conversation?")) {
                  try {
                    await conversationService.delete(conv.id);
                    setConversations((prev) =>
                      prev.filter((c) => c.id !== conv.id)
                    );
                    if (activeConversationId === conv.id) {
                      const next = conversations.find((c) => c.id !== conv.id);
                      if (next) {
                        dispatch({
                          type: "SET_CONVERSATION",
                          payload: next.id,
                        });
                      } else if (user) {
                        try {
                          const newConv = await conversationService.create(
                            user.id,
                            null
                          );
                          setConversations([newConv]);
                          dispatch({
                            type: "SET_CONVERSATION",
                            payload: newConv.id,
                          });
                          dispatch({ type: "SET_MESSAGES", payload: [] });
                        } catch (err) {
                          setError({
                            code: "conversation_create_error",
                            message: handleApiError(err),
                          });
                          notify(handleApiError(err), { type: "error" });
                        }
                      }
                    }
                  } catch (err) {
                    setError({
                      code: "conversation_delete_error",
                      message: handleApiError(err),
                    });
                    notify(handleApiError(err), { type: "error" });
                  }
                }
              }}
              tabIndex={0}
              type="button"
            >
              <Trash className="h-4 w-4 text-gray-400 hover:text-red-500" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
});
