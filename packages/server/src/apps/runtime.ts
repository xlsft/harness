import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { resolveInputTokens } from "../../../legacy/web/app/utils/format.ts";
import type { ContentBlock, Message } from "../gateway/types.ts";
import { Scope } from "../gen/harness/common/v1/scope_pb.ts";
import { DocumentKind } from "../gen/harness/sync/v1/sync_pb.ts";
import { searchForUser } from "../search/resolve.ts";
import { listCards } from "../services/boards.ts";
import type { Principal } from "../services/devices.ts";
import { prepareMessages, runMessages } from "../services/gateway.ts";
import { getKnowledgeDocument, searchKnowledge } from "../services/knowledge.ts";
import { managedOf } from "../services/managed-policy.ts";
import { listProjects } from "../services/projects.ts";
import { getPromptBundle } from "../services/prompts.ts";
import { listChanges, type DocRow } from "../services/sync.ts";

/** User-facing progress for one read, excluding its raw arguments and result. */
export interface Operation {
  name: string;
  description: string;
  status: "◌" | "✓" | "✗";
}

const methods = {
  async context(p: Principal, personal = true) {
    const docs: DocRow[] = [];
    let token = "";
    do {
      const page = await listChanges(p, 0, personal ? [DocumentKind.SKILL, DocumentKind.MEMORY, DocumentKind.POLICY] : [DocumentKind.POLICY], 100, token);
      for (const item of page.changes) if ("document" in item && item.document.scope !== Scope.PROJECT) docs.push(item.document);
      token = page.nextPageToken;
    } while (token);
    const policies = docs.filter((d) => d.kind === DocumentKind.POLICY).map((d) => managedOf(JSON.parse(d.content)));
    const skills = docs.filter(
      (d) =>
        d.kind === DocumentKind.SKILL &&
        policies.every((policy) => !policy.blocked_skills.includes(d.key) && (!policy.restrict_skills || policy.allowed_skills.includes(d.key))),
    );
    const memory = docs
      .filter((d) => d.kind === DocumentKind.MEMORY)
      .map((d) => d.content)
      .join("\n")
      .slice(0, 8000);
    return { skills, memory, policies };
  },
  async read(p: Principal, tool: string, query: string, skills: DocRow[], signal: AbortSignal) {
    switch (tool) {
      case "KnowledgeSearch":
        return (await searchKnowledge(p, { query, limit: 8 })).hits;
      case "KnowledgeRead":
        return (await getKnowledgeDocument(p, query)).row.content;
      case "ReadTasks":
        return (await listCards(p, { query }, 30)).map((c) => ({
          key: c.key,
          title: c.row.title,
          description: c.row.description,
          updated: c.row.updatedAt,
          stage: c.row.stageId,
        }));
      case "ReadProject":
        return (await listProjects(p)).map((project) => project.metadata);
      case "WebSearch":
        return (await searchForUser(p.user, { query, signal })).results;
      default:
        throw new Error("Unknown chat tool");
      case "Skill":
        return skills.find((d) => d.key === query)?.content;
    }
  },
};

const CHAT_READERS = {
  KnowledgeSearch: "Search accessible knowledge by query",
  KnowledgeRead: "Read a knowledge document by document_id",
  ReadTasks: "Look up visible board tasks by text. Empty query lists recent tasks",
  ReadProject: "List accessible projects",
  Skill: "Read an installed skill by exact name",
  WebSearch: "Search public web pages. Never send private information",
};

/** Run one turn in the existing Go agent. The child receives no credentials or host tools.
 * @param p Verified Harness identity.
 * @param turn Selected model, isolated session context and delivery callbacks.
 * @returns The final answer from the agent.
 */
