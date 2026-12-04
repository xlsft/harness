#!/usr/bin/env node
// Selects the newest stable and newest overall signed desktop metadata from the current release and published history.
// Usage: node channels.mjs <dist with latest.json> <history of <tag>/latest.json directories>
import fs from "node:fs";
import path from "node:path";

const [dist, history] = process.argv.slice(2);
if (!dist || !history) throw new Error("usage: channels.mjs <dist> <history>");

function parse(tag) {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*))?$/.exec(tag);
  if (!match) return null;
  return { core: match.slice(1, 4).map(Number), pre: match[4] ? match[4].split(".") : [] };
}

function compare(a, b) {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i];
  if (!a.pre.length || !b.pre.length) return a.pre.length ? (b.pre.length ? 0 : -1) : (b.pre.length ? 1 : 0);
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    if (a.pre[i] === undefined) return -1;
    if (b.pre[i] === undefined) return 1;
    const an = /^\d+$/.test(a.pre[i]), bn = /^\d+$/.test(b.pre[i]);
    if (an && bn && Number(a.pre[i]) !== Number(b.pre[i])) return Number(a.pre[i]) - Number(b.pre[i]);
    if (an !== bn) return an ? -1 : 1;
    if (a.pre[i] !== b.pre[i]) return a.pre[i] < b.pre[i] ? -1 : 1;
  }
  return 0;
}

const releases = [];
function add(tag, file) {
  const parsed = parse(tag);
  if (!parsed || !fs.existsSync(file)) return;
  const metadata = JSON.parse(fs.readFileSync(file, "utf8"));
  if (`v${String(metadata.version).replace(/^v/, "")}` !== tag) throw new Error(`${file}: version does not match ${tag}`);
  releases.push({ tag, parsed, metadata });
}

const currentFile = path.join(dist, "latest.json");
const current = JSON.parse(fs.readFileSync(currentFile, "utf8"));
add(`v${String(current.version).replace(/^v/, "")}`, currentFile);
if (fs.existsSync(history)) {
  for (const tag of fs.readdirSync(history)) add(tag, path.join(history, tag, "latest.json"));
}

function newest(filter) {
  return releases.filter(filter).sort((a, b) => compare(a.parsed, b.parsed)).at(-1);
}
const stable = newest((r) => !r.parsed.pre.length);
const prerelease = newest(() => true);
if (!stable || !prerelease) throw new Error("both stable and prerelease metadata need at least one release");
fs.writeFileSync(path.join(dist, "stable.json"), `${JSON.stringify(stable.metadata, null, 2)}\n`);
fs.writeFileSync(path.join(dist, "prerelease.json"), `${JSON.stringify(prerelease.metadata, null, 2)}\n`);
console.log(`stable: ${stable.tag}; prerelease: ${prerelease.tag}`);
