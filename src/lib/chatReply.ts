/** Covers the wait for a whole reply from a chat function that cannot stream. */
export const FIRST_BYTE_TIMEOUT_MS = 60_000;
export const STREAM_IDLE_TIMEOUT_MS = 20_000;

export const EVENT_STREAM_TYPE = "text/event-stream";
const STREAM_END = "[DONE]";
const DATA_FIELD = /^data: ?/;

interface ErrorBody {
  error?: { message?: string };
}

interface StreamChunk extends ErrorBody {
  choices?: { delta?: { content?: string | null } }[];
}

interface ChatReplyOptions {
  /** Called with all the text so far each time more arrives. */
  onText: (text: string) => void;
  /** Must pass the signal to `fetch`, and reject if the request fails. */
  send: (signal: AbortSignal) => Promise<Response>;
  /** Abort to stop waiting for the reply. */
  signal: AbortSignal;
}

/**
 * Yields the data of each server-sent event. Chunks may be split anywhere, even
 * inside a character. Assumes one data line per event, as OpenAI sends.
 */
async function* readEvents(
  body: ReadableStream<Uint8Array>,
  onChunk: () => void
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      // biome-ignore lint/performance/noAwaitInLoops: chunks arrive in order
      const { done, value } = await reader.read();
      onChunk();
      pending += done
        ? `${decoder.decode()}\n`
        : decoder.decode(value, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        if (DATA_FIELD.test(line)) {
          yield line.replace(DATA_FIELD, "").trimEnd();
        }
      }
      if (done) {
        return;
      }
    }
  } finally {
    // Closes the connection if we stopped early. Rejects if it already failed.
    reader.cancel().catch(() => undefined);
  }
}

async function readStream(
  body: ReadableStream<Uint8Array>,
  onText: (text: string) => void,
  onChunk: () => void
): Promise<string> {
  let text = "";
  for await (const data of readEvents(body, onChunk)) {
    if (data === STREAM_END) {
      return text;
    }
    const chunk = JSON.parse(data) as StreamChunk;
    if (chunk.error) {
      throw new Error(chunk.error.message || "Unknown error from AI backend.");
    }
    const added = chunk.choices?.[0]?.delta?.content;
    if (added) {
      text += added;
      onText(text);
    }
  }
  throw new Error("The connection closed before the reply was complete.");
}

/** Reads the JSON error of a request that failed before any reply. */
export async function readChatError(response: Response): Promise<Error> {
  const body = (await response.json().catch(() => null)) as ErrorBody | null;
  return new Error(
    body?.error?.message || `API request failed: ${response.status}`
  );
}

async function readJson(
  response: Response,
  onText: (text: string) => void
): Promise<string> {
  const body = (await response.json()) as ErrorBody & { message?: string };
  if (body.error) {
    throw new Error(body.error.message || "Unknown error from AI backend.");
  }
  if (body.message) {
    onText(body.message);
  }
  return body.message ?? "";
}

/**
 * Resolves with the complete reply. Accepts an event stream or, from a chat
 * function that cannot stream, a single JSON reply. Rejects if the reply fails,
 * stalls or is cut off; `onText` has then received whatever did arrive.
 */
export async function requestChatReply({
  onText,
  send,
  signal,
}: ChatReplyOptions): Promise<string> {
  const request = new AbortController();
  const cancel = () => request.abort(signal.reason);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expectDataWithin = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(
      () => request.abort(new Error("The AI service stopped responding.")),
      ms
    );
  };

  signal.throwIfAborted();
  signal.addEventListener("abort", cancel);
  expectDataWithin(FIRST_BYTE_TIMEOUT_MS);
  try {
    const response = await send(request.signal);
    const isStream = response.headers
      .get("content-type")
      ?.includes(EVENT_STREAM_TYPE);
    const text =
      isStream && response.body
        ? await readStream(response.body, onText, () =>
            expectDataWithin(STREAM_IDLE_TIMEOUT_MS)
          )
        : await readJson(response, onText);
    if (!text) {
      throw new Error("No response from AI");
    }
    return text;
  } catch (error) {
    // Some browsers reject with a generic AbortError instead of the reason.
    throw request.signal.aborted ? request.signal.reason : error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
