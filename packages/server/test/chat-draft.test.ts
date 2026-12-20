import { afterEach, expect, test, vi } from "vitest";
import { createDraft } from "../src/apps/draft.ts";
import { Bot } from "../src/apps/telegram.ts";
import { ApiError } from "../src/lib/errors.ts";

afterEach(() => vi.useRealTimers());

function setup() {
  vi.useFakeTimers();
  const bot = new Bot("123:" + "a".repeat(36), true);
  const call = vi.spyOn(bot, "call").mockResolvedValue(true);
  const controller = new AbortController();
  const draft = createDraft(bot, { chat_id: 7, message_thread_id: 33 }, 42, "Thinking", controller.signal);
  return { call, draft, controller };
}

test("first text follows thinking immediately and a burst updates one animated draft", async () => {
  const { call, draft } = setup();
  draft.update("", []);
  await vi.advanceTimersByTimeAsync(0);
  draft.update("При", []);
  draft.update("Прив", []);
  draft.update("Привет", []);
  await vi.advanceTimersByTimeAsync(249);
  expect(call).toHaveBeenCalledTimes(2);
  expect(call.mock.calls[1]?.[1]).toMatchObject({ rich_message: { markdown: "При" } });
  await vi.advanceTimersByTimeAsync(1);
  expect(call.mock.calls[2]?.[1]).toMatchObject({ rich_message: { markdown: "Привет" } });
  draft.update("Привет!", []);
  await draft.finish();
  await vi.runAllTimersAsync();
  expect(call).toHaveBeenCalledTimes(4);
  for (const [method, fields] of call.mock.calls) {
    expect(method).toBe("sendRichMessageDraft");
    expect(fields).toMatchObject({ chat_id: 7, message_thread_id: 33, draft_id: 42, can_stop: true });
  }
});

test("slow drafts are serialized and cannot arrive after final delivery", async () => {
  const { call, draft } = setup();
  const gate = Promise.withResolvers<boolean>();
  call.mockReturnValueOnce(gate.promise);
  draft.update("A", []);
  draft.update("AB", []);
  draft.update("ABC", []);
  await vi.advanceTimersByTimeAsync(500);
  const done = draft.finish();
  expect(call).toHaveBeenCalledTimes(1);
  gate.resolve(true);
  await done;
  expect(call).toHaveBeenCalledTimes(2);
  expect(call.mock.calls[1]?.[1]).toMatchObject({ rich_message: { markdown: "ABC" } });
});

test("unsupported rich drafts fall back to text and stop cancels queued updates", async () => {
  const { call, draft, controller } = setup();
  call.mockRejectedValueOnce(new ApiError("upstream", "Unsupported", { upstreamStatus: 400 }));
  draft.update("A", []);
  await vi.advanceTimersByTimeAsync(0);
  expect(call).toHaveBeenLastCalledWith("sendMessageDraft", expect.objectContaining({ draft_id: 42, text: "A" }), expect.anything());
  draft.update("AB", []);
  controller.abort();
  await draft.finish();
  await vi.runAllTimersAsync();
  expect(call).toHaveBeenCalledTimes(2);
});
