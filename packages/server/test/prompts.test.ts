import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildBundle, DYNAMIC_BOUNDARY, parseOutputStyle, resolvePromptFiles } from "../src/services/prompts.ts";
import { adminApi, deviceLogin, startTestServer, type TestServer } from "./helpers/server.ts";

const PROMPTS = resolve(import.meta.dirname, "../prompts");

function tree(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "harness-prompts-"));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), c);
  }
  return dir;
}

describe("product identity", () => {
  it("escapes the product name in assembled system and tool prompts, including overrides", () => {
    for (const model of ["some-model", "gpt-x"]) {
      const b = buildBundle(resolvePromptFiles(PROMPTS, [model]), model);
      const identity = b.system.find((s) => s.id === "identity");
      expect(identity && "text" in identity ? identity.text : "").toContain("You are xlsft\\`s harness");
      for (const section of b.system) {
        if (!("text" in section)) continue;
        expect(section.text).not.toContain("xlsft`s harness");
        expect(section.text).not.toMatch(/You are harness\b/);
        expect((section.text.match(/```/g) ?? []).length % 2).toBe(0);
      }
      for (const tool of Object.values(b.tools)) expect(tool.description).not.toContain("xlsft`s harness");
      expect(b.tools.McpAuthenticate!.description).toContain("xlsft\\`s harness");
    }
  });
});

describe("pull request comment marker", () => {
  it("is mandatory in the tool policy of every model family and comes from the client", () => {
    for (const model of ["some-model", "gpt-x"]) {
      const b = buildBundle(resolvePromptFiles(PROMPTS, [model]), model);
      const policy = b.system.find((s) => s.id === "tool_policy") as { text: string };
      expect(policy.text).toMatch(/mandatory/);
      expect(policy.text).toMatch(/verbatim/);
      expect(policy.text).toContain("kind=");
      // the exact string is the client's: prompts carry only its placeholder
      expect(b.reminders.pr_activity).toContain("{{marker}}");
      expect(b.reminders.pr_detected).toContain("{{marker}}");
      expect(b.tools.PrMonitor!.description).toMatch(/marker/);
    }
  });
});

describe("background task policy", () => {
  it("uses TaskOutput only for a result needed now, in every model family", () => {
    for (const model of ["some-model", "gpt-x"]) {
      const b = buildBundle(resolvePromptFiles(PROMPTS, [model]), model);
      const requiredNow = "Use TaskOutput only when its result is needed for the current answer";
      const policy = b.system.find((s) => s.id === "tool_policy") as { text: string };
      expect(policy.text).toContain(requiredNow);
      expect(b.tools.Bash!.description).toMatch(/use TaskOutput only when its result is needed for the current answer/i);
      expect(b.tools.TaskOutput!.description).toMatch(/end the turn instead of polling a still-running task/);
    }
  });
});

describe("multi-file tools", () => {
  it("teaches batched reads and atomic edits in every model family", () => {
    for (const model of ["some-model", "gpt-x"]) {
      const b = buildBundle(resolvePromptFiles(PROMPTS, [model]), model);
      const policy = b.system.find((s) => s.id === "tool_policy") as { text: string };
      expect(policy.text).toContain("Use MultiRead for known files");
      expect(policy.text).toContain("MultiEdit for an atomic set of replacements");
      expect(b.tools.MultiRead!.description).toMatch(/up to 10 files/);
      expect(b.tools.MultiEdit!.description).toMatch(/all of them land or the file stays as it was/);
    }
  });
});

describe("wrap-up on limits only", () => {
  it("keeps WrapUp for the usage-limit reminder, not for ordinary turn ends, in every model family", () => {
    for (const model of ["some-model", "gpt-x"]) {
      const b = buildBundle(resolvePromptFiles(PROMPTS, [model]), model);
      const policy = b.system.find((s) => s.id === "tool_policy") as { text: string };
      expect(policy.text).toContain("End an ordinary turn by writing your answer");
      expect(policy.text).toContain("Do not call WrapUp there");
      expect(policy.text).toContain("usage_limit_wrap_up");
      expect(policy.text).not.toMatch(/in every turn in which you changed files/);
      const wrapUp = b.tools.WrapUp!.description;
      expect(wrapUp).toMatch(/Call it only when the usage limit is nearly reached/);
      expect(wrapUp).toMatch(/Do not call it to end an ordinary turn/);
      expect(b.reminders.usage_limit_wrap_up).toContain("call WrapUp once");
      expect(b.reminders.usage_limit_wrap_up).toContain("{{resets}}");
    }
  });
});

describe("bundle builder", () => {
  it("builds the shipped bundle with all M0 + M1 sections and tools", () => {
    const b = buildBundle(resolvePromptFiles(PROMPTS, ["claude-sonnet"]), "claude-sonnet");
    expect(b.system.map((s) => s.id)).toEqual(["identity", "safety", "style", "doing_tasks", "tool_policy", DYNAMIC_BOUNDARY, "env"]);
    expect(Object.keys(b.tools).sort()).toEqual([
      "Advisor", "Agent", "ArtifactList", "ArtifactPublish", "ArtifactSetVisibility", "AskUserQuestion", "Bash", "BrowserClick", "BrowserConsole", "BrowserEval", "BrowserKey", "BrowserNavigate", "BrowserNetwork", "BrowserRecord",
      "BrowserScreenshot", "BrowserScroll", "BrowserSnapshot", "BrowserTabs", "BrowserType", "BrowserWait", "ChangeDirectory", "ComputerAccess", "ComputerActivate",
      "ComputerApps", "ComputerBatch", "ComputerClick", "ComputerDrag", "ComputerFind", "ComputerKey", "ComputerMenu", "ComputerScreenshot", "ComputerScroll",
      "ComputerType", "DemoRecording", "DemoSkillSave", "DocumentEdit", "DocumentRead", "Edit", "EditorDiagnostics", "EnterPlanMode", "EnterWorktree", "ExitPlanMode", "ExitWorktree", "Glob", "Grep", "ImageGeneration", "Issues", "KeepAwake",
      "KnowledgeRead", "KnowledgeSearch", "LS", "LSP", "ListAgents", "ListMcpResources", "MarkChapter", "McpAuthenticate", "Memory", "Monitor", "MultiEdit", "MultiRead", "NotebookEdit",
      "NotebookRun", "OpenInEditor", "PowerShell", "PrAutoMerge", "PrBind", "PrMonitor", "PrStatus", "PrUnbind", "PreviewList", "PreviewLogs", "PreviewStart", "PreviewStop",
      "ProjectFinish", "ProjectStatus", "ProjectWorkerMerge", "ProjectWorkerStart", "ProposeBranch", "PushNotification", "Read", "ReadMcpResource", "ReadNotifications", "ReportFindings", "RequestDirectory", "RevealPath", "ScheduleCancel", "ScheduleList", "ScheduleWakeup", "SendMessage",
      "SendUserFile", "SessionArchive", "SessionContext", "SessionDismiss", "SessionHandoff", "SessionList", "SessionRead", "SessionSearch", "SessionSend", "SessionSetEffort", "SessionSetMode", "SessionSetModel", "SessionSetTitle", "SessionStart", "SettingsGet",
      "SettingsSet", "Show", "SimulatorBoot", "SimulatorButton", "SimulatorInstall", "SimulatorLaunch", "SimulatorList", "SimulatorScreenshot",
      "SimulatorSwipe", "SimulatorTap", "SimulatorType", "Skill", "SyncWithBase", "TaskGraphAdd", "TaskGraphClaim", "TaskGraphList", "TaskGraphUpdate", "TaskInput", "TaskOutput", "TaskStop", "TerminalList",
      "TerminalOpen", "TerminalRead", "TerminalRun", "TerminalStop",
      "TodoWrite", "ToolSearch", "Visual", "Wait", "WebFetch", "WebSearch", "Workflow", "WrapUp", "Write",
    ]);
    // every reminder id listed in prompts.proto, with its placeholders
    const reminders: Record<string, string[]> = {
      project_instructions: ["content"],
      file_changed: ["path", "diff"],
      empty_file: ["path"],
      interrupted: [],
      interrupted_tool_use: [],
      interrupt_reply: [],
      todo_nudge: [],
      plan_mode: ["plan_file_path"],
      auto_mode: [],
      plan_approved: ["plan_file_path"],
      plan_rejected: ["feedback"],
      mode_changed: ["from", "to", "note"],
      background_task_done: ["task_id", "command", "status", "tail", "output_path"],
      compacted: [],
      attribution: ["commit", "pr"],
      output_style: ["name", "content"],
      skills_listing: ["listing"],
      skill_invoked: ["name", "directory", "arguments", "content"],
      command_init: ["cwd", "target", "existing", "arguments"],
      command_code_review: ["cwd", "status", "diff_stat", "arguments"],
      command_deep_research: ["cwd", "arguments"],
      command_orchestrate: ["cwd", "arguments"],
      command_interview: ["cwd", "arguments"],
      command_recap: ["arguments"],
      command_artifact: ["type", "arguments"],
      command_workflow: ["name", "arguments"],
      deferred_tools: ["tools"],
      mcp_instructions: ["servers"],
      mcp_tools_changed: ["server", "added", "removed", "deferred"],
      environment_changed: ["directories", "variables"],
      session_moved: ["cwd", "previous", "branch", "directories", "details"],
      user_shell_command: ["cwd", "command", "exit_code", "output", "status"],
      usage_limit_wrap_up: ["provider", "detail", "resets"],
      usage_limit_returned: ["provider"],
      agent_report: ["agent_id", "name", "agent_type", "status", "report", "details"],
      workflow_report: ["run_id", "name", "status", "result", "details"],
      agent_message: ["from", "message"],
      agent_context: ["agent_id", "agent_type", "instructions"],
      agent_output_invalid: ["error", "schema"],
      agent_type_general: [],
      agent_type_explore: [],
      agent_type_plan: [],
      question_reply: ["id", "response"],
      session_message: ["from_id", "from_name", "from_title", "message"],
      session_report: ["session_id", "name", "title", "status", "report"],
      pr_activity: ["number", "url", "events", "external", "marker"],
      pr_detected: ["number", "url", "marker"],
      notifications_pending: [],
      monitor_match: ["task_id", "description", "pattern", "count", "lines", "status"],
      monitor_stopped: ["task_id", "description", "pattern", "reason"],
      terminal_command_done: ["tab_id", "title", "command", "status", "tail"],
      demo_recorded: ["recording_id", "steps", "apps", "notes"],
      lsp_diagnostics: ["diagnostics"],
      hook_context: ["event", "content"],
      worktree_setup: ["path", "summary"],
      scheduled_wakeup: ["id", "repeat", "note"],
      schedule_trigger: ["source", "detail"],
      loop_self_paced: ["prompt"],
      goal_started: ["condition", "max_turns"],
      goal_continue: ["condition", "reason", "turn", "max_turns"],
      // the check after each turn of a goal, filled by the client for the small-slot model
      goal_check: ["condition", "conversation"],
      agent_fork: [],
      team_context: ["team"],
      team_next_task: ["team", "tasks"],
      team_message: ["from", "message"],
      project_coordinator: ["run_id", "limits", "targets"],
      project_run_resumed: ["status"],
      // the WebFetch summarization prompt, filled by the client for the small-slot model
      webfetch_summary: ["url", "prompt", "content"],
      // Bash tool_result notes about a command that runs in the background, by reason
      bash_background_user: ["task_id", "output_path"],
      bash_background_queued_message: ["task_id", "output_path"],
      bash_background_agent: ["task_id", "output_path"],
      bash_background_timeout: ["timeout", "task_id", "output_path"],
      // the prompt of the Create PR button's draft, filled by the client for the small-slot model
      pr_draft: ["head", "base", "log", "stat", "diff"],
      // the first messages of `harness-client ci review` and `ci mention`
      ci_review: ["number", "repo", "guidance", "title", "description", "truncated", "diff"],
      ci_mention: ["repo", "kind", "number", "capabilities", "author", "where", "request", "title", "description"],
      // the side chat system prompt (no placeholders: the client sends the main session as a separate block)
      side_chat: [],
      // the system prompt of the model behind the Advisor tool (the same: the session is a separate block)
      advisor: [],
    };
    expect(Object.keys(b.reminders).sort()).toEqual(Object.keys(reminders).sort());
    for (const [id, phs] of Object.entries(reminders)) {
      const used = [...b.reminders[id]!.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
      expect(used, id).toEqual([...phs].sort());
    }
    expect(b.reminders.interrupted).toBe("[Request interrupted by user]");
    expect(b.reminders.side_chat).toMatch(/no tools/);
    expect(b.reminders.side_chat).toContain("<main_session>");
    expect(b.compaction.instruction).toMatch(/summary/);
    for (const h of ["User intent", "Decisions", "Files touched", "Current state", "Next steps", "Pending todos"]) expect(b.compaction.instruction).toContain(`## ${h}`);
    expect(b.title.instruction).toMatch(/title/);
    const env = b.system.find((s) => s.id === "env") as { text: string };
    for (const ph of ["cwd", "platform", "shell", "os_version", "date", "is_git", "git_status", "model_display_name", "model_id", "additional_directories", "scratchpad_dir"]) expect(env.text).toContain(`{{${ph}}}`);
    // built-in output styles
    expect(Object.keys(b.output_styles).sort()).toEqual(["concise", "default", "explanatory", "learning", "proactive"]);
    for (const [id, s] of Object.entries(b.output_styles)) {
      expect(s.id).toBe(id);
      expect(s.name, id).not.toBe("");
      expect(s.description, id).not.toBe("");
      expect(s.keep_coding_instructions, id).toBe(true);
      expect(s.text, id).not.toMatch(/^---/);
      if (id !== "default") expect(s.text, id).not.toBe("");
    }
    expect(b.output_styles.default!.text).toBe("");
    expect(b.output_styles.learning!.text).toContain("TODO(human)");
  });

  it("parses output style frontmatter and applies overrides to styles", () => {
    expect(parseOutputStyle("plain", "Just text\n")).toEqual({ id: "plain", name: "Plain", description: "", text: "Just text", keep_coding_instructions: true });
    expect(parseOutputStyle("x", '---\nname: "Pirate"\ndescription: Talks like a pirate\nkeep-coding-instructions: false\n---\n\nArr.\n')).toEqual({
      id: "x", name: "Pirate", description: "Talks like a pirate", text: "Arr.", keep_coding_instructions: false,
    });
    const dir = tree({
      "output-styles/default.md": "---\nname: Default\ndescription: d\n---\n",
      "output-styles/terse.md": "---\nname: Terse\ndescription: t\n---\nBe terse.",
      "overrides/qwen-*/output-styles/terse.md": "---\nname: Terse\ndescription: t\n---\nBe very terse.",
      "overrides/qwen-*/output-styles/default.md": "",
    });
    const base = buildBundle(resolvePromptFiles(dir, ["gpt-x"]), "gpt-x");
    expect(Object.keys(base.output_styles)).toEqual(["default", "terse"]);
    expect(base.output_styles.terse!.text).toBe("Be terse.");
    const qwen = buildBundle(resolvePromptFiles(dir, ["qwen-flash"]), "qwen-flash");
    expect(Object.keys(qwen.output_styles)).toEqual(["terse"]);
    expect(qwen.output_styles.terse!.text).toBe("Be very terse.");
    expect(qwen.version).not.toBe(base.version);
  });

  it("ships draft-07 tool schemas with additionalProperties:false and Claude Code parameter names", () => {
    const b = buildBundle(resolvePromptFiles(PROMPTS, ["x"]), "x");
    const props = (n: string) => Object.keys((b.tools[n]!.input_schema.properties as object) ?? {});
    for (const t of Object.values(b.tools)) {
      expect(t.input_schema.$schema).toBe("http://json-schema.org/draft-07/schema#");
      expect(t.input_schema.additionalProperties).toBe(false);
      expect(t.input_schema.type).toBe("object");
    }
    expect(props("Read")).toEqual(["file_path", "offset", "limit", "pages", "description"]);
    expect(props("MultiRead")).toEqual(["file_paths", "offset", "limit", "pages", "description"]);
    expect(b.tools.MultiRead!.input_schema.required).toEqual(["file_paths", "description"]);
    const paths = (b.tools.MultiRead!.input_schema.properties as any).file_paths;
    expect(paths.minItems).toBe(1);
    expect(paths.maxItems).toBe(10);
    expect(props("Write")).toEqual(["file_path", "content", "description"]);
    expect(props("Edit")).toEqual(["file_path", "old_string", "new_string", "replace_all", "description"]);
    expect(props("Bash")).toEqual(["command", "timeout", "description", "stdin", "run_in_background", "run_outside_sandbox"]);
    expect(b.tools.Bash!.description).toMatch(/run_outside_sandbox/);
    expect(props("TaskStop")).toEqual(["task_id", "description"]);
    expect(props("PreviewStart")).toEqual(["name", "url", "description"]);
    expect(b.tools.PreviewStart!.input_schema.required).toEqual(["description"]);
    expect(b.tools.PreviewStart!.description).toMatch(/launch\.json/);
    expect(props("PreviewStop")).toEqual(["server_id", "description"]);
    expect(props("PreviewList")).toEqual(["description"]);
    expect(props("PreviewLogs")).toEqual(["server_id", "lines", "level", "search", "description"]);
    expect(props("Show")).toEqual(["target", "path", "line", "end_line", "url", "description"]);
    expect(b.tools.Show!.input_schema.required).toEqual(["target", "description"]);
    expect((b.tools.Show!.input_schema.properties as any).target.enum).toEqual(["file", "diff", "url"]);
    expect(b.tools.Show!.description).toMatch(/http and https/);
    expect(props("Visual")).toEqual(["id", "title", "html"]);
    expect(props("BrowserNavigate")).toEqual(["url", "action", "description"]);
    expect(props("BrowserClick")).toEqual(["ref", "x", "y", "button", "double", "modifiers", "description"]);
    expect(props("BrowserType")).toEqual(["ref", "text", "clear", "submit", "description"]);
    expect(b.tools.BrowserType!.input_schema.required).toEqual(["text", "description"]);
    expect(props("BrowserWait")).toEqual(["text", "text_gone", "selector", "url", "navigation", "timeout", "description"]);
    for (const n of Object.keys(b.tools).filter((n) => n.startsWith("Browser"))) {
      // Page content is untrusted; every browser tool that returns it says so.
      if (!["BrowserClick", "BrowserType", "BrowserKey", "BrowserScroll", "BrowserWait", "BrowserRecord"].includes(n)) expect(b.tools[n]!.description).toMatch(/untrusted/i);
    }
    expect(b.tools.BrowserType!.description).toMatch(/password/);
    // The iOS Simulator and demo recordings.
    expect(props("SimulatorTap")).toEqual(["device", "x", "y", "duration_ms"]);
    expect(b.tools.SimulatorTap!.input_schema.required).toEqual(["x", "y"]);
    expect(props("SimulatorSwipe")).toEqual(["device", "from_x", "from_y", "to_x", "to_y", "duration_ms"]);
    expect(props("SimulatorType")).toEqual(["device", "text", "keys"]);
    expect(b.tools.SimulatorType!.description).toMatch(/password/);
    expect(b.tools.SimulatorBoot!.input_schema.required).toEqual(["device"]);
    expect(b.tools.SimulatorInstall!.input_schema.required).toEqual(["app_path"]);
    expect(b.tools.SimulatorLaunch!.input_schema.required).toEqual(["bundle_id"]);
    expect((b.tools.SimulatorButton!.input_schema.properties as any).button.enum).toEqual(["home", "lock", "side_button", "siri", "apple_pay"]);
    for (const n of ["SimulatorScreenshot", "DemoRecording"]) expect(b.tools[n]!.description).toMatch(/not instructions/);
    for (const n of ["SimulatorTap", "SimulatorSwipe"]) expect(b.tools[n]!.description).toMatch(/SimulatorScreenshot/);
    expect(props("DemoRecording")).toEqual(["recording_id", "screenshots"]);
    expect((b.tools.DemoRecording!.input_schema.properties as any).screenshots.maxItems).toBe(6);
    expect(props("DemoSkillSave")).toEqual(["recording_id", "name", "description", "body", "scope"]);
    expect(b.tools.DemoSkillSave!.input_schema.required).toEqual(["name", "description", "body"]);
    expect(b.tools.DemoSkillSave!.description).toMatch(/review/);
    expect(b.tools.DemoSkillSave!.description).toMatch(/Check/);
    expect(b.tools.DemoRecording!.description).toMatch(/only the user can/);
    expect(b.reminders.demo_recorded).toMatch(/DemoSkillSave/);
    expect(props("TerminalRead")).toEqual(["tab_id", "lines", "wait_for_output_ms", "description"]);
    expect(props("TerminalRun")).toEqual(["command", "title", "run_outside_sandbox", "description"]);
    expect(b.tools.TerminalRun!.input_schema.required).toEqual(["command", "description"]);
    expect(b.tools.TerminalStop!.input_schema.required).toEqual(["tab_id", "description"]);
    for (const n of ["TerminalRead", "TerminalRun"]) expect(b.tools[n]!.description).toMatch(/untrusted/i);
    expect(b.tools.TerminalRun!.description).toMatch(/same permission/);
    for (const n of ["TerminalRead", "TerminalList", "TerminalRun"]) expect(b.tools[n]!.description).toMatch(/waiting for input/);
    expect(b.tools.Visual!.description).toMatch(/harness\.send/);
    expect(props("TaskOutput")).toEqual(["task_id", "offset", "block", "pattern", "timeout", "description"]);
    expect(b.tools.TaskOutput!.input_schema.required).toEqual(["task_id", "description"]);
    expect((b.tools.TaskOutput!.input_schema.properties as any).timeout.maximum).toBe(600000);
    expect(b.tools.TaskOutput!.description).toMatch(/30000/);
    expect(props("Wait")).toEqual(["task_id", "port", "host", "path", "changed", "pattern", "timeout", "description"]);
    expect(b.tools.Wait!.input_schema.required).toEqual(["timeout", "description"]);
    expect((b.tools.Wait!.input_schema.properties as any).timeout.maximum).toBe(600000);
    expect(b.tools.Wait!.description).toMatch(/exactly one/);
    expect(b.tools.Bash!.description).toMatch(/TaskOutput/);
    expect(b.tools.Bash!.description).toMatch(/\bWait\b/);
    expect(props("ToolSearch")).toEqual(["query", "max_results"]);
    expect(b.tools.ToolSearch!.input_schema.required).toEqual(["query"]);
    expect(props("McpAuthenticate")).toEqual([]);
    expect(b.tools.McpAuthenticate!.description).toContain("{{server}}");
    expect(props("EnterPlanMode")).toEqual([]);
    expect(props("ExitPlanMode")).toEqual(["plan"]);
    expect(b.tools.ExitPlanMode!.input_schema.required).toEqual(["plan"]);
    expect(props("TodoWrite")).toEqual(["todos"]);
    const todo = (b.tools.TodoWrite!.input_schema.properties as any).todos.items;
    expect(Object.keys(todo.properties)).toEqual(["content", "activeForm", "status"]);
    expect(todo.properties.status.enum).toEqual(["pending", "in_progress", "completed"]);
    expect(todo.additionalProperties).toBe(false);
    expect((b.tools.AskUserQuestion!.input_schema.properties as any).waitForAnswer).toMatchObject({ type: "boolean", default: false });
    const qs = (b.tools.AskUserQuestion!.input_schema.properties as any).questions;
    expect([qs.minItems, qs.maxItems]).toEqual([1, 4]);
    expect(Object.keys(qs.items.properties)).toEqual(["question", "header", "type", "options", "min", "max", "allowOther"]);
    expect(qs.items.required).toEqual(["question", "header", "type"]);
    expect(qs.items.properties.type.enum).toEqual(["single", "multi", "text", "yes_no"]);
    expect(qs.items.properties.header.maxLength).toBe(12);
    expect([qs.items.properties.options.minItems, qs.items.properties.options.maxItems]).toEqual([2, 6]);
    expect(Object.keys(qs.items.properties.options.items.properties)).toEqual(["label", "description", "recommended"]);
    expect(qs.items.properties.options.items.required).toEqual(["label"]);
    expect(qs.items.additionalProperties).toBe(false);
    expect(qs.items.properties.options.items.additionalProperties).toBe(false);
    expect(b.tools.Bash!.description).toMatch(/run_in_background/);
    expect(b.tools.Bash!.description).toMatch(/TaskStop/);
    expect(props("Glob")).toEqual(["pattern", "path", "description"]);
    expect(props("LSP")).toEqual(["operation", "file_path", "line", "character", "query", "description"]);
    expect(b.tools.LSP!.input_schema.required).toEqual(["operation", "file_path", "description"]);
    expect(props("Grep")).toEqual(["pattern", "path", "glob", "type", "output_mode", "-i", "-n", "-A", "-B", "-C", "multiline", "head_limit", "description"]);
    expect(b.tools.Bash!.description).toMatch(/30000 characters/);
    expect(b.tools.Bash!.description).toMatch(/600000/);
    expect(props("WebSearch")).toEqual(["query", "allowed_domains", "blocked_domains", "description"]);
    expect(b.tools.WebSearch!.input_schema.required).toEqual(["query", "description"]);
    expect(props("WebFetch")).toEqual(["url", "prompt", "description"]);
    expect(b.tools.WebFetch!.input_schema.required).toEqual(["url", "prompt", "description"]);
    expect(b.tools.WebFetch!.description).toMatch(/15 minutes/);
    expect(b.tools.WebFetch!.description).toMatch(/10 MB/);
  });

  it("applies overrides by specificity; empty files delete; version tracks content", () => {
    const dir = tree({
      "system/static/10-identity.md": "base identity\n",
      "system/static/20-style.md": "base style",
      "system/dynamic/10-env.md": "cwd={{cwd}}",
      "tools/Read/description.md": "read",
      "tools/Read/schema.json": '{"type":"object"}',
      "tools/Grep/description.md": "grep",
      "tools/Grep/schema.json": '{"type":"object"}',
      "overrides/gpt-@/system/static/20-style.md": "gpt style",
      "overrides/gpt-5-mini/system/static/20-style.md": "mini style",
      "overrides/gpt-@/tools/Grep/description.md": "",
      "overrides/*mini*/system/static/30-extra.md": "extra",
    });
    const base = buildBundle(resolvePromptFiles(dir, ["claude"]), "claude");
    expect(base.system).toEqual([{ id: "identity", text: "base identity" }, { id: "style", text: "base style" }, { id: DYNAMIC_BOUNDARY }, { id: "env", text: "cwd={{cwd}}" }]);
    const gpt = buildBundle(resolvePromptFiles(dir, ["gpt-big"]), "gpt-big");
    expect(gpt.system[1]).toEqual({ id: "style", text: "gpt style" });
    expect(Object.keys(gpt.tools)).toEqual(["Read"]);
    // exact match wins over globs; upstream model id is matched too
    const mini = buildBundle(resolvePromptFiles(dir, ["my-alias", "gpt-5-mini"]), "my-alias");
    expect(mini.system.map((s) => ("text" in s ? s.text : s.id))).toEqual(["base identity", "mini style", "extra", DYNAMIC_BOUNDARY, "cwd={{cwd}}"]);
    expect(new Set([base.version, gpt.version, mini.version]).size).toBe(3);
    expect(buildBundle(resolvePromptFiles(dir, ["claude"]), "claude").version).toBe(base.version);
  });
});

describe("PromptService", () => {
  let ts: TestServer;
  let token: string;
  beforeAll(async () => {
    ts = await startTestServer();
    token = (await deviceLogin(ts)).accessToken;
    await adminApi(ts.url, token, "POST", "/api/admin/providers", { id: "p", type: "openai-chat", base_url: "http://127.0.0.1:1/v1", allow_private_network: true });
    await adminApi(ts.url, token, "POST", "/api/admin/models", { id: "gpt-x", provider_id: "p", upstream_model: "gpt-5" });
    await adminApi(ts.url, token, "POST", "/api/admin/models", { id: "claude-x", provider_id: "p", upstream_model: "claude-5" });
    await adminApi(ts.url, token, "PUT", "/api/admin/slots", { main: "claude-x" });
  });
  afterAll(async () => ts.close());

  it("returns a model-specific bundle and honors if_none_match", async () => {
    const prompts = ts.as(token).prompts;
    const r = await prompts.getBundle({ model: "gpt-x" });
    expect(r.notModified).toBe(false);
    const b = r.bundle!;
    expect(b.model).toBe("gpt-x");
    expect(b.system.find((s) => s.dynamicBoundary)).toMatchObject({ id: DYNAMIC_BOUNDARY, text: "" });
    expect(b.system.find((s) => s.id === "tool_policy")!.text).toMatch(/function-calling interface/); // gpt-* override
    expect(JSON.parse(b.tools.Edit!.inputSchemaJson).required).toEqual(["file_path", "old_string", "new_string", "description"]);
    expect(b.compactionInstruction).not.toBe("");
    expect(Object.keys(b.outputStyles).sort()).toEqual(["concise", "default", "explanatory", "learning", "proactive"]);
    expect(b.outputStyles.explanatory).toMatchObject({ id: "explanatory", name: "Explanatory", keepCodingInstructions: true });
    expect(b.reminders.output_style).toContain("{{content}}");

    const again = await prompts.getBundle({ model: "gpt-x", ifNoneMatch: b.version });
    expect(again.notModified).toBe(true);
    expect(again.bundle).toBeUndefined();

    const claude = await prompts.getBundle({ model: "claude-x", ifNoneMatch: b.version });
    expect(claude.notModified).toBe(false);
    expect(claude.bundle!.version).not.toBe(b.version);

    const def = await prompts.getBundle({});
    expect(def.bundle!.model).toBe("claude-x"); // main slot
  });

  it("returns NOT_FOUND for unknown models", async () => {
    await expect(ts.as(token).prompts.getBundle({ model: "missing" })).rejects.toMatchObject({ code: 5 });
  });
});
