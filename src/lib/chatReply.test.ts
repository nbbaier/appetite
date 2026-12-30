// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  FIRST_BYTE_TIMEOUT_MS,
  readChatError,
  requestChatReply,
  STREAM_IDLE_TIMEOUT_MS,
} from "./chatReply";

const encoder = new TextEncoder();
const event = (content: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
const DONE = "data: [DONE]\n\n";

/** A response whose body the test feeds by hand and which honours the signal. */
function openStream(signal?: AbortSignal) {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const onCancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start: (c) => {
      controller = c;
    },
    cancel: onCancel,
  });
  signal?.addEventListener("abort", () => controller.error(signal.reason));
  return {
    push: (text: string) => controller.enqueue(encoder.encode(text)),
    close: () => controller.close(),
    fail: (error: Error) => controller.error(error),
    onCancel,
    response: new Response(body, {
      headers: { "Content-Type": "text/event-stream" },
    }),
  };
}

function streamOf(...chunks: (string | Uint8Array)[]) {
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      for (const chunk of chunks) {
        controller.enqueue(
          typeof chunk === "string" ? encoder.encode(chunk) : chunk
        );
      }
      controller.close();
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8" },
  });
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

function request(response: Response, signal = new AbortController().signal) {
  const onText = vi.fn<(text: string) => void>();
  const reply = requestChatReply({
    onText,
    signal,
    send: () => Promise.resolve(response),
  });
  return { onText, reply };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  // Every outcome must clean up its timeout.
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

it("reports the text so far and resolves with the whole reply", async () => {
  const { onText, reply } = request(
    streamOf(event("Try "), event("soup"), DONE)
  );
  await expect(reply).resolves.toBe("Try soup");
  expect(onText.mock.calls).toEqual([["Try "], ["Try soup"]]);
});

it("reads the same reply however the bytes are split", async () => {
  const bytes = encoder.encode(
    `: comment\r\n\r\n${event("Crème ")}data:{"choices":[]}\r\n\r\n${event("🍲\nbrûlée")}${DONE}`
  );
  const splits = Array.from({ length: bytes.length }, (_, i) =>
    streamOf(bytes.slice(0, i), bytes.slice(i))
  );
  splits.push(streamOf(...Array.from(bytes, (byte) => Uint8Array.of(byte))));

  const replies = await Promise.all(splits.map((r) => request(r).reply));

  expect(new Set(replies)).toEqual(new Set(["Crème 🍲\nbrûlée"]));
});

it("finishes at the end marker even if the connection stays open", async () => {
  const stream = openStream();
  const { reply } = request(stream.response);
  stream.push(event("Soup") + DONE);
  await expect(reply).resolves.toBe("Soup");
  expect(stream.onCancel).toHaveBeenCalledOnce();
});

it("accepts an end marker without a final newline", async () => {
  const { reply } = request(streamOf(event("Soup"), "data: [DONE]"));
  await expect(reply).resolves.toBe("Soup");
});

it("accepts a JSON reply from a function that does not stream", async () => {
  const { onText, reply } = request(json({ message: "Soup" }));
  await expect(reply).resolves.toBe("Soup");
  expect(onText.mock.calls).toEqual([["Soup"]]);
});

it.each([
  [json({ error: { message: "Bad key" } }), "Bad key"],
  [json({}), "No response from AI"],
  [streamOf(DONE), "No response from AI"],
])("rejects when there is no reply (%#)", async (response, message) => {
  const { onText, reply } = request(response);
  await expect(reply).rejects.toThrow(message);
  expect(onText).not.toHaveBeenCalled();
});

it("reads the error of a failed request, whatever its format", async () => {
  const limited = json({ error: { message: "Too many" } }, 429);
  expect((await readChatError(limited)).message).toBe("Too many");
  const html = new Response("<html>", { status: 502 });
  expect((await readChatError(html)).message).toBe("API request failed: 502");
});

it.each([
  ["closes early", "", "The connection closed before the reply was complete."],
  [
    "reports an error",
    'data: {"error":{"message":"Overloaded"}}\n\n',
    "Overloaded",
  ],
])(
  "rejects after the partial text when the stream %s",
  async (_, end, message) => {
    const { onText, reply } = request(streamOf(event("Half a"), end));
    await expect(reply).rejects.toThrow(message);
    expect(onText).toHaveBeenLastCalledWith("Half a");
  }
);

it("rejects when the connection drops", async () => {
  const stream = openStream();
  const { reply } = request(stream.response);
  stream.fail(new TypeError("network error"));
  await expect(reply).rejects.toThrow("network error");
});

it("gives up on a silent stream, but not on a slow one", async () => {
  let stream!: ReturnType<typeof openStream>;
  const onText = vi.fn();
  const reply = requestChatReply({
    onText,
    signal: new AbortController().signal,
    send: (signal) => {
      stream = openStream(signal);
      return Promise.resolve(stream.response);
    },
  });
  const rejection = expect(reply).rejects.toThrow("stopped responding");

  for (const word of ["a", "b", "c"]) {
    stream.push(event(word));
    // biome-ignore lint/performance/noAwaitInLoops: steps through time
    await vi.advanceTimersByTimeAsync(STREAM_IDLE_TIMEOUT_MS - 1);
  }
  expect(onText).toHaveBeenLastCalledWith("abc");
  await vi.advanceTimersByTimeAsync(1);
  await rejection;
});

it("gives up when no response arrives", async () => {
  const reply = requestChatReply({
    onText: vi.fn(),
    signal: new AbortController().signal,
    send: (signal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError"))
        );
      }),
  });
  const rejection = expect(reply).rejects.toThrow("stopped responding");
  await vi.advanceTimersByTimeAsync(FIRST_BYTE_TIMEOUT_MS);
  await rejection;
});

it("stops the request when aborted", async () => {
  const view = new AbortController();
  let requestSignal!: AbortSignal;
  const reply = requestChatReply({
    onText: vi.fn(),
    signal: view.signal,
    send: (signal) => {
      requestSignal = signal;
      return Promise.resolve(openStream(signal).response);
    },
  });
  view.abort(new Error("left"));
  await expect(reply).rejects.toThrow("left");
  expect(requestSignal.aborted).toBe(true);
});
