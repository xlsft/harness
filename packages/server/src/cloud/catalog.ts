import { software } from "./software.ts";
import { ensureDb } from "../db/index.ts";
import { refreshFleet } from "./inventory.ts";

const IMAGES = [
  { id: "ubuntu-26.04", name: "Ubuntu 26.04" },
  { id: "ubuntu-24.04", name: "Ubuntu 24.04" },
  { id: "debian-12", name: "Debian 12" },
  { id: "debian-13", name: "Debian 13" },
];

/** Returns the engines for registration and images currently supported by the host fleet.
 * @param signal Discards the shared probe if the caller disconnects.
 */
export async function getCatalog(signal: AbortSignal) {
  await ensureDb();
  signal.throwIfAborted();
  const reports = [...(await refreshFleet()).values()];
  const available = reports.flatMap(report => report?.imageIds ?? []);
  const podman = reports.some(report => report?.supportsPodman && report.imageIds.includes("debian-13"));
  signal.throwIfAborted();
  return {
    software: software.map(item => item.id === "podman" && !podman
      ? { ...item, available: false, unavailableReason: "No ready host supports Podman" }
      : item),
    engines: [{ id: "gvisor", name: "gVisor", available: true }],
    images: IMAGES.map((image) => ({
      ...image,
      available: available.includes(image.id),
      unavailableReason: available.includes(image.id) ? "" : "No ready host supports this image",
    })),
  };
}
