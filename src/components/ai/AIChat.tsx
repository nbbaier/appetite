import {
  ChefHat,
  Clock,
  Heart,
  Lightbulb,
  Package,
  Utensils,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useAuth } from "../../contexts/AuthContext";
import {
  ChatProvider,
  useChat,
  useChatDispatch,
} from "../../contexts/ChatContext";
import { useNotification } from "../../contexts/NotificationContext";
import {
  EVENT_STREAM_TYPE,
  readChatError,
  requestChatReply,
} from "../../lib/chatReply";
import {
  chatMessageService,
  conversationService,
  ingredientService,
  recipeService,
  userPreferencesService,
} from "../../lib/database";
import { handleApiError } from "../../lib/errorUtils";
import type {
  Conversation,
  Ingredient,
  Recipe,
  UserPreferences,
} from "../../types";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";

import { ChatComposer, type ChatComposerHandle } from "./ChatComposer";
import { ConversationBar } from "./ConversationBar";
import { WELCOME_MESSAGE_ID } from "./MessageContent";
import { MessageRow } from "./MessageRow";
import { StreamingReply, type StreamingReplyHandle } from "./StreamingReply";

export interface Message {
  content: string;
  id: string;
  recipes?: Recipe[];
  suggestions?: string[];
  timestamp: Date;
  type: "user" | "ai";
}

export interface APIError {
  code: string;
  details?: unknown;
  message: string;
  requestId?: string;
}

const QUICK_PROMPTS = [
  {
    icon: ChefHat,
    text: "What can I cook tonight?",
    category: "recipes",
  },
  {
    icon: Package,
    text: "What's expiring soon?",
    category: "pantry",
  },
  {
    icon: Lightbulb,
    text: "Suggest a healthy meal",
    category: "suggestions",
  },
  {
    icon: Clock,
    text: "Quick 15-minute recipes",
    category: "time",
  },
  {
    icon: Heart,
    text: "Comfort food ideas",
    category: "mood",
  },
  {
    icon: Utensils,
    text: "Help me meal prep",
    category: "planning",
  },
];

// Add a mapping for user-friendly error messages
const ERROR_MESSAGES: Record<string, string> = {
  method_not_allowed:
    "The chat service is temporarily unavailable. Please try again later.",
  missing_api_key: "The AI service is not configured. Please contact support.",
  invalid_messages_format:
    "There was a problem with your message. Please try rephrasing it.",
  openai_api_error:
    "The AI service is having trouble responding. Please try again in a moment.",
  no_ai_response: "The AI did not return a response. Please try again.",
  internal_server_error:
    "An unexpected error occurred. Please try again or contact support if the problem persists.",
  http_error:
    "A network error occurred. Please check your connection and try again.",
  api_error: "An error occurred with the AI service. Please try again.",
  reply_interrupted: "The reply was cut off. You can retry your message.",
};

// Saved with the text, so that a partial recipe never looks complete.
const INTERRUPTED_NOTE = "\n\n*(This reply was interrupted.)*";

function suggestFollowUps(reply: string): string[] {
  const text = reply.toLowerCase();
  if (text.includes("recipe") || text.includes("cook")) {
    return [
      "Show me more recipes",
      "What about vegetarian options?",
      "I want something quick",
      "Help me plan meals for the week",
    ];
  }
  if (text.includes("ingredient") || text.includes("pantry")) {
    return [
      "What can I cook with these ingredients?",
      "How should I store these ingredients?",
      "What's a good substitute for this ingredient?",
      "Help me use up leftovers",
    ];
  }
  return [
    "What can I cook tonight?",
    "Suggest a recipe for dinner",
    "Help me meal prep",
    "What's expiring in my pantry?",
  ];
}

const whenAborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve();
    }
    signal.addEventListener("abort", () => resolve(), { once: true });
  });

