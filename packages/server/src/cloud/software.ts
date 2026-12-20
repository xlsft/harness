import { ApiError } from "../lib/errors.ts";
import type { MessageInitShape } from "@bufbuild/protobuf";
import type { SoftwareSchema } from "../gen/harness/cloud/v1/cloud_pb.ts";

const IMAGE_IDS = ["debian-12", "debian-13", "ubuntu-24.04", "ubuntu-26.04"];
const SUPPORTED = { available: true, imageIds: IMAGE_IDS };

/** Stable server-managed recipes. Clients can only select available IDs. */
export const software: MessageInitShape<typeof SoftwareSchema>[] = [
  { available: false, unavailableReason: "Nested Docker is not supported", id: "docker", name: "Docker", tools: ["Engine", "Buildx", "Compose"] },
  { available: true, imageIds: ["debian-13"], id: "podman", name: "Podman", tools: ["Docker CLI", "Compose"] },
  { ...SUPPORTED, id: "python", name: "Python", tools: ["Python 3", "pip", "venv", "uv", "Ruff", "pytest"] },
  { ...SUPPORTED, id: "js", name: "JavaScript / TypeScript", tools: ["Volta", "Node.js", "npm", "pnpm", "Bun", "tsc"] },
  { ...SUPPORTED, id: "rust", name: "Rust", tools: ["rustup", "rustc", "Cargo", "rustfmt", "Clippy"] },
  { ...SUPPORTED, id: "go", name: "Go", tools: ["Go", "gofmt", "gopls", "Delve"] },
  { ...SUPPORTED, id: "cpp", name: "C / C++", tools: ["GCC", "Clang", "CMake", "Ninja", "GDB"] },
  { ...SUPPORTED, id: "java", name: "Java", tools: ["OpenJDK", "Maven", "Gradle"] },
  { ...SUPPORTED, id: "ruby", name: "Ruby", tools: ["Ruby", "Bundler", "RubyGems"] },
  { ...SUPPORTED, id: "php", name: "PHP", tools: ["PHP CLI", "Composer", "PHPUnit"] },
  { ...SUPPORTED, id: "dotnet", name: ".NET", tools: [".NET SDK", "NuGet"] },
  { ...SUPPORTED, id: "database", name: "Database clients", tools: ["psql", "mysql", "redis-cli", "sqlite3"] },
  { ...SUPPORTED, id: "cli", name: "Command line tools", tools: ["Git", "Git LFS", "curl", "jq", "ripgrep", "tmux"] },
];

/**
 * @param imageId Destination operating system.
 * @param installed Existing bundles retained on edits and reinstalls.
 * @param additions Requested catalog IDs.
 * @returns A validated, additive selection in stable installation order.
 */
export function resolveSoftware(imageId: string, installed: string[], additions: string[]) {
  const ids = new Set([...installed, ...additions]);
  const accepted = software.filter(item => item.id && ids.has(item.id) && item.available && item.imageIds?.includes(imageId));
  if (accepted.length !== ids.size) throw new ApiError("invalid_request", "Unsupported software selection");
  return accepted.map(item => item.id!);
}
