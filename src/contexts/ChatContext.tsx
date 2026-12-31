import {
  createContext,
  type Dispatch,
  type ReactNode,
  useContext,
  useReducer,
} from "react";
import type { Message } from "../components/ai/AIChat";
import type { Recipe } from "../types";

// Chat State Types
export interface ChatState {
  activeConversationId: string | null;
  inputValue: string;
  isTyping: boolean;
  messages: Message[];
}

// Messages that arrive late name their conversation, and are dropped if the user
// has since opened another one.
interface ForConversation {
  conversationId?: string | null;
}

export type ChatAction =
  | ({ type: "SET_MESSAGES"; payload: Message[] } & ForConversation)
  | ({ type: "ADD_MESSAGE"; payload: Message } & ForConversation)
  | { type: "SET_RECIPES"; payload: { id: string; recipes: Recipe[] } }
  | { type: "SET_INPUT"; payload: string }
  | { type: "SET_TYPING"; payload: boolean }
  | { type: "CLEAR_CONVERSATION" }
  | { type: "SET_CONVERSATION"; payload: string | null };

const initialState: ChatState = {
  messages: [],
  inputValue: "",
  isTyping: false,
  activeConversationId: null,
};

const isForAnotherConversation = (
  { conversationId }: ForConversation,
  state: ChatState
) => Boolean(conversationId) && conversationId !== state.activeConversationId;

function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "SET_MESSAGES":
      return isForAnotherConversation(action, state)
        ? state
        : { ...state, messages: action.payload };
    case "ADD_MESSAGE":
      return isForAnotherConversation(action, state)
        ? state
        : { ...state, messages: [...state.messages, action.payload] };
    case "SET_RECIPES":
      return {
        ...state,
        messages: state.messages.map((message) =>
          message.id === action.payload.id
            ? { ...message, recipes: action.payload.recipes }
            : message
        ),
      };
    case "SET_INPUT":
      return { ...state, inputValue: action.payload };
    case "SET_TYPING":
      return { ...state, isTyping: action.payload };
    case "CLEAR_CONVERSATION":
      return { ...state, messages: [] };
    case "SET_CONVERSATION":
      return {
        ...state,
        activeConversationId: action.payload,
        messages: [],
        // Leaving a conversation stops the reply it was waiting for.
        isTyping:
          state.isTyping &&
          (state.activeConversationId === null ||
            state.activeConversationId === action.payload),
      };
    default:
      return state;
  }
}

const ChatStateContext = createContext<ChatState | undefined>(undefined);
const ChatDispatchContext = createContext<Dispatch<ChatAction> | undefined>(
  undefined
);

export function ChatProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(chatReducer, initialState);
  return (
    <ChatStateContext.Provider value={state}>
      <ChatDispatchContext.Provider value={dispatch}>
        {children}
      </ChatDispatchContext.Provider>
    </ChatStateContext.Provider>
  );
}

export function useChat() {
  const context = useContext(ChatStateContext);
  if (context === undefined) {
    throw new Error("useChat must be used within a ChatProvider");
  }
  return context;
}

export function useChatDispatch() {
  const context = useContext(ChatDispatchContext);
  if (context === undefined) {
    throw new Error("useChatDispatch must be used within a ChatProvider");
  }
  return context;
}
