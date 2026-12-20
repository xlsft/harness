import { expect, it } from "vitest";
import { resolveSoftware, software } from "../src/cloud/software.ts";

it("validates additive installations and preserves stable IDs across reinstalls", () => {
  const ids = ["python", "js", "rust", "go", "cpp", "java", "ruby", "php", "dotnet", "database", "cli"];
  for (const image of ["debian-12", "debian-13", "ubuntu-24.04", "ubuntu-26.04"]) {
    expect(resolveSoftware(image, ["cli", "python"], [...ids].reverse())).toEqual(ids);
    expect(resolveSoftware(image, ["python"], [])).toEqual(["python"]);
    expect(resolveSoftware(image, [], [])).toEqual([]);
  }
  expect(software.find(item => item.id === "docker")?.available).toBe(false);
});

it("rejects arbitrary commands, unsupported images and unavailable selections", () => {
  for (const id of ["docker", "Python", "cli; echo 1", "", " apt"]) {
    expect(() => resolveSoftware("debian-13", [], [id])).toThrow("Unsupported software selection");
    expect(() => resolveSoftware("debian-13", [id], [])).toThrow("Unsupported software selection");
  }
  expect(() => resolveSoftware("experimental", [], ["cli"])).toThrow("Unsupported software selection");
});

it("offers Podman only on Debian 13 and never enables nested Docker", () => {
  expect(resolveSoftware("debian-13", [], ["podman"])).toEqual(["podman"]);
  expect(software.find(item => item.id === "podman")).toMatchObject({ tools: ["Docker CLI", "Compose"], imageIds: ["debian-13"] });
  for (const image of ["debian-12", "ubuntu-24.04", "ubuntu-26.04"]) {
    expect(() => resolveSoftware(image, [], ["podman"])).toThrow("Unsupported software selection");
    expect(() => resolveSoftware(image, ["podman"], [])).toThrow("Unsupported software selection");
  }
});
