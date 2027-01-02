import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useDraftIds } from "./useDraftIds";

it("keeps the ids of a draft and makes new ones for the next", () => {
  const { result, rerender } = renderHook(({ draft }) => useDraftIds(draft), {
    initialProps: { draft: "first" },
  });
  const id = result.current();
  const rowId = result.current("row");
  expect(rowId).not.toBe(id);

  rerender({ draft: "first" });
  expect(result.current()).toBe(id);
  expect(result.current("row")).toBe(rowId);

  rerender({ draft: "second" });
  expect(result.current()).not.toBe(id);
  expect(result.current("row")).not.toBe(rowId);
});
