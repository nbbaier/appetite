import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  chatMessageService,
  conversationService,
  ingredientService,
  recipeService,
  userPreferencesService,
} from "../../lib/database";
import type {
  ChatMessage,
  Conversation,
  Ingredient,
  Recipe,
} from "../../types";
import AIChatWithProvider from "./AIChat";

const { renderedMessages, useAuth } = vi.hoisted(() => {
  const user = { id: "user-1" };
  return {
    renderedMessages: [] as string[],
    useAuth: vi.fn(() => ({ user })),
  };
});

vi.mock("../../contexts/AuthContext", () => ({ useAuth }));
vi.mock("../../contexts/NotificationContext", () => {
  const notify = vi.fn();
  return { useNotification: () => ({ notify }) };
});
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
  const view = render(<AIChatWithProvider />);
  await screen.findByRole("button", { name: /Lunches/ });
  await waitFor(() =>
    expect(screen.queryByText(/I'm your AI cooking assistant/)).toBeNull()
  );
  if (messages.length > 0) {
    await screen.findByText(messages[0].content);
  }
  return view;
}

// jsdom does not define ReadableStream, but Response bodies are one.
const Stream = new Response("").body?.constructor as typeof ReadableStream;

/** Makes the chat function stream a reply that the test feeds by hand. */
function streamReplies() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let signal: AbortSignal | null | undefined;
  fetchMock.mockImplementation(async (_url, init) => {
    signal = init?.signal;
    const body = new Stream<Uint8Array>({
      start: (c) => {
        controller = c;
      },
    });
    signal?.addEventListener("abort", () => controller.error(signal?.reason));
    return new Response(body, {
      headers: { "Content-Type": "text/event-stream" },
    });
  });
  const push = (data: string) =>
    act(async () => controller.enqueue(encoder.encode(`data: ${data}\n\n`)));
  return {
    text: (content: string) =>
      push(JSON.stringify({ choices: [{ delta: { content } }] })),
    done: () => push("[DONE]"),
    drop: () => act(async () => controller.error(new TypeError("dropped"))),
    isAborted: () => signal?.aborted,
  };
}

async function ask(text: string) {
  const calls = fetchMock.mock.calls.length;
  type(text);
  fireEvent.keyDown(composer(), { key: "Enter" });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(calls + 1));
}

const savedReplies = () =>
  vi
    .mocked(chatMessageService.create)
    .mock.calls.filter(([, sender]) => sender === "ai");
const openLunches = async () => {
  vi.mocked(chatMessageService.getAll).mockResolvedValue([
    { ...history[0], id: "m9", content: "Lunch chat" },
  ]);
  fireEvent.click(screen.getByRole("button", { name: /Lunches/ }));
  await screen.findByText("Lunch chat");
};
const soupRecipe = { id: "r1", title: "Soup" } as Recipe;

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => reply({ message: "Try soup" }));
  vi.mocked(conversationService.getAll).mockResolvedValue(conversations);
  vi.mocked(ingredientService.getAll).mockResolvedValue([]);
  vi.mocked(recipeService.getAll).mockResolvedValue([]);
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

it("shows the reply as it arrives without re-rendering other messages", async () => {
  const stream = streamReplies();
  await renderChat();
  await ask("soup?");
  renderedMessages.length = 0;

  await stream.text("Try **leek");
  expect(await screen.findByText("Try **leek")).toBeVisible();
  expect(composer()).toBeDisabled();
  await stream.text("** soup");
  expect(await screen.findByText("Try **leek** soup")).toBeVisible();
  await stream.done();

  await waitFor(() => expect(composer()).toBeEnabled());
  expect(screen.getAllByText("Try **leek** soup")).toHaveLength(1);
  expect(new Set(renderedMessages)).toEqual(
    new Set(["Try **leek", "Try **leek** soup"])
  );
  await waitFor(() => expect(savedReplies()).toHaveLength(1));
  expect(savedReplies()[0].slice(0, 3)).toEqual([
    "c1",
    "ai",
    "Try **leek** soup",
  ]);
  const headers = new Headers(fetchMock.mock.lastCall?.[1]?.headers);
  expect(headers.get("Accept")).toContain("text/event-stream");
});

