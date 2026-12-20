import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchMetrics } from "../src/cloud/metrics.ts";

const { status, instancesFor } = vi.hoisted(() => ({ status: vi.fn(), instancesFor: vi.fn() }));
vi.mock("../src/cloud/views.ts", () => ({ instancesFor }));
vi.mock("../src/cloud/host.ts", () => ({ clientForHost: async () => ({ status }) }));
vi.mock("../src/env.ts", () => ({ config: () => ({ cloudHostSocket: "/test" }) }));

const viewer = async () => ({ id: "viewer", role: "user" });
const reading = (cpuUsageUsec: bigint) => ({ running: true, cpuUsageUsec, ramBytes: 256n, diskUsedBytes: 123n });
let id: string;

beforeEach(() => {
  vi.useFakeTimers();
  id = randomUUID();
  instancesFor.mockResolvedValue({ instances: [{ id, hostId: "local", canUse: true }] });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.resetAllMocks();
});

it("shares host observations, reports CPU cores and retains only the last hour across reconnects", async () => {
  let cpu = 0n;
  status.mockImplementation(async () => reading(cpu += 7_500_000n));
  const first = new AbortController();
  const second = new AbortController();
  const a = watchMetrics(id, first.signal, viewer);
  const b = watchMetrics(id, second.signal, viewer);
  expect((await a.next()).value).toEqual({ snapshot: true, samples: [] });
  await b.next();
  const next = Promise.all([a.next(), b.next()]);
  await vi.advanceTimersByTimeAsync(5_000);
  const [left, right] = await next;
  expect(left).toEqual(right);
  expect(left.value).toEqual({ snapshot: false, samples: [{
    measuredAt: new Date().toISOString(), cpuCores: 1.5, ramBytes: 256n, diskBytes: 123n,
  }] });
  expect(status).toHaveBeenCalledTimes(2);
  first.abort();
  const pending = b.next();
  await vi.advanceTimersByTimeAsync(5_000);
  expect((await pending).value).toMatchObject({ snapshot: false });
  second.abort();
  await vi.advanceTimersByTimeAsync(3_595_000);
  const reconnect = watchMetrics(id, new AbortController().signal, viewer);
  expect((await reconnect.next()).value).toMatchObject({ snapshot: true, samples: [{ cpuCores: 1.5 }] });
  await reconnect.return();
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(vi.getTimerCount()).toBe(0);
});

it("skips missing counters, offline intervals, stopped workloads and counter resets", async () => {
  status.mockResolvedValueOnce(reading(10n))
    .mockResolvedValueOnce({ running: true, ramBytes: 5n })
    .mockResolvedValueOnce(reading(15n))
    .mockResolvedValueOnce({ running: true, cpuUsageUsec: 20n })
    .mockResolvedValueOnce(reading(25n))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(reading(30n))
    .mockResolvedValueOnce({ ...reading(35n), running: false })
    .mockResolvedValueOnce(reading(40n))
    .mockResolvedValueOnce(reading(1n))
    .mockResolvedValueOnce(reading(5_000_001n));
  const stream = watchMetrics(id, new AbortController().signal, viewer);
  await stream.next();
  const next = stream.next();
  await vi.advanceTimersByTimeAsync(50_000);
  expect((await next).value).toMatchObject({ snapshot: false, samples: [{ cpuCores: 1, measuredAt: new Date().toISOString() }] });
  await stream.return();
});

it("never returns a sample after revocation or opens a local host for invisible instances", async () => {
  instancesFor.mockResolvedValueOnce({ instances: [] });
  await expect(watchMetrics(id, new AbortController().signal, viewer).next()).rejects.toMatchObject({ type: "permission" });
  expect(status).not.toHaveBeenCalled();
  const stream = watchMetrics(id, new AbortController().signal, viewer);
  await stream.next();
  status.mockResolvedValueOnce(reading(1n)).mockImplementationOnce(async () => {
    instancesFor.mockResolvedValue({ instances: [] });
    return reading(50n);
  });
  const denied = expect(stream.next()).rejects.toMatchObject({ type: "permission" });
  await vi.advanceTimersByTimeAsync(5_000);
  await denied;
});

it("aborts the private status request when the last reader disconnects", async () => {
  const controller = new AbortController();
  status.mockImplementation((_request, { signal }) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(new Error("closed")));
  }));
  const stream = watchMetrics(id, controller.signal, viewer);
  await stream.next();
  const next = stream.next();
  await vi.advanceTimersByTimeAsync(0);
  controller.abort();
  expect((await next).done).toBe(true);
  expect(status.mock.calls[0]![1].signal.aborted).toBe(true);
});