function AIChat() {
  const { user } = useAuth();
  const chatState = useChat();
  const dispatch = useChatDispatch();
  const { messages, isTyping, activeConversationId } = chatState;

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [_loadingConversations, setLoadingConversations] = useState(false);
  const [_loadingMessages, setLoadingMessages] = useState(false);
  const [userIngredients, setUserIngredients] = useState<Ingredient[]>([]);
  const [_availableRecipes, setAvailableRecipes] = useState<Recipe[]>([]);
  const [userPreferences, setUserPreferences] =
    useState<UserPreferences | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<ChatComposerHandle>(null);
  const streamingReplyRef = useRef<StreamingReplyHandle>(null);
  // Aborted when the user leaves the open conversation or the page.
  const viewRef = useRef(new AbortController());
  // The last write to each conversation. Writes run in order, because the
  // database orders messages by when they were saved.
  const savesRef = useRef(new Map<string, Promise<void>>());
  const [error, setError] = useState<APIError | null>(null);
  const [lastUserMessage, setLastUserMessage] = useState<string | null>(null);
  const { notify } = useNotification();

  const loadUserData = useCallback(async () => {
    if (!user) {
      return;
    }

    try {
      const [ingredients, recipes, preferences] = await Promise.all([
        ingredientService.getAll(user.id),
        recipeService.getAll(),
        userPreferencesService.getPreferences(user.id),
      ]);
      setUserIngredients(ingredients);
      setAvailableRecipes(recipes);
      setUserPreferences(preferences);
    } catch (error) {
      console.error("Error loading user data:", error);
      notify(handleApiError(error), { type: "error" });
    }
  }, [user, notify]);

  const loadConversations = useCallback(async () => {
    if (!user) {
      return;
    }
    setLoadingConversations(true);
    try {
      const convs = await conversationService.getAll(user.id);
      setConversations(convs);
      if (convs.length > 0) {
        dispatch({ type: "SET_CONVERSATION", payload: convs[0].id });
      } else {
        // If no conversations, create one
        try {
          const newConv = await conversationService.create(user.id, null);
          setConversations([newConv]);
          dispatch({ type: "SET_CONVERSATION", payload: newConv.id });
        } catch (err) {
          setError({
            code: "conversation_create_error",
            message: handleApiError(err),
          });
          notify(handleApiError(err), { type: "error" });
        }
      }
    } catch (err) {
      setError({
        code: "conversation_load_error",
        message: handleApiError(err),
      });
      notify(handleApiError(err), { type: "error" });
    } finally {
      setLoadingConversations(false);
    }
  }, [user, dispatch, notify]);

  const loadMessages = useCallback(
    async (conversationId: string) => {
      setLoadingMessages(true);
      try {
        await savesRef.current.get(conversationId);
        const supaMessages = await chatMessageService.getAll(conversationId);
        dispatch({
          type: "SET_MESSAGES",
          conversationId,
          payload: supaMessages.map((msg) => ({
            id: msg.id,
            type: msg.sender,
            content: msg.content,
            timestamp: new Date(msg.timestamp),
            suggestions: msg.suggestions || undefined,
            recipes: msg.recipes || undefined,
          })),
        });
      } catch (err) {
        setError({
          code: "message_load_error",
          message: handleApiError(err),
        });
        notify(handleApiError(err), { type: "error" });
      } finally {
        setLoadingMessages(false);
      }
    },
    [dispatch, notify]
  );

  useEffect(() => {
    if (user) {
      loadUserData();
      loadConversations();
      // Add welcome message
      const welcomeMessage: Message = {
        id: WELCOME_MESSAGE_ID,
        type: "ai",
        content: `Hello! I'm your AI cooking assistant. I can help you discover recipes based on your pantry, suggest meals, and answer cooking questions. What would you like to cook today?`,
        timestamp: new Date(),
        suggestions: [
          "Show me recipes I can make",
          "What's expiring in my pantry?",
          "Suggest a healthy dinner",
          "Help me plan meals for the week",
        ],
      };
      dispatch({ type: "SET_MESSAGES", payload: [welcomeMessage] });
    }
  }, [user, loadUserData, loadConversations, dispatch]);

  useEffect(() => {
    if (activeConversationId) {
      loadMessages(activeConversationId);
    }
  }, [activeConversationId, loadMessages]);

  useEffect(() => {
    viewRef.current = new AbortController();
    return () => viewRef.current.abort();
  }, []);

  useEffect(() => {
    // Opening the first conversation does not leave one.
    if (!activeConversationId) {
      return;
    }
    return () => {
      viewRef.current.abort();
      viewRef.current = new AbortController();
    };
  }, [activeConversationId]);

  useEffect(() => {
    // Scroll to bottom when new messages are added
    if (scrollAreaRef.current) {
      const scrollElement = scrollAreaRef.current.querySelector(
        "[data-radix-scroll-area-viewport]"
      );
      if (scrollElement) {
        scrollElement.scrollTop = scrollElement.scrollHeight;
      }
    }
  }, []);

  const requestReply = (
    userMessage: string,
    view: AbortSignal,
    onText: (text: string) => void
  ): Promise<string> => {
    const send = async (signal: AbortSignal): Promise<Response> => {
      const conversationMessages = messages
        .filter((msg) => msg.type !== "ai" || !msg.suggestions)
        .map((msg) => ({
          role:
            msg.type === "user" ? ("user" as const) : ("assistant" as const),
          content: msg.content,
        }));
      conversationMessages.push({
        role: "user" as const,
        content: userMessage,
      });
      const ingredientNames = userIngredients.map((ing) => ing.name);
      const userContext = {
        userIngredients: ingredientNames,
        userPreferences: userPreferences
          ? {
              dietary_restrictions: userPreferences.dietary_restrictions,
              allergies: userPreferences.allergies,
              cooking_skill_level: userPreferences.cooking_skill_level,
            }
          : undefined,
      };
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`,
        {
          method: "POST",
          headers: {
            Accept: `${EVENT_STREAM_TYPE}, application/json`,
            Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messages: conversationMessages,
            ...userContext,
          }),
          signal,
        }
      );
      if (!response.ok) {
        throw await readChatError(response);
      }
      return response;
    };
    return requestChatReply({ onText, send, signal: view });
  };

  const reportError = (code: string, err: unknown) => {
    setError({ code, message: handleApiError(err) });
    notify(ERROR_MESSAGES[code] ?? handleApiError(err), { type: "error" });
  };

  const save = (
    conversationId: string | null,
    write: (conversationId: string) => Promise<unknown>
  ) => {
    if (!conversationId) {
      return;
    }
    const previous = savesRef.current.get(conversationId);
    savesRef.current.set(
      conversationId,
      (async () => {
        await previous;
        try {
          await write(conversationId);
        } catch (err) {
          reportError("message_create_error", err);
        }
      })()
    );
  };

  const findRecipeCards = async (
    reply: string,
    view: AbortSignal
  ): Promise<Recipe[]> => {
    if (
      !reply.toLowerCase().includes("recipe") ||
      userIngredients.length === 0
    ) {
      return [];
    }
    try {
      const canCook = await Promise.race([
        recipeService.getCanCook(userIngredients.map((ing) => ing.name)),
        // Save without cards rather than wait once nobody is looking.
        whenAborted(view),
      ]);
      return canCook?.slice(0, 2) ?? [];
    } catch (err) {
      console.error("Error loading recipe cards:", err);
      notify(handleApiError(err), { type: "error" });
      return [];
    }
  };

  const addMessage = (
    conversationId: string | null,
    message: Pick<Message, "content" | "type"> & Partial<Message>
  ) => {
    const id = crypto.randomUUID();
    dispatch({
      type: "ADD_MESSAGE",
      conversationId,
      payload: { id, timestamp: new Date(), ...message },
    });
    return id;
  };

  const finishReply = (
    conversationId: string | null,
    view: AbortSignal,
    content: string
  ) => {
    const suggestions = suggestFollowUps(content);
    const id = addMessage(conversationId, { type: "ai", content, suggestions });
    const cards = findRecipeCards(content, view).then((recipes) => {
      if (recipes.length > 0) {
        dispatch({ type: "SET_RECIPES", payload: { id, recipes } });
      }
      return recipes;
    });
    save(conversationId, async (savedIn) =>
      chatMessageService.create(
        savedIn,
        "ai",
        content,
        suggestions,
        await cards
      )
    );
  };

  const failReply = (
    conversationId: string | null,
    view: AbortSignal,
    received: string,
    err: unknown
  ) => {
    const partial = received && received + INTERRUPTED_NOTE;
    if (partial) {
      save(conversationId, (id) =>
        chatMessageService.create(id, "ai", partial)
      );
    }
    if (view.aborted) {
      return;
    }
    console.error("Error generating AI response:", err);
    reportError(partial ? "reply_interrupted" : "ai_response_error", err);
    addMessage(conversationId, {
      type: "ai",
      content:
        partial ||
        "I'm sorry, I'm having trouble processing your request right now. Please try again in a moment.",
    });
  };

  const handleSendMessage = async (text: string) => {
    if (isTyping) {
      return;
    }
    const conversationId = activeConversationId;
    const view = viewRef.current.signal;
    addMessage(conversationId, { type: "user", content: text });
    composerRef.current?.setDraft("");
    dispatch({ type: "SET_TYPING", payload: true });
    setLastUserMessage(text);
    setError(null);
    save(conversationId, (id) => chatMessageService.create(id, "user", text));

    let received = "";
    try {
      await requestReply(text, view, (textSoFar) => {
        received = textSoFar;
        streamingReplyRef.current?.show(textSoFar);
      });
      finishReply(conversationId, view, received);
    } catch (err) {
      failReply(conversationId, view, received, err);
    }
    if (!view.aborted) {
      dispatch({ type: "SET_TYPING", payload: false });
    }
  };

  // Memoized rows need a callback that never changes but always sends with the
  // latest messages and pantry data.
  const latestSendRef = useRef(handleSendMessage);
  useLayoutEffect(() => {
    latestSendRef.current = handleSendMessage;
  });
  const sendSuggestion = useCallback((text: string) => {
    latestSendRef.current(text);
  }, []);

  return (
    <div className="mx-auto flex h-[calc(100vh-200px)] max-w-4xl flex-col">
      <ConversationBar
        activeConversationId={activeConversationId}
        conversations={conversations}
        setConversations={setConversations}
        setError={setError}
      />

      {/* Quick Prompts - Show when no messages or just welcome */}
      {messages.length <= 1 && (
        <div className="rounded-t-lg border-border border-b bg-gray-50 p-4">
          <p className="mb-3 text-gray-600 text-sm">Try asking me about:</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                className="flex items-center space-x-2 rounded-lg border border-gray-200 bg-white p-2 text-left text-sm transition-colors hover:border-emerald-300 hover:bg-emerald-50"
                key={prompt.text}
                onClick={() => handleSendMessage(prompt.text)}
                type="button"
              >
                <prompt.icon className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="truncate">{prompt.text}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Messages Area */}
      <ScrollArea className="flex-1 p-4" ref={scrollAreaRef}>
        <div className="space-y-4">
          {messages.map((message: Message) => (
            <MessageRow
              key={message.id}
              message={message}
              onSuggestion={sendSuggestion}
            />
          ))}

          {isTyping && (
            <StreamingReply
              onSuggestion={sendSuggestion}
              ref={streamingReplyRef}
            />
          )}
        </div>
      </ScrollArea>

      {/* Input Area */}
      <div className="rounded-b-lg border-border border-t bg-white p-4">
        <ChatComposer
          disabled={isTyping}
          onSend={handleSendMessage}
          ref={composerRef}
        />
        <p className="mt-2 text-center text-gray-500 text-xs">
          Powered by OpenAI GPT-4.1. Press Enter to send, Shift+Enter for new
          line.
        </p>
      </div>

      {/* Error Message */}
      {error && (
        <div className="ai-chat-error mb-2 flex flex-col gap-1 rounded bg-red-100 p-2 text-red-700">
          <div>
            <strong>Error:</strong>{" "}
            {ERROR_MESSAGES[error.code] || error.message}
            {error.code && (
              <span className="ml-2 text-xs">(Code: {error.code})</span>
            )}
            {error.requestId && (
              <span className="ml-2 text-xs">
                Request ID: {error.requestId}
              </span>
            )}
          </div>
          <div>
            <span>What can you do?</span>
            <ul className="ml-5 list-disc text-sm">
              <li>Check your internet connection.</li>
              <li>Try rephrasing your message or sending it again.</li>
              <li>
                If the problem persists, contact support and provide the Request
                ID above.
              </li>
            </ul>
          </div>
          {lastUserMessage && (
            <Button
              className="mt-1 w-fit"
              onClick={() => {
                setError(null);
                composerRef.current?.setDraft(lastUserMessage);
                // Optionally, auto-resend the message:
                // handleSendMessage(lastUserMessage);
              }}
              variant="outline"
            >
              Retry
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function AIChatWithProvider() {
  return (
    <ChatProvider>
      <AIChat />
    </ChatProvider>
  );
}

export type { Recipe } from "../../types";