it("unlocks the input before the recipe cards load, then saves once with them", async () => {
  let resolveCards: (recipes: Recipe[]) => void = () => undefined;
  vi.mocked(ingredientService.getAll).mockResolvedValue([
    { name: "Leek" } as Ingredient,
  ]);
  vi.mocked(recipeService.getCanCook).mockReturnValue(
    new Promise((resolve) => {
      resolveCards = resolve;
    })
  );
  fetchMock.mockImplementation(async () => reply({ message: "A recipe" }));
  await renderChat();
  await ask("first");

  expect(await screen.findByText("A recipe")).toBeVisible();
  await waitFor(() => expect(composer()).toBeEnabled());
  expect(savedReplies()).toEqual([]);
  await ask("second"); // Must be saved after the first reply.
  expect(sentTexts()).toEqual(["first"]);

  await act(async () => resolveCards([soupRecipe]));

  expect((await screen.findAllByText("Soup")).length).toBeGreaterThan(0);
  await waitFor(() => expect(sentTexts()).toEqual(["first", "second"]));
  expect(savedReplies()[0][4]).toEqual([soupRecipe]);
  const order = vi
    .mocked(chatMessageService.create)
    .mock.calls.map(([, , content]) => content);
  expect(order.slice(0, 3)).toEqual(["first", "A recipe", "second"]);
});

it("keeps and saves the partial reply when the connection drops", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const stream = streamReplies();
  await renderChat();
  await ask("soup?");
  await stream.text("Boil for 1");
  await stream.drop();

  expect(await screen.findByText(/^Boil for 1.*interrupted/s)).toBeVisible();
  expect(composer()).toBeEnabled();
  expect(screen.getByText(/The reply was cut off/)).toBeVisible();
  expect(savedReplies()).toHaveLength(1);
  expect(savedReplies()[0][2]).toMatch(/^Boil for 1.*interrupted/s);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(composer()).toHaveValue("soup?");
});

it("stops the reply on a conversation switch and keeps it out of the new one", async () => {
  const stream = streamReplies();
  await renderChat();
  await ask("soup?");
  await stream.text("Half a reply");
  await screen.findByText("Half a reply");

  await openLunches();

  expect(stream.isAborted()).toBe(true);
  expect(composer()).toBeEnabled();
  expect(screen.queryByText(/Half a reply/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  expect(savedReplies()).toHaveLength(1);
  expect(savedReplies()[0][0]).toBe("c1");
});

it("saves a finished reply without cards if the user leaves before they load", async () => {
  vi.mocked(ingredientService.getAll).mockResolvedValue([
    { name: "Leek" } as Ingredient,
  ]);
  vi.mocked(recipeService.getCanCook).mockReturnValue(
    new Promise(() => undefined)
  );
  fetchMock.mockImplementation(async () => reply({ message: "A recipe" }));
  await renderChat();
  await ask("soup?");
  await screen.findByText("A recipe");
  expect(savedReplies()).toEqual([]);

  await openLunches();

  await waitFor(() => expect(savedReplies()).toHaveLength(1));
  expect(savedReplies()[0][0]).toBe("c1");
  expect(savedReplies()[0][4]).toEqual([]);
  expect(screen.queryByText("A recipe")).toBeNull();
});

it("stops the reply when the page closes", async () => {
  const stream = streamReplies();
  const { unmount } = await renderChat();
  await ask("soup?");
  unmount();
  expect(stream.isAborted()).toBe(true);
});

it("ignores suggestions while a reply is arriving", async () => {
  const stream = streamReplies();
  await renderChat();
  await ask("soup?");
  fireEvent.click(screen.getByRole("button", { name: "Something quick" }));
  await stream.text("Soup");
  await stream.done();
  await waitFor(() => expect(composer()).toBeEnabled());
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(sentTexts()).toEqual(["soup?"]);
});
