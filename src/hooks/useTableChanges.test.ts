import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { supabase } from "../lib/supabase";
import { type RowChange, useTableChanges } from "./useTableChanges";

const { channel } = vi.hoisted(() => {
  const mock = { on: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn() };
  mock.on.mockReturnValue(mock);
  mock.subscribe.mockReturnValue(mock);
  return { channel: mock };
});
vi.mock("../lib/supabase", () => ({
  supabase: { channel: vi.fn(() => channel) },
}));

const watch = (
  value: string | undefined,
  isAlreadyShown?: (change: RowChange) => boolean
) => {
  const onChange = vi.fn();
  const { unmount } = renderHook(() =>
    useTableChanges({
      column: "user_id",
      isAlreadyShown,
      onChange,
      table: "ingredients",
      value,
    })
  );
  return {
    onChange,
    sendChange: (change?: object) => channel.on.mock.lastCall?.[2](change),
    setStatus: (status: string) => channel.subscribe.mock.lastCall?.[0](status),
    unmount,
  };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

it("calls back once for a burst of changes", () => {
  const { onChange, sendChange } = watch("user-1");
  expect(channel.on.mock.lastCall?.[1]).toMatchObject({
    filter: "user_id=eq.user-1",
    table: "ingredients",
  });

  for (let row = 0; row < 30; row += 1) {
    sendChange();
  }
  vi.advanceTimersByTime(1000);
  expect(onChange).toHaveBeenCalledTimes(1);
});

it("calls back after a reconnect, but not after the first connection", () => {
  const { onChange, setStatus } = watch("user-1");
  setStatus("SUBSCRIBED");
  vi.advanceTimersByTime(1000);
  expect(onChange).not.toHaveBeenCalled();

  setStatus("CHANNEL_ERROR");
  setStatus("SUBSCRIBED");
  vi.advanceTimersByTime(1000);
  expect(onChange).toHaveBeenCalledTimes(1);
});

it("drops pending changes on unmount", () => {
  const { onChange, sendChange, unmount } = watch("user-1");
  sendChange();
  unmount();
  vi.advanceTimersByTime(1000);
  expect(onChange).not.toHaveBeenCalled();
  expect(channel.unsubscribe).toHaveBeenCalledTimes(1);
});

it("watches nothing without a value", () => {
  watch(undefined);
  expect(supabase.channel).not.toHaveBeenCalled();
});

const updated = (id: string, updated_at: string) => ({
  eventType: "UPDATE",
  new: { id, updated_at },
  old: { id },
});

it("skips the callback only when every changed row is already shown", () => {
  const { onChange, sendChange } = watch(
    "user-1",
    (change) => "updated_at" in change.new && change.new.updated_at === "2"
  );
  // Only the last change to a row counts
  sendChange(updated("a", "1"));
  sendChange(updated("a", "2"));
  vi.advanceTimersByTime(1000);
  expect(onChange).not.toHaveBeenCalled();

  sendChange(updated("a", "2"));
  sendChange(updated("b", "1"));
  vi.advanceTimersByTime(1000);
  expect(onChange).toHaveBeenCalledTimes(1);
});

it("always calls back after a reconnect or for an event without a row", () => {
  const { onChange, sendChange, setStatus } = watch("user-1", () => true);
  setStatus("SUBSCRIBED");
  setStatus("CHANNEL_ERROR");
  setStatus("SUBSCRIBED");
  sendChange(updated("a", "1"));
  vi.advanceTimersByTime(1000);
  expect(onChange).toHaveBeenCalledTimes(1);

  sendChange({ eventType: "UPDATE", new: {}, old: {}, errors: ["too large"] });
  vi.advanceTimersByTime(1000);
  expect(onChange).toHaveBeenCalledTimes(2);
});
