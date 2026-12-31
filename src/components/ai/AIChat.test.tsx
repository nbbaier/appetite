import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  chatMessageService,
  conversationService,
  ingredientService,
  recipeService,
  userPreferencesService,
} from "../../lib/database";
import type { ChatMessage, Conversation } from "../../types";
import AIChatWithProvider from "./AIChat";

const { pantry, renderedMessages, useAuth } = vi.hoisted(() => {
  const user = { id: "user-1" };
  return {
    pantry: {
      hasLoaded: true,
      ingredients: [] as { name: string }[],
      loading: false,
    },
    renderedMessages: [] as string[],
    useAuth: vi.fn(() => ({ user })),
  };
});

vi.mock("../../contexts/AuthContext", () => ({ useAuth }));
vi.mock("../../contexts/NotificationContext", () => {
  const notify = vi.fn();
  return { useNotification: () => ({ notify }) };
});
vi.mock("../../contexts/PantryContext", () => ({
  usePantry: () => ({ ...pantry }),
}));
vi.mock("../../lib/database", () => ({
  chatMessageService: { create: vi.fn(), getAll: vi.fn() },
  conversationService: { create: vi.fn(), getAll: vi.fn() },
  ingredientService: { getAll: vi.fn() },
  recipeService: { getAll: vi.fn(), getCanCook: vi.fn() },
  userPreferencesService: { getPreferences: vi.fn() },
}));
// Records which messages rendered.
vi.mock("./MessageContent", () => ({
  WELCOME_MESSAGE_ID: "welcome",
  MessageContent: ({ message }: { message: { content: string } }) => {
    renderedMessages.push(message.content);
    return <p>{message.content}</p>;
  },
}));

const conversations = [
  { id: "c1", title: "Dinners", updated_at: "2026-01-02T00:00:00Z" },
  { id: "c2", title: "Lunches", updated_at: "2026-01-01T00:00:00Z" },
] as Conversation[];

const history = [
  { id: "m1", sender: "user", content: "Hi", timestamp: "2026-01-01" },
  {
    id: "m2",
    sender: "ai",
    content: "Hello cook",
    suggestions: ["Something quick"],
    timestamp: "2026-01-01",
  },
] as ChatMessage[];

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const fetchMock = vi.fn<typeof fetch>();
const composer = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const type = (value: string) =>
  fireEvent.change(composer(), { target: { value } });
const sentTexts = () =>
  vi
    .mocked(chatMessageService.create)
    .mock.calls.filter(([, sender]) => sender === "user")
    .map(([, , content]) => content);
const lastRequestMessages = () =>
  JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body)).messages;

async function renderChat(messages = history) {
  vi.mocked(chatMessageService.getAll).mockResolvedValue(messages);
  const { rerender } = render(<AIChatWithProvider />);
  await screen.findByRole("button", { name: /Lunches/ });
  await waitFor(() =>
    expect(screen.queryByText(/I'm your AI cooking assistant/)).toBeNull()
  );
  if (messages.length > 0) {
    await screen.findByText(messages[0].content);
  }
  return () => rerender(<AIChatWithProvider />);
}

beforeEach(() => {
  Object.assign(pantry, { hasLoaded: true, ingredients: [], loading: false });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      disconnect = vi.fn();
      observe = vi.fn();
    }
  );
  fetchMock.mockImplementation(async () => reply({ message: "Try soup" }));
  vi.mocked(conversationService.getAll).mockResolvedValue(conversations);
  vi.mocked(userPreferencesService.getPreferences).mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("re-renders neither the messages nor the conversations while typing", async () => {
  await renderChat();
  renderedMessages.length = 0;
  useAuth.mockClear(); // Called by both the chat and the conversation bar.

  type("t");
  type("to");

  expect(composer()).toHaveValue("to");
  expect(renderedMessages).toEqual([]);
  expect(useAuth).not.toHaveBeenCalled();
});

it("renders only the new message on send and blocks typing until the reply", async () => {
  let resolveReply: (response: Response) => void = () => undefined;
  fetchMock.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveReply = resolve;
      })
  );
  await renderChat();
  type("  soup?  ");
  renderedMessages.length = 0;
  // Only the conversation bar formats dates this way.
  const formatDate = vi.spyOn(Date.prototype, "toLocaleDateString");

  fireEvent.keyDown(composer(), { key: "Enter" });

  expect(renderedMessages).toEqual(["soup?"]);
  expect(composer()).toHaveValue("");
  expect(composer()).toBeDisabled();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  resolveReply(reply({ message: "Try soup" }));
  await waitFor(() => expect(composer()).toBeEnabled());
  expect(new Set(renderedMessages)).toEqual(new Set(["soup?", "Try soup"]));
  expect(formatDate).not.toHaveBeenCalled();
  expect(sentTexts()).toEqual(["soup?"]);
});

