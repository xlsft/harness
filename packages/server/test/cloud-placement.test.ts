import { expect, it } from "vitest";
import { allocated, bestFit, getLimits, planEvacuation } from "../src/cloud/placement.ts";

function limits(vcpu: number, ramGib: number, diskGib: number) {
  return { vcpu, ramGib, diskGib };
}

function host(id: string, vcpu = 8, ramGib = 16, diskGib = 128) {
  return {
    id, name: id, customName: false, enabled: true, online: true, engineId: "gvisor", revision: "1",
    hardwareVcpu: vcpu, hardwareRamGib: ramGib, hardwareDiskGib: diskGib, vcpu, ramGib, diskGib,
  };
}

function instance(id: string, hostId: string, vcpu: number, ramGib: number, diskGib: number) {
  return {
    id, hostId, name: id, vcpu, ramGib, diskGib, imageId: "debian-13", softwareIds: [], groupIds: [], userIds: [],
    operationId: id, revision: "1", state: "provisioning", allowInternet: true,
  };
}

it("reserves pending work, rejects unavailable hosts and minimizes fractional remaining capacity", () => {
  const pending = instance("pending", "a", 4, 8, 64);
  expect(allocated("a", [pending, instance("b", "b", 1, 2, 3)])).toEqual(limits(4, 8, 64));
  const hosts = [host("b", 5, 9, 70), host("a"), { ...host("c"), online: false }, { ...host("d"), enabled: false }];
  expect(bestFit(hosts, [pending], limits(4, 8, 64))?.id).toBe("a");
  expect(bestFit(hosts, [pending], limits(4, 8, 65))?.id).toBe("b");
  expect(bestFit(hosts, [pending], limits(4, 8, 71))).toBeUndefined();
  expect(bestFit(hosts, [], limits(0, 2, 3))).toBeUndefined();
  expect(bestFit([host("b"), host("a")], [], limits(1, 1, 1))?.id).toBe("a");
});

it("computes axis maxima independently, without combining incompatible hosts", () => {
  const hosts = [host("cpu", 8, 4, 32), host("ram", 2, 16, 32), host("disk", 2, 4, 128)];
  expect(getLimits(hosts, [])).toEqual({
    minimum: limits(1, 1, 1), maximum: limits(8, 16, 128), suggested: limits(2, 4, 32), fits: true,
  });
  expect(getLimits(hosts, [], limits(8, 16, 128))).toMatchObject({ maximum: limits(0, 0, 0), fits: false });
  expect(getLimits([host("small", 1, 2, 20)], []).suggested).toEqual(limits(1, 2, 20));
  expect(getLimits([], []).fits).toBe(false);
});

it("credits an edited instance only on its host and never shrinks its disk", () => {
  const editing = instance("edit", "a", 4, 8, 60);
  const instances = [editing, instance("other", "a", 2, 4, 20)];
  const hosts = [host("a"), host("b", 32, 64, 512)];
  expect(getLimits(hosts, instances, undefined, editing)).toEqual({
    minimum: limits(1, 1, 60), maximum: limits(6, 12, 108), suggested: limits(4, 8, 60), fits: true,
  });
  expect(getLimits(hosts, instances, limits(4, 8, 59), editing).fits).toBe(false);
  expect(getLimits(hosts, instances, limits(7, 8, 60), editing).fits).toBe(false);
  const smaller = [host("a", 2, 4, 32)];
  expect(getLimits(smaller, instances, undefined, editing).maximum).toEqual(limits(4, 8, 60));
  expect(bestFit(smaller, instances, limits(1, 1, 1))).toBeUndefined();
});

it("backtracks if the tightest initial choice strands a CPU-heavy guest", () => {
  const source = host("src");
  const hosts = [source, host("a", 4, 5, 10), host("b", 2, 8, 64)];
  const instances = [instance("first", "src", 2, 5, 10), instance("second", "src", 4, 2, 10)];
  const result = planEvacuation(source, hosts, instances);
  expect(result.ready).toBe(true);
  expect(result.moves.map((move) => move.destination?.id)).toEqual(["b", "a"]);
  expect(hosts[1]).toEqual(host("a", 4, 5, 10));
  expect(instances.map((row) => row.hostId)).toEqual(["src", "src"]);
});

it("reports all affected instances when no complete same-engine move exists", () => {
  const source = host("src");
  const hosts = [source, host("small", 4, 8, 60), { ...host("other"), engineId: "other" }];
  const result = planEvacuation(source, hosts, [instance("one", "src", 1, 2, 32), instance("two", "src", 1, 2, 32)]);
  expect(result.ready).toBe(false);
  expect(result.moves.map((move) => move.destination?.id)).toEqual(["small", undefined]);
  expect(planEvacuation(source, [], [])).toEqual({ ready: true, moves: [] });
});

it("keeps policy-capable hosts available for offline guests of equal size", () => {
  const source = host("src");
  const fleet = [source, host("a", 1, 1, 4), host("b", 1, 1, 4)];
  const online = instance("online", "src", 1, 1, 4);
  const offline = { ...instance("offline", "src", 1, 1, 4), allowInternet: false };
  const result = planEvacuation(source, fleet, [online, offline], new Set(["a"]));
  expect(result.ready).toBe(true);
  expect(result.moves.map(move => move.destination?.id)).toEqual(["b", "a"]);
  expect(planEvacuation(source, fleet, [offline]).ready).toBe(false);
});
