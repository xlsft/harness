//! Presentation of device preferences, skills and memory in the transcript.

use harness_locales::tt;
use harness_workspace::{Icon, ToolPresentation, summary, tool_label_with};
use serde_json::Value;

/// Declare the agent's settings and context tools without granting local actions.
pub const TOOLS: &[ToolPresentation] = &[
    ToolPresentation {
        icon: Icon::Named("settings"),
        title: |call| {
            tool_label_with(call, |input| {
                Some(
                    input["key"]
                        .as_str()
                        .unwrap_or_else(|| tt("pane.settings.title"))
                        .into(),
                )
            })
        },
        ..ToolPresentation::exact("settings.get", "SettingsGet")
    },
    ToolPresentation {
        icon: Icon::Named("settings"),
        title: |call| tool_label_with(call, setting),
        ..ToolPresentation::exact("settings.set", "SettingsSet")
    },
    ToolPresentation {
        icon: Icon::Named("sun"),
        title: |call| {
            tool_label_with(call, |input| {
                let label = if input["enabled"].as_bool()? {
                    tt("settings.power.preventSleep")
                } else {
                    tt("settings.power.restoreSleep")
                };
                Some(label.into())
            })
        },
        ..ToolPresentation::exact("settings.awake", "KeepAwake")
    },
    ToolPresentation {
        icon: Icon::Named("page"),
        title: |call| {
            tool_label_with(call, |input| {
                let skill = input["skill"]
                    .as_str()
                    .map(str::to_owned)
                    .or_else(|| summary(call))?;
                let mut label = format!("/{skill}");
                if let Some(args) = input["args"].as_str().filter(|args| !args.is_empty()) {
                    label.push(' ');
                    label.push_str(args);
                }
                Some(label)
            })
        },
        ..ToolPresentation::exact("settings.skill", "Skill")
    },
    ToolPresentation {
        icon: Icon::Named("history"),
        title: |call| tool_label_with(call, memory),
        ..ToolPresentation::exact("settings.memory", "Memory")
    },
];

fn setting(input: &Value) -> Option<String> {
    let key = input["key"].as_str()?.trim();
    let value = match &input["value"] {
        Value::String(value) => value.as_str(),
        Value::Bool(true) => "true",
        Value::Bool(false) => "false",
        _ => return None,
    };
    (!key.is_empty()).then(|| format!("{key} = {value}"))
}

fn memory(input: &Value) -> Option<String> {
    let label = ["command", "name"]
        .into_iter()
        .filter_map(|key| input[key].as_str())
        .filter(|value| !value.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    (!label.is_empty()).then_some(label)
}
