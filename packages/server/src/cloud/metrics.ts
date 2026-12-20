import type { MessageInitShape } from "@bufbuild/protobuf";
import type { UsageSchema, WatchInstanceMetricsResponseSchema } from "../gen/harness/cloud/v1/cloud_pb.ts";
import { ApiError } from "../lib/errors.ts";
import { clientForHost } from "./host.ts";
import { instancesFor } from "./views.ts";

const SAMPLE_MS = 5_000;
const HISTORY_MS = 60 * 60_000;
const STATUS_TIMEOUT_MS = 3_000;

class History {
  samples: { at: number; usage: MessageInitShape<typeof UsageSchema> }[] = [];
  readers = 0;
  expires?: NodeJS.Timeout;
  next = 0;
  private baseline?: { time: number; cpu: bigint; hostId: string };
  private pending?: Promise<void>;
  private controller?: AbortController;

  prune() {
    const cutoff = Date.now() - HISTORY_MS;
    while (this.samples.length && this.samples[0]!.at <= cutoff) this.samples.shift();
  }

  sample(instanceId: string, hostId: string) {
    if (this.pending) return this.pending;
    if (performance.now() < this.next) return;
    this.controller = new AbortController();
    const signal = this.controller.signal;
    this.pending = this.observe(instanceId, hostId, signal).finally(() => {
      this.pending = undefined;
      this.next = signal.aborted ? 0 : performance.now() + SAMPLE_MS;
    });
    return this.pending;
  }

  pause() {
    this.controller?.abort();
    this.baseline = undefined;
    this.next = 0;
  }

  private async observe(instanceId: string, hostId: string, signal: AbortSignal) {
    const previous = this.baseline;
    this.baseline = undefined;
    let status;
    try {
      status = await (await clientForHost(hostId)).status({ instanceId }, { signal, timeoutMs: STATUS_TIMEOUT_MS });
    } catch {
      // Preserve a gap on host failure. A counter delta must never span the outage.
      return;
    }
    if (signal.aborted || !status.running || status.cpuUsageUsec === undefined || status.ramBytes === undefined) return;
    const time = performance.now();
    const cpu = status.cpuUsageUsec;
    this.baseline = { time, cpu, hostId };
    if (!previous || previous.hostId !== hostId || cpu < previous.cpu || time <= previous.time) return;
    const at = Date.now();
    if (at <= (this.samples.at(-1)?.at ?? 0)) return;
    this.samples.push({ at, usage: {
      measuredAt: new Date(at).toISOString(),
      cpuCores: Number(cpu - previous.cpu) / ((time - previous.time) * 1000),
      ramBytes: status.ramBytes,
      diskBytes: status.diskUsedBytes,
    } });
    this.prune();
  }
}

const histories = new Map<string, History>();

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

/**
 * @param instanceId Cloud instance whose host counters should be sampled.
 * @param signal Cancellation of this individual subscription.
 * @param viewer Resolves the current identity and permissions on every update.
 * @yields Retained observations from the last hour, then only newer samples.
 */
export async function* watchMetrics(instanceId: string, signal: AbortSignal, viewer: () => Promise<{ id: string; role: string }>)
  : AsyncGenerator<MessageInitShape<typeof WatchInstanceMetricsResponseSchema>, void> {
  if (!instanceId) throw new ApiError("invalid_request", "An instance ID is required");
  async function authorize() {
    const { instances } = await instancesFor(await viewer());
    const instance = instances.find(item => item.id === instanceId);
    if (!instance) throw new ApiError("permission", "Cannot view this instance");
    return instance.hostId;
  }

  if (signal.aborted) return;
  let hostId = await authorize();
  if (signal.aborted) return;
  const history = histories.get(instanceId) ?? new History();
  histories.set(instanceId, history);
  clearTimeout(history.expires);
  history.readers++;
  let released = false;
  function release() {
    if (released) return;
    released = true;
    if (--history.readers > 0) return;
    history.pause();
    history.expires = setTimeout(() => histories.delete(instanceId), HISTORY_MS);
    history.expires.unref();
  }
  signal.addEventListener("abort", release, { once: true });
  try {
    history.prune();
    let cursor = history.samples.at(-1)?.at ?? 0;
    yield { snapshot: true, samples: history.samples.map(row => row.usage) };
    while (!signal.aborted) {
      const delay = history.next - performance.now();
      if (delay > 0) await wait(delay, signal);
      if (signal.aborted) return;
      await history.sample(instanceId, hostId);
      if (signal.aborted) return;
      hostId = await authorize();
      if (signal.aborted) return;
      history.prune();
      const updates = history.samples.filter(row => row.at > cursor);
      if (!updates.length) continue;
      cursor = updates.at(-1)!.at;
      yield { snapshot: false, samples: updates.map(row => row.usage) };
    }
  } finally {
    signal.removeEventListener("abort", release);
    release();
  }
}
