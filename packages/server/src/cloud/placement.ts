import type { schema } from "../db/index.ts";

type Host = typeof schema.cloudHost.$inferSelect;
type Instance = typeof schema.cloudInstance.$inferSelect;
type Limits = Pick<Host, "vcpu" | "ramGib" | "diskGib">;

const RESOURCE_AXES = ["vcpu", "ramGib", "diskGib"] as const;
const RESOURCE_DEFAULT = { vcpu: 2, ramGib: 4, diskGib: 32 };

function empty(): Limits {
  return { vcpu: 0, ramGib: 0, diskGib: 0 };
}

/**
 * @param hostId Host whose reservations are counted.
 * @param instances All reservations including pending operations.
 * @returns Total reserved limits, independent of observed usage.
 */
export function allocated(hostId: string, instances: readonly Instance[]): Limits {
  const total = empty();
  for (const instance of instances) {
    if (instance.hostId !== hostId) continue;
    for (const axis of RESOURCE_AXES) total[axis] += instance[axis];
  }
  return total;
}

function candidates(hosts: readonly Host[], instances: readonly Instance[], editing?: Instance) {
  const spaces = new Map<string, { host: Host; free: Limits }>();
  for (const host of hosts) {
    if (!host.enabled || !host.online || !host.engineId || (editing && host.id !== editing.hostId)) continue;
    spaces.set(host.id, { host, free: { vcpu: host.vcpu, ramGib: host.ramGib, diskGib: host.diskGib } });
  }
  for (const instance of instances) {
    if (editing && instance.id === editing.id) continue;
    const space = spaces.get(instance.hostId);
    if (space) for (const axis of RESOURCE_AXES) space.free[axis] -= instance[axis];
  }
  // A capacity drop must not force a disk shrink or an unrelated resource change.
  if (editing) {
    const space = spaces.get(editing.hostId);
    if (space) for (const axis of RESOURCE_AXES) space.free[axis] = Math.max(space.free[axis], editing[axis]);
  }
  return [...spaces.values()].filter(({ free }) => RESOURCE_AXES.every((axis) => free[axis] > 0));
}

function fits(free: Limits, request: Limits) {
  return RESOURCE_AXES.every((axis) => Number.isInteger(request[axis]) && request[axis] > 0 && request[axis] <= free[axis]);
}

function rank(spaces: ReturnType<typeof candidates>, request: Limits) {
  return spaces.filter(({ free }) => fits(free, request)).map(({ host, free }) => ({
    host, free, score: RESOURCE_AXES.reduce((sum, axis) => sum + (free[axis] - request[axis]) / host[axis], 0),
  })).sort((a, b) => a.score - b.score || a.host.id.localeCompare(b.host.id));
}

/**
 * @param hosts Current host inventory.
 * @param instances All reserved instances.
 * @param requested Required limits on one machine.
 * @returns Eligible host with the least fractional capacity remaining, if any.
 */
export function bestFit(hosts: readonly Host[], instances: readonly Instance[], requested: Limits): Host | undefined {
  return rank(candidates(hosts, instances), requested)[0]?.host;
}

/**
 * @param hosts Current host inventory.
 * @param instances All reserved instances.
 * @param requested Limits to evaluate, omitted on first open.
 * @param editing Existing instance credited exclusively on its current host.
 * @returns Per-axis bounds, a jointly feasible suggestion when possible and admission result.
 */
export function getLimits(hosts: readonly Host[], instances: readonly Instance[], requested?: Limits, editing?: Instance) {
  const spaces = candidates(hosts, instances, editing);
  const minimum = { vcpu: 1, ramGib: 1, diskGib: editing?.diskGib ?? 1 };
  const preferred = requested ?? editing ?? RESOURCE_DEFAULT;
  const maximum = empty();
  const suggested = empty();
  let distance = Infinity;
  for (const { free } of spaces) {
    const loss = RESOURCE_AXES.reduce((sum, axis) => sum + Math.max(0, preferred[axis] - free[axis]) / Math.max(1, preferred[axis]), 0);
    if (loss >= distance) continue;
    distance = loss;
    for (const axis of RESOURCE_AXES) suggested[axis] = Math.max(minimum[axis], Math.min(preferred[axis], free[axis]));
  }
  const target = requested ?? suggested;
  for (const { free } of spaces) {
    for (const axis of RESOURCE_AXES) {
      if (RESOURCE_AXES.every((key) => key === axis || (target[key] >= minimum[key] && target[key] <= free[key]))) {
        maximum[axis] = Math.max(maximum[axis], free[axis]);
      }
    }
  }
  return { minimum, maximum, suggested, fits: fits(target, minimum) && spaces.some(({ free }) => fits(free, target)) };
}

/**
 * @param source Host being disabled.
 * @param hosts Current host inventory, possibly including the source.
 * @param instances All reservations, including those to move.
 * @param policyHosts Hosts capable of enforcing offline instances.
 * @param podmanHosts Hosts compatible with the Podman recipe.
 * @returns Complete preview. Never apply any moves unless ready is true.
 */
export function planEvacuation(source: Host, hosts: readonly Host[], instances: readonly Instance[], policyHosts: ReadonlySet<string> = new Set(), podmanHosts: ReadonlySet<string> = new Set()) {
  const spaces = candidates(hosts.filter((host) => host.id !== source.id && host.engineId === source.engineId), instances);
  const moves = instances.filter((instance) => instance.hostId === source.id)
    .sort((a, b) => b.ramGib - a.ramGib || b.vcpu - a.vcpu || b.diskGib - a.diskGib)
    .map((instance) => ({ instance, destination: undefined as Host | undefined }));
  // A locally best fit can strand a later instance. Try other placements while
  // pruning symmetric destinations and repeated capacity states.
  function destinations(instance: Instance) {
    return rank(spaces.filter(({ host }) => (instance.allowInternet || policyHosts.has(host.id))
      && (!instance.softwareIds.includes("podman") || podmanHosts.has(host.id))), instance);
  }
  const failed = new Set<string>();
  function search(index: number): boolean {
    const move = moves[index];
    if (!move) return true;
    const key = spaces.map(({ host, free }) => [policyHosts.has(host.id), podmanHosts.has(host.id), ...RESOURCE_AXES.map(axis => free[axis])].join(",")).sort().join("/");
    if (failed.has(key)) return false;
    for (const { free, host } of destinations(move.instance)) {
      for (const axis of RESOURCE_AXES) free[axis] -= move.instance[axis];
      if (search(index + 1)) {
        move.destination = host;
        return true;
      }
      for (const axis of RESOURCE_AXES) free[axis] += move.instance[axis];
    }
    failed.add(key);
    return false;
  }
  const total = allocated(source.id, instances);
  const ready = RESOURCE_AXES.every((axis) => spaces.reduce((sum, { free }) => sum + free[axis], 0) >= total[axis]) && search(0);
  if (!ready) {
    for (const move of moves) {
      const target = destinations(move.instance)[0];
      if (!target) continue;
      move.destination = target.host;
      for (const axis of RESOURCE_AXES) target.free[axis] -= move.instance[axis];
    }
  }
  return { ready, moves };
}
