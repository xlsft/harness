//! Desktop, simulator and recorded-demo tool presentations.

use harness_locales::{format_tt, tt};
use harness_workspace::{
    Icon, ToolCall, ToolPresentation, summary, tool_label, tool_label_with, tool_name,
};
use serde_json::Value;

const TYPE_PREVIEW_CHARS: usize = 80;

/// Mouse actions use the pointer icon while staying in the same desktop activity group.
pub const TOOLS: &[ToolPresentation] = &[
    ToolPresentation {
        icon: Icon::Dynamic(|call| match tool_name(call) {
            "ComputerClick" | "ComputerDrag" => Icon::Named("cursor"),
            _ => Icon::Named("monitor"),
        }),
        title: desktop,
        group: |_| Some("computer.use".into()),
        ..ToolPresentation::prefix("computer.use", "Computer")
    },
    ToolPresentation {
        icon: Icon::Named("phone"),
        title: simulator,
        group: |_| Some("computer.simulator".into()),
        ..ToolPresentation::prefix("computer.simulator", "Simulator")
    },
    ToolPresentation {
        icon: Icon::Named("monitor"),
        title: recording,
        ..ToolPresentation::exact("computer.recording", "DemoRecording")
    },
    ToolPresentation {
        icon: Icon::Named("page"),
        title: |call| tool_label(call, &["name"]),
        ..ToolPresentation::exact("computer.skill", "DemoSkillSave")
    },
];

fn preview(input: &Value) -> Option<String> {
    let line = input["text"].as_str()?.lines().next()?;
    Some(format!(
        r#""{}""#,
        line.chars().take(TYPE_PREVIEW_CHARS).collect::<String>()
    ))
}

fn joined(values: &Value, separator: &str) -> Option<String> {
    let items = values
        .as_array()?
        .iter()
        .map(Value::as_str)
        .collect::<Option<Vec<_>>>()?;
    (!items.is_empty()).then(|| items.join(separator))
}

fn desktop(call: ToolCall<'_>) -> Option<String> {
    tool_label_with(call, |input| {
        let app = || input["app"].as_str();
        match tool_name(call) {
            "ComputerAccess" => joined(&input["apps"], ", "),
            "ComputerApps" => Some(tt("tools.computer.localApps").into()),
            "ComputerType" => Some(format!("{}: {}", app()?, preview(input)?)),
            "ComputerKey" => Some(format!("{}: {}", app()?, input["keys"].as_str()?)),
            "ComputerMenu" => Some(format!("{}: {}", app()?, joined(&input["path"], " > ")?)),
            _ => app().map(str::to_owned),
        }
    })
}

fn simulator(call: ToolCall<'_>) -> Option<String> {
    tool_label_with(call, |input| {
        let point = |x: &str, y: &str| -> Option<String> {
            Some(format!("{}, {}", input[x].as_f64()?, input[y].as_f64()?))
        };
        match tool_name(call) {
            "SimulatorList" => Some(
                if input["all"] == true {
                    tt("tools.simulator.allDevices")
                } else {
                    tt("tools.simulator.devices")
                }
                .into(),
            ),
            "SimulatorBoot" | "SimulatorScreenshot" => Some(
                input["device"]
                    .as_str()
                    .filter(|device| !device.is_empty())
                    .map(str::to_owned)
                    .or_else(|| summary(call))
                    .unwrap_or_else(|| tt("tools.simulator.bootedDevice").into()),
            ),
            "SimulatorInstall" => input["app_path"]
                .as_str()?
                .rsplit('/')
                .find(|part| !part.is_empty())
                .map(str::to_owned),
            "SimulatorLaunch" => Some(input["bundle_id"].as_str()?.into()),
            "SimulatorTap" => point("x", "y"),
            "SimulatorSwipe" => Some(format!(
                "{} → {}",
                point("from_x", "from_y")?,
                point("to_x", "to_y")?
            )),
            "SimulatorType" => preview(input).or_else(|| input["keys"].as_str().map(str::to_owned)),
            "SimulatorButton" => Some(input["button"].as_str()?.into()),
            _ => None,
        }
    })
}

fn recording(call: ToolCall<'_>) -> Option<String> {
    tool_label_with(call, |input| {
        let Some(steps) = input["screenshots"]
            .as_array()
            .filter(|steps| !steps.is_empty())
        else {
            return Some(tt("tools.demo.recording").into());
        };
        let indices = steps
            .iter()
            .map(|step| step.as_u64().map(|index| index.to_string()))
            .collect::<Option<Vec<_>>>()?;
        Some(format_tt(
            "tools.demo.selectedSteps",
            &[&indices.join(", ")],
        ))
    })
}
