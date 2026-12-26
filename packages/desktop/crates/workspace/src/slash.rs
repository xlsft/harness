//! Composer and extension views of the client-resolved command catalog.
use harness_locales::{format_tt, tt};
use harness_wire::harness::agent::v1::{SlashCommand, SlashCommandKind};

mod details;
pub use details::details;

/// Human-readable origin, preserving sources added by newer clients.
pub fn source(value: &str) -> &str {
    match value {
        "personal" => tt("slash.source.personal"),
        "project" => tt("common.scope.project"),
        "imported" => tt("slash.source.imported"),
        "organization" => tt("slash.source.organization"),
        "builtin" => tt("slash.source.builtin"),
        "agent" => tt("common.label.agent"),
        "plugin" => tt("slash.source.plugin"),
        _ => value,
    }
}

/// Compact type tag used for command rows.
pub fn kind(command: &SlashCommand) -> &'static str {
    match command.kind() {
        SlashCommandKind::Builtin => tt("slash.kind.builtin"),
        SlashCommandKind::Skill => tt("slash.kind.skill"),
        SlashCommandKind::Command => tt("slash.kind.command"),
        SlashCommandKind::Agent => tt("slash.kind.agent"),
        SlashCommandKind::Unspecified => "",
    }
}

/// Return the effective restrictions and execution details in display order.
pub fn facts(command: &SlashCommand) -> Vec<String> {
    let mut labels = Vec::new();
    if !command.shadowed_by.is_empty() {
        labels.push(format_tt(
            "slash.fact.shadowed",
            &[&source(&command.shadowed_by).to_lowercase()],
        ));
    }
    if !matches!(
        command.kind(),
        SlashCommandKind::Builtin | SlashCommandKind::Agent
    ) {
        if !command.user_invocable && command.model_invocable {
            labels.push(tt("slash.fact.modelOnly").into());
        }
        if command.user_invocable && !command.model_invocable {
            labels.push(tt("slash.fact.userOnly").into());
        }
    }
    if command.fork {
        labels.push(tt("slash.fact.fork").into());
    }
    if !command.model.is_empty() {
        labels.push(format_tt("slash.fact.model", &[&command.model]));
    }
    if !command.effort.is_empty() {
        labels.push(format_tt("slash.fact.effort", &[&command.effort]));
    }
    if !command.allowed_tools.is_empty() {
        labels.push(format_tt(
            "slash.fact.allowedTools",
            &[&command.allowed_tools.join(", ")],
        ));
    }
    if !command.paths.is_empty() {
        labels.push(format_tt("slash.fact.paths", &[&command.paths.join(", ")]));
    }
    labels
}

/// Whether the user may invoke this command for the current target.
pub fn eligible(command: &SlashCommand, has_session: bool) -> bool {
    command.enabled
        && command.user_invocable
        && command.shadowed_by.is_empty()
        && (has_session || !command.needs_session)
}

const MAX_NAME: usize = 128;

/// Recognize a draft consisting only of a leading slash token, excluding paths and arguments.
pub fn token(draft: &str) -> Option<&str> {
    let text = draft.trim_start();
    let name = text.strip_prefix('/')?;
    (name.len() <= MAX_NAME
        && name
            .bytes()
            .enumerate()
            .all(|(i, b)| b.is_ascii_alphanumeric() || i > 0 && b"_.:-".contains(&b)))
    .then_some(text)
}

/// Rank prefix, namespace, subsequence and typo matches, keeping catalog order for ties.
pub fn matches<'a>(
    commands: &'a [SlashCommand],
    query: &str,
    has_session: bool,
) -> Vec<&'a SlashCommand> {
    ranked(
        commands
            .iter()
            .filter(|command| eligible(command, has_session)),
        query,
        |command| &command.name,
    )
}

/// Return only a trailing mention at a word boundary. Embedded email addresses stay literal.
pub fn mention(draft: &str) -> Option<&str> {
    let word = draft.rsplit(char::is_whitespace).next()?;
    word.starts_with('@').then_some(word)
}

/// Rank commands from several catalogs in one pass while retaining original types.
/// Names may include a leading slash, as in MCP prompts.
pub fn ranked<T>(
    commands: impl IntoIterator<Item = T>,
    query: &str,
    label: impl Fn(&T) -> &str,
) -> Vec<T> {
    let Some(text) = token(query) else {
        return Vec::new();
    };
    let word = text[1..].to_ascii_lowercase();
    let namespace = format!(":{word}");
    let edits = match word.len() {
        0..=2 => 0,
        3..=5 => 1,
        _ => 2,
    };
    let mut hits: Vec<_> = commands
        .into_iter()
        .filter_map(|command| {
            let original = label(&command).trim_start_matches('/');
            let name = original.to_ascii_lowercase();
            let rank = if name.starts_with(&word) {
                (0, 0)
            } else if name.contains(&namespace) {
                (1, 0)
            } else if let Some(score) = score(&word, original, &name) {
                (2, -score)
            } else if edits > 0 {
                let distance = distance(
                    word.as_bytes(),
                    &name.as_bytes()[..name.len().min(word.len() + edits)],
                );
                if distance > edits {
                    return None;
                }
                (3, distance as i64)
            } else {
                return None;
            };
            Some((rank, command))
        })
        .collect();
    hits.sort_by_key(|(rank, _)| *rank);
    hits.into_iter().map(|(_, command)| command).collect()
}

fn score(word: &str, name: &str, lower: &str) -> Option<i64> {
    let bytes = name.as_bytes();
    let mut start = 0;
    let mut total = 0;
    for letter in word.bytes() {
        let offset = lower.as_bytes()[start..]
            .iter()
            .position(|&b| b == letter)?;
        let index = start + offset;
        total += 3;
        if start > 0 && offset == 0 {
            total += 5;
        }
        if index == 0
            || b"_-.".contains(&bytes[index - 1])
            || (bytes[index].is_ascii_uppercase() && bytes[index - 1].is_ascii_lowercase())
        {
            total += 4;
        }
        start = index + 1;
    }
    if lower.contains(word) {
        total += 10;
    }
    Some(total * 10 - name.len() as i64)
}

// Keep only the rows needed for insertions, deletions and adjacent swaps.
fn distance(a: &[u8], b: &[u8]) -> usize {
    let mut rows = [[0; MAX_NAME + 3]; 3];
    for (j, cell) in rows[0].iter_mut().take(b.len() + 1).enumerate() {
        *cell = j;
    }
    for i in 1..=a.len() {
        let (row, prev) = (i % 3, (i - 1) % 3);
        rows[row][0] = i;
        for j in 1..=b.len() {
            let replace = rows[prev][j - 1] + usize::from(a[i - 1] != b[j - 1]);
            let mut best = replace.min(1 + rows[prev][j].min(rows[row][j - 1]));
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                best = best.min(1 + rows[(i - 2) % 3][j - 2]);
            }
            rows[row][j] = best;
        }
    }
    rows[a.len() % 3][b.len()]
}
