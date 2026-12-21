import { eq } from "drizzle-orm";
import { getDb, schema } from "../db/index.ts";
import { newId } from "../lib/ids.ts";
import { getBranding } from "../services/branding.ts";
import { clientForHost } from "./host.ts";

const hosts = schema.cloudHost;
let pending: ReturnType<typeof inspectFleet> | undefined;

/** @returns The inspection report for each ready host, sharing concurrent probes. */
export function refreshFleet() {
  pending ??= inspectFleet().finally(() => { pending = undefined; });
  return pending;
}

async function inspectFleet() {
  const name = (await getBranding()).name.trim() || "Harness";
  await getDb().insert(hosts).values({
    id: "local", name, engineId: "gvisor", enabled: true, revision: newId("rev"), online: false,
    vcpu: 0, ramGib: 0, diskGib: 0, hardwareVcpu: 0, hardwareRamGib: 0, hardwareDiskGib: 0,
  }).onConflictDoNothing();
  const fleet = await getDb().select({ id: hosts.id, revision: hosts.revision }).from(hosts);
  return new Map(await Promise.all(fleet.map(async ({ id, revision }) => [id, await inspect(id, name, revision)] as const)));
}

async function inspect(id: string, branding: string, revision: string) {
  let report;
  try {
    report = await (await clientForHost(id)).inspect({}, { timeoutMs: 3000 });
  } catch {
    // An offline host retains its operator limits and cannot receive new placements.
    report = undefined;
  }
  let ready = report?.engineId === "gvisor" && !report.unavailableReasons.length;
  await getDb().transaction(async tx => {
    const [prev] = await tx.select().from(hosts).where(eq(hosts.id, id)).for("update");
    // A probe started before installation or removal belongs to the old endpoint.
    if (!prev || prev.revision !== revision) {
      ready = false;
      return;
    }
    const data = { ...prev, name: id === "local" && !prev.customName ? branding : prev.name, online: ready };
    if (ready && report) {
      data.hardwareVcpu = report.vcpu;
      data.hardwareRamGib = report.ramGib;
      data.hardwareDiskGib = report.diskCapacityGib || report.diskFreeGib;
      data.vcpu = Math.min(prev.vcpu || report.vcpu, report.vcpu);
      data.ramGib = Math.min(prev.ramGib || report.ramGib, report.ramGib);
      data.diskGib = Math.min(prev.diskGib || Math.floor(data.hardwareDiskGib * 0.9), data.hardwareDiskGib);
    }
    if (JSON.stringify(prev) !== JSON.stringify(data)) {
      await tx.update(hosts).set({ ...data, revision: newId("rev") }).where(eq(hosts.id, id));
    }
  });
  return ready ? report : undefined;
}
