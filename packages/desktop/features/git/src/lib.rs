//! Worktree, branch and pull request labels for the shared tool card.

use harness_locales::{format_tt, tt};
use harness_workspace::{
    Icon, ToolCall, ToolPresentation, row_only, tool_summary, tool_summary_with,
};

const BRANCH: Icon = Icon::Named("branch");
const PULL_REQUEST: Icon = Icon::Named("pull-request");

/// Register exact wire names so other tools such as PreviewStart remain independent.
pub const TOOLS: &[ToolPresentation] = &[
    ToolPresentation {
        icon: BRANCH,
        body: row_only,
        title: enter_worktree,
        ..ToolPresentation::exact("git.enter", "EnterWorktree")
    },
    ToolPresentation {
        icon: BRANCH,
        body: row_only,
        title: exit_worktree,
        ..ToolPresentation::exact("git.exit", "ExitWorktree")
    },
    ToolPresentation {
        icon: BRANCH,
        body: row_only,
        title: |call| {
            tool_summary_with(call, |input| {
                Some(format_tt("Suggest branch {0}", &[&input["name"].as_str()?]))
            })
        },
        ..ToolPresentation::exact("git.propose", "ProposeBranch")
    },
    ToolPresentation {
        icon: Icon::Diff,
        body: row_only,
        title: |call| {
            tool_summary_with(call, |input| {
                Some(
                    match input["base_ref"].as_str().filter(|base| !base.is_empty()) {
                        Some(base) => format_tt("Sync with {0}", &[&base]),
                        None => tt("Sync with base").into(),
                    },
                )
            })
        },
        ..ToolPresentation::exact("git.sync", "SyncWithBase")
    },
    ToolPresentation {
        icon: PULL_REQUEST,
        title: pull_request,
        ..ToolPresentation::exact("git.status", "PrStatus")
    },
    ToolPresentation {
        icon: PULL_REQUEST,
        title: pull_request,
        ..ToolPresentation::exact("git.bind", "PrBind")
    },
    ToolPresentation {
        icon: PULL_REQUEST,
        title: |call| tool_summary(call, &[]),
        ..ToolPresentation::exact("git.unbind", "PrUnbind")
    },
    ToolPresentation {
        icon: PULL_REQUEST,
        title: |call| {
            tool_summary_with(call, |input| match input["enabled"].as_bool()? {
                true => Some(tt("Watch the pull request").into()),
                false => Some(tt("Stop watching the pull request").into()),
            })
        },
        ..ToolPresentation::exact("git.monitor", "PrMonitor")
    },
    ToolPresentation {
        icon: PULL_REQUEST,
        title: auto_merge,
        ..ToolPresentation::exact("git.auto-merge", "PrAutoMerge")
    },
];

fn enter_worktree(call: ToolCall<'_>) -> Option<String> {
    tool_summary_with(call, |input| {
        let field = |key: &str| input[key].as_str().filter(|s| !s.is_empty());
        Some(match (field("name"), field("base_ref")) {
            (Some(name), Some(base)) => format_tt("Enter worktree {0} from {1}", &[&name, &base]),
            (Some(name), None) => format_tt("Enter worktree {0}", &[&name]),
            (None, Some(base)) => format_tt("Enter worktree from {0}", &[&base]),
            (None, None) => tt("Enter worktree").into(),
        })
    })
}

fn exit_worktree(call: ToolCall<'_>) -> Option<String> {
    tool_summary_with(call, |input| {
        let label = match input["action"].as_str()? {
            "remove" if input["discard_changes"] == true => {
                tt("Remove worktree, discarding changes")
            }
            "remove" => tt("Remove worktree"),
            "keep" => tt("Leave worktree"),
            _ => return None,
        };
        Some(label.into())
    })
}

fn pull_request(call: ToolCall<'_>) -> Option<String> {
    tool_summary_with(call, |input| {
        let target = &input["pr"];
        target
            .as_str()
            .map(str::to_owned)
            .or_else(|| target.as_u64().map(|number| number.to_string()))
    })
}

fn auto_merge(call: ToolCall<'_>) -> Option<String> {
    tool_summary_with(call, |input| {
        if !input["enabled"].as_bool()? {
            return Some(tt("Turn off auto-merge").into());
        }
        Some(
            match input["method"].as_str().filter(|method| !method.is_empty()) {
                Some(method) => format_tt("Turn on auto-merge ({0})", &[&method]),
                None => tt("Turn on auto-merge").into(),
            },
        )
    })
}