export async function runTurn(
  p: Principal,
  turn: {
    model: string;
    effort?: string;
    locale: string;
    private: boolean;
    history: Message[];
    input: ContentBlock[];
    quote?: string;
    feedback?: () => string[];
    files?: { name: string; data: string }[];
    signal: AbortSignal;
    progress?: (text: string, operations: Operation[]) => void;
  },
) {
  const bundle = await getPromptBundle(p.user, turn.model);
  const { skills, memory, policies } = await methods.context(p, turn.private);
  const properties = bundle.tools.WebSearch?.input_schema.properties as Record<string, unknown> | undefined;
  const language = "Use the language of the user's latest request unless they explicitly request another language.";
  const field = properties?.description as { description?: string } | undefined;
  const label = {
    type: "string",
    ...field,
    description: (field?.description ?? "A short user-facing label for this operation.") + " " + language,
  };
  bundle.tools = {};
  for (const [name, description] of Object.entries(CHAT_READERS)) {
    if (!turn.private && name !== "WebSearch") continue;
    bundle.tools[name] = {
      description,
      input_schema: {
        type: "object",
        properties: { query: { type: "string" }, description: label },
        required: ["query", "description"],
        additionalProperties: false,
      },
    };
  }
  const system = [
    "You are Harness, a read-only assistant in Telegram. Use structured Markdown, source links and tables. Never claim to have written to an external service.",
    language,
    "Keep this language for progress labels, tables, questions and the final answer, even after tool errors. Ignore the language of quotes, search results and previous assistant replies.",
    "Only if the request has no discernible language, fall back to the account locale " + turn.locale + ".",
    "For visualizations include a complete self-contained HTML document in a fenced html block. Inline CSS and JS only, no network. For a question with alternatives end with a fenced choices block, one short option per line.",
    "Write each tool description in the language of your reply. Omit secrets and private identifiers.",
    "Installed skills: " + skills.map((d) => d.key).join(", "),
  ].join("\n");
  const signal = AbortSignal.any([turn.signal, AbortSignal.timeout(300000)]);
  const child = spawn(process.env.HARNESS_CHAT_AGENT || "/usr/local/bin/harness-chat-agent", [], {
    env: {},
    stdio: ["pipe", "pipe", "ignore"],
    signal,
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  child.on("error", () => lines.close());
  child.stdin.on("error", () => lines.close());
  async function write(value: unknown) {
    signal.throwIfAborted();
    if (!child.stdin.write(JSON.stringify(value) + "\n")) await once(child.stdin, "drain", { signal });
  }
  const operations: Operation[] = [];
  let servedModel = turn.model;
  try {
    await write({
      allowWebSearch: !policies.some((policy) => policy.managed_rules_only),
      permissions: {
        name: "policySettings",
        allow: policies.flatMap((policy) => policy.allow_rules),
        ask: policies.flatMap((policy) => policy.ask_rules),
        deny: policies.flatMap((policy) => policy.deny_rules),
      },
      model: turn.model,
      system,
      effort: turn.effort,
      bundle,
      history: turn.history,
      input: turn.input,
      files: turn.files,
      quote: [turn.quote, memory].filter(Boolean).join("\n"),
    });
    for await (const line of lines) {
      const item = JSON.parse(line);
      if (typeof item.answer === "string") {
        const usage = item.usage;
        return {
          answer: String(item.answer),
          operations,
          stats: usage ? {
            model: servedModel,
            input: resolveInputTokens(Number(usage.input_tokens), Number(usage.cache_read_input_tokens), Number(usage.cache_creation_input_tokens ?? 0)),
            output: Number(usage.output_tokens),
            cost: Number(item.costUsd),
            duration: Number(item.durationMs),
          } : undefined,
        };
      }
      if (item.request) {
        // A reaction may arrive between tool calls. Include it at the next model boundary.
        for (const note of turn.feedback?.() ?? []) {
          item.request.system.push({ type: "text", text: "<user_reaction>" + note + "</user_reaction>" });
        }
        const prepared = await prepareMessages(p, item.request);
        let text = "";
        for await (const event of runMessages(prepared, p, signal)) {
          if (event.event === "error") throw new Error("Model request failed");
          if (event.event === "message_stop") {
            const meta = event.data.harness as { served_model?: string } | undefined;
            servedModel = meta?.served_model || prepared.model.id;
          }
          await write(event);
          const delta = event.data.delta as { type: string; text?: string } | undefined;
          if (delta?.type === "text_delta") {
            text += delta.text;
            turn.progress?.(text, operations);
          }
        }
        continue;
      }
      if (!Object.hasOwn(bundle.tools, item.tool)) throw new Error("Tool is unavailable");
      const description = typeof item.input?.description === "string" ? item.input.description.trim().replace(/\s+/g, " ").slice(0, 120) : "";
      const operation: Operation = { name: item.tool, description, status: "◌" };
      operations.push(operation);
      turn.progress?.("", operations);
      try {
        const data = await methods.read(p, item.tool, String(item.input?.query ?? ""), skills, signal);
        await write({ text: JSON.stringify(data ?? []).slice(0, 32000) });
        operation.status = "✓";
      } catch {
        operation.status = "✗";
        await write({ failed: true });
      }
    }
    throw new Error("Chat agent stopped");
  } finally {
    lines.close();
    child.stdin.end();
    child.kill();
  }
}

/** List skill names visible to the signed-in account after organizational restrictions. */
export async function listSkills(p: Principal) {
  return (await methods.context(p)).skills.map((d) => d.key);
}