it("does not send on Shift+Enter or when the draft is blank", async () => {
  await renderChat();
  type("line one");
  fireEvent.keyDown(composer(), { key: "Enter", shiftKey: true });
  expect(composer()).toHaveValue("line one");

  type("   ");
  fireEvent.keyDown(composer(), { key: "Enter" });
  expect(sentTexts()).toEqual([]);
});

it("sends a suggestion with the latest messages and clears the draft", async () => {
  await renderChat();
  type("first question");
  fireEvent.keyDown(composer(), { key: "Enter" });
  await waitFor(() => expect(composer()).toBeEnabled());

  type("unfinished");
  fireEvent.click(screen.getByRole("button", { name: "Something quick" }));

  expect(composer()).toHaveValue("");
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(lastRequestMessages()).toEqual([
    { role: "user", content: "Hi" },
    { role: "user", content: "first question" },
    { role: "user", content: "Something quick" },
  ]);
  await waitFor(() => expect(composer()).toBeEnabled());
});

it("sends a quick prompt in an empty conversation", async () => {
  await renderChat([]);
  fireEvent.click(screen.getByRole("button", { name: "Comfort food ideas" }));
  await waitFor(() => expect(composer()).toBeEnabled());
  expect(sentTexts()).toEqual(["Comfort food ideas"]);
});

it("puts the failed message back in the composer on Retry", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  fetchMock.mockImplementation(async () => reply({}, 500));
  await renderChat();
  type("soup?");
  fireEvent.click(composer().nextElementSibling as HTMLElement);
  const retry = await screen.findByRole("button", { name: "Retry" });
  await waitFor(() => expect(composer()).toBeEnabled());
  type("something else");

  fireEvent.click(retry);

  expect(composer()).toHaveValue("soup?");
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  expect(sentTexts()).toEqual(["soup?"]);
});

it("keeps the draft when switching conversations", async () => {
  await renderChat();
  type("draft");
  fireEvent.click(screen.getByRole("button", { name: /Lunches/ }));
  await waitFor(() =>
    expect(chatMessageService.getAll).toHaveBeenLastCalledWith("c2")
  );
  await screen.findByText("Hello cook");
  expect(composer()).toHaveValue("draft");
});

it("does not download recipes or the pantry on load", async () => {
  await renderChat();
  expect(userPreferencesService.getPreferences).toHaveBeenCalledWith("user-1");
  expect(recipeService.getAll).not.toHaveBeenCalled();
  expect(ingredientService.getAll).not.toHaveBeenCalled();
});

it("holds an early message until the pantry has loaded", async () => {
  Object.assign(pantry, { hasLoaded: false, loading: true });
  const rerenderChat = await renderChat();
  type("What can I cook?");
  fireEvent.keyDown(composer(), { key: "Enter" });
  await waitFor(() => expect(sentTexts()).toEqual(["What can I cook?"]));
  expect(fetchMock).not.toHaveBeenCalled();

  Object.assign(pantry, {
    hasLoaded: true,
    ingredients: [{ name: "Rice" }],
    loading: false,
  });
  rerenderChat();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  const body = JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body));
  expect(body.userIngredients).toEqual(["Rice"]);
});

it("still sends when the pantry could not be loaded", async () => {
  Object.assign(pantry, { hasLoaded: false, loading: true });
  const rerenderChat = await renderChat();
  type("Soup?");
  fireEvent.keyDown(composer(), { key: "Enter" });
  await waitFor(() => expect(sentTexts()).toEqual(["Soup?"]));

  pantry.loading = false;
  rerenderChat();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
});
