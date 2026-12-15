import { globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path/posix";
import ts from "typescript";
import { expect, test } from "vitest";

function allowed(file: string, path: string, typeOnly: boolean): boolean {
  const layer = file.split("/")[0];
  if (!path.startsWith(".")) {
    return !((layer === "http" || layer === "rpc") && path.split("/")[0] === "drizzle-orm");
  }

  const target = join(dirname(file), path);
  const dependency = target.split("/")[0];
  if (layer === dependency) return true;
  if (layer === "lib" || layer === "db") return target === "env.ts";
  if (dependency === "http") return false;
  if (dependency === "rpc") return file === "http/routes/rpc.ts" || file === "http/plugins/bootstrap.ts";
  if (layer === "gateway" && dependency === "services") return typeOnly;
  if ((layer === "http" || layer === "rpc") && dependency === "db") {
    return file === "http/plugins/bootstrap.ts" || file === "rpc/fetch.ts";
  }
  return true;
}

test("domain logic, transport adapters and shared primitives respect dependency direction", () => {
  const violations: string[] = [];
  const graph = new Map<string, string[]>();
  for (const path of globSync("**/*.ts", { cwd: "src", exclude: ["gen/**"] })) {
    const file = path.replaceAll("\\", "/");
    const dependencies: string[] = [];
    graph.set(file, dependencies);
    const source = ts.createSourceFile(file, readFileSync(join("src", file), "utf8"), ts.ScriptTarget.Latest);
    function inspect(node: ts.Node): void {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        const specifier = node.moduleSpecifier;
        const typeOnly = ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly : node.isTypeOnly;
        if (specifier && ts.isStringLiteral(specifier)) {
          if (!allowed(file, specifier.text, !!typeOnly)) violations.push(`${file} → ${specifier.text}`);
          if (!typeOnly && specifier.text.startsWith(".")) dependencies.push(join(dirname(file), specifier.text));
        }
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const path = node.arguments[0];
        if (path && ts.isStringLiteral(path) && !allowed(file, path.text, false)) violations.push(`${file} → ${path.text}`);
      }
      ts.forEachChild(node, inspect);
    }
    inspect(source);
  }
  const visited = new Set<string>();
  function visit(file: string, stack: string[]): void {
    if (stack.includes(file)) violations.push([...stack.slice(stack.indexOf(file)), file].join(" → "));
    if (visited.has(file)) return;
    visited.add(file);
    for (const dependency of graph.get(file) ?? []) visit(dependency, [...stack, file]);
  }
  expect(graph.has("bootstrap.ts")).toBe(true);
  for (const file of graph.keys()) visit(file, []);
  expect(violations).toEqual([]);
});
