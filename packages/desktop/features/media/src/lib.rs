//! Present destinations, published artifacts and files delivered by the agent.

mod show;

use harness_locales::{format_tt, tt};
use harness_workspace::{
    Action, FileTarget, Icon, ToolCall, ToolPresentation, tool_label, tool_label_with, tool_result,
    with_summary,
};

/// Register media cards independently of any file, diff or browser pane.
pub const TOOLS: &[ToolPresentation] = &[
    show::SHOW,
    image("media.generation", "ImageGeneration"),
    image("media.generate", "ImageGenerate"),
    ToolPresentation {
        icon: Icon::Named("copy"),
        title: |call| {
            Some(with_summary(
                call,
                tool_label(call, &["title", "file_path", "name"])?,
            ))
        },
        ..ToolPresentation::exact("media.publish", "ArtifactPublish")
    },
    ToolPresentation {
        icon: Icon::File,
        title: |call| tool_label_with(call, |input| FileTarget::list(&input["files"])),
        warning: Some(|call| {
            (tool_result(call)?["status"] == "proactive").then(|| tt("sent without asking").into())
        }),
        body: sent_files,
        actions: &[Action::open_file(|call| single_file(call, "path"))],
        ..ToolPresentation::exact("media.send", "SendUserFile")
    },
];

const fn image(id: &'static str, name: &'static str) -> ToolPresentation {
    const ACTIONS: &[Action] = &[Action::open_file(|call| single_file(call, "filePath"))];
    ToolPresentation {
        icon: Icon::Named("image"),
        title: image_title,
        group: |_| Some("media.images".into()),
        actions: ACTIONS,
        ..ToolPresentation::exact(id, name)
    }
}

// A single target is unambiguous. Generated file names may differ from the requested path.
fn single_file(call: ToolCall<'_>, key: &str) -> Option<FileTarget> {
    let result = tool_result(call)?;
    let [file] = result["files"].as_array()?.as_slice() else {
        return None;
    };
    FileTarget::new(file[key].as_str()?, None)
}

fn image_title(call: ToolCall<'_>) -> Option<String> {
    let mut label = tool_label(call, &["file_path"])?;
    let Some(result) = tool_result(call) else {
        return Some(label);
    };
    let count = match result["files"].as_array().map(Vec::len) {
        None | Some(0) => return Some(with_summary(call, label)),
        Some(1) => tt("1 image").to_owned(),
        Some(count) => format_tt("{0} images", &[&count]),
    };
    label.push_str(" · ");
    label.push_str(&count);
    Some(label)
}

fn sent_files(call: ToolCall<'_>) -> Option<String> {
    let result = tool_result(call)?;
    let files = result["files"].as_array()?;
    if files.is_empty() {
        return None;
    }
    let mut lines = Vec::new();
    if let Some(caption) = result["caption"].as_str().filter(|text| !text.is_empty()) {
        lines.push(caption.to_owned());
    }
    for file in files {
        let name = file["name"].as_str()?;
        let bytes = file["size"].as_u64()?;
        let size = match bytes {
            0..1024 => format!("{bytes} B"),
            1024..1_048_576 => format!("{} KB", (bytes + 512) / 1024),
            _ => format!("{:.1} MB", bytes as f64 / 1_048_576.),
        };
        lines.push(format!("{name} · {size}"));
    }
    Some(lines.join("\n"))
}
