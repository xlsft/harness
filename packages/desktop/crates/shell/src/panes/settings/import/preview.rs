//! A scan is immutable. Only local selection state changes before submission.
use super::*;
use choices::{SECTIONS, fresh, toggle, toggle_all};

pub(super) fn status(value: Status) -> &'static str {
    match value {
        Status::New => tt("settings.import.new"),
        Status::Exists => tt("settings.import.exists"),
        Status::Manual => tt("settings.import.manual"),
        Status::Skipped => tt("common.status.skipped"),
        Status::Imported => tt("slash.source.imported"),
        Status::Queued => tt("common.status.queued"),
        Status::Error => tt("common.status.error"),
        Status::Unspecified => tt("common.status.unknown"),
    }
}

fn section(key: Section) -> &'static str {
    match key {
        Section::Memory => tt("settings.memory.title"),
        Section::Settings => tt("pane.settings.title"),
        Section::Skills => tt("session.context.category.skills"),
        Section::Agents => tt("agents.title"),
        Section::Commands => tt("extensions.tabs.commands"),
        Section::OutputStyles => tt("extensions.plugins.outputStyles"),
        Section::McpServers => tt("diagnostics.check.mcpServers"),
        Section::Workflows => tt("session.workflows.title"),
        Section::Sessions => tt("settings.sessions.title"),
        Section::Unspecified => tt("common.status.unknown"),
    }
}

const GROUPS: [&str; 7] = [
    "instructions",
    "mcp",
    "commands",
    "agents",
    "skills",
    "settings",
    "sessions",
];
fn group(key: &str) -> &str {
    match key {
        "instructions" => tt("settings.import.instructions"),
        "mcp" => section(Section::McpServers),
        "commands" => section(Section::Commands),
        "agents" => section(Section::Agents),
        "skills" => section(Section::Skills),
        "settings" => section(Section::Settings),
        "sessions" => section(Section::Sessions),
        _ => key,
    }
}

fn detail(source: &str, target: &str, note: &str, trust: bool, theme: Theme) -> Div {
    column()
        .flex_none()
        .text_color(theme.muted)
        .when(!source.is_empty(), |v| {
            v.child(format!("{source} → {target}"))
        })
        .when(!note.is_empty(), |v| v.child(note.to_owned()))
        .when(trust, |v| v.child(tt("settings.import.trust")))
}

impl Imports {
    pub(super) fn preview(&self, preview: &Preview, theme: Theme, cx: &mut Context<Self>) -> Div {
        let (root, empty, connected, checked) = match preview {
            Preview::Source(s) => (
                &s.root,
                s.items.is_empty(),
                s.connected,
                !s.root.is_empty() || s.server_checked,
            ),
            Preview::Claude(s) => (
                &s.claude_dir,
                s.items.is_empty() && s.projects.is_empty(),
                s.connected,
                s.server_checked,
            ),
            Preview::Project(s) => (&s.root, s.items.is_empty(), true, true),
        };
        let mut body = column()
            .gap(px(8.))
            .when(!root.is_empty(), |v| v.child(root.clone()));
        if empty {
            return body.child(tt("settings.import.empty"));
        }
        if !connected {
            body = body.child(pane::error(tt("settings.import.offline"), theme));
        } else if !checked {
            body = body.child(pane::error(tt("settings.import.unchecked"), theme));
        }
        body = match preview {
            Preview::Source(scan) => self.source_rows(body, scan, theme, cx),
            Preview::Claude(scan) => self.claude_rows(body, scan, theme, cx),
            Preview::Project(scan) => {
                for item in &scan.items {
                    body = body
                        .child(pane::section(status(item.status()), theme))
                        .child(detail(
                            &item.source,
                            &item.target,
                            &item.note,
                            item.needs_trust && !scan.trusted,
                            theme,
                        ));
                }
                body
            }
        };
        let force = tt("settings.import.overwrite");
        body = body.child(pane::setting(
            force,
            pane::switch("import-force", force, self.choices.force, theme).on_click(cx.listener(
                |this, _, _, cx| {
                    this.choices.force = !this.choices.force;
                    this.choices.secrets = false;
                    cx.notify();
                },
            )),
            theme,
        ));
        if self.choices.sensitive(preview) {
            let label = tt("settings.import.secrets");
            body = body
                .child(pane::setting(
                    label,
                    pane::switch("import-secrets", label, self.choices.secrets, theme).on_click(
                        cx.listener(|this, _, _, cx| {
                            this.choices.secrets = !this.choices.secrets;
                            cx.notify();
                        }),
                    ),
                    theme,
                ))
                .child(tt("settings.import.secretsHint"));
        }
        let count = self.choices.count(preview);
        let disabled = count == 0 || matches!(preview, Preview::Claude(scan) if !scan.connected);
        body.child(
            row()
                .gap(px(8.))
                .child(format_tt("settings.import.selected", &[&count]))
                .child(
                    button("import-run", tt("settings.import.title"), theme)
                        .primary()
                        .disabled(disabled)
                        .on_click(cx.listener(|this, _, _, cx| this.start(cx))),
                ),
        )
    }

    fn source_rows(
        &self,
        mut body: Div,
        scan: &agent::ScanImportSourceResponse,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Div {
        let mut groups = Vec::new();
        for item in &scan.items {
            if !groups.contains(&item.section.as_str()) {
                groups.push(item.section.as_str());
            }
        }
        groups.sort_by_key(|key| GROUPS.iter().position(|g| g == key).unwrap_or(GROUPS.len()));
        for (index, key) in groups.into_iter().enumerate() {
            let rows = scan
                .items
                .iter()
                .enumerate()
                .filter(|(_, i)| i.section == key);
            let ids = rows
                .clone()
                .filter(|(_, i)| self.choices.eligible(i.status()))
                .map(|(_, i)| i.id.clone())
                .collect::<Vec<_>>();
            let label = group(key).to_owned();
            body = body.child(pane::setting(
                label.clone(),
                pane::switch(
                    ("import-group", index),
                    label,
                    !ids.is_empty() && ids.iter().all(|id| self.choices.ids.contains(id)),
                    theme,
                )
                .disabled(ids.is_empty())
                .on_click(cx.listener(move |this, _, _, cx| {
                    toggle_all(&mut this.choices.ids, &ids);
                    this.choices.secrets = false;
                    cx.notify();
                })),
                theme,
            ));
            for (index, item) in rows {
                let id = item.id.clone();
                let enabled = self.choices.eligible(item.status());
                let label = format!("{} · {}", item.name, status(item.status()));
                body = body
                    .child(pane::setting(
                        label,
                        pane::switch(
                            ("import-item", index),
                            item.name.clone(),
                            enabled && self.choices.ids.contains(&id),
                            theme,
                        )
                        .disabled(!enabled)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            toggle(&mut this.choices.ids, id.clone());
                            this.choices.secrets = false;
                            cx.notify();
                        })),
                        theme,
                    ))
                    .child(detail(
                        &item.source,
                        &item.target,
                        &item.note,
                        item.needs_trust && !scan.trusted,
                        theme,
                    ));
            }
        }
        body
    }

    fn claude_rows(
        &self,
        mut body: Div,
        scan: &agent::ScanClaudeImportResponse,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Div {
        for key in SECTIONS {
            let items = scan.items.iter().filter(|i| i.section() == key);
            let count = items
                .clone()
                .filter(|i| matches!(i.status(), Status::New | Status::Exists))
                .count();
            let label = section(key);
            body = body.child(pane::setting(
                format!("{label} · {count}"),
                pane::switch(
                    ("import-section", key as usize),
                    label,
                    self.choices.sections.contains(&key),
                    theme,
                )
                .disabled(count == 0)
                .on_click(cx.listener(move |this, _, _, cx| {
                    toggle(&mut this.choices.sections, key);
                    this.choices.secrets = false;
                    cx.notify();
                })),
                theme,
            ));
            for item in items {
                body = body.child(div().text_color(theme.muted).child(format!(
                    "{} · {} {}",
                    item.name,
                    status(item.status()),
                    item.note
                )));
            }
        }
        if scan.projects.is_empty() {
            return body;
        }
        let query = self.search.read(cx).value().trim().to_lowercase();
        let visible = scan.projects.iter().enumerate().filter(|(_, p)| {
            p.path.to_lowercase().contains(&query)
                || p.sessions
                    .iter()
                    .any(|s| s.title.to_lowercase().contains(&query))
        });
        let paths = visible
            .clone()
            .filter(|(_, p)| fresh(p).next().is_some())
            .map(|(_, p)| p.path.clone())
            .collect::<Vec<_>>();
        let selected = !paths.is_empty() && paths.iter().all(|p| self.choices.projects.contains(p));
        body = body
            .child(pane::section(section(Section::Sessions), theme))
            .child(self.search.clone())
            .child(
                button("import-all", tt("common.action.selectAll"), theme)
                    .disabled(paths.is_empty())
                    .selected(selected)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        toggle_all(&mut this.choices.projects, &paths);
                        cx.notify();
                    })),
            );
        for (index, project) in visible {
            let count = fresh(project).count();
            let path = project.path.clone();
            let bytes = fresh(project).map(|s| s.size_bytes.max(0)).sum::<i64>();
            body = body.child(pane::setting(
                format!("{path} · {count} · {:.1} MB", bytes as f64 / 1e6),
                pane::switch(
                    ("import-project", index),
                    path.clone(),
                    self.choices.projects.contains(&path),
                    theme,
                )
                .disabled(count == 0)
                .on_click(cx.listener(move |this, _, _, cx| {
                    toggle(&mut this.choices.projects, path.clone());
                    cx.notify();
                })),
                theme,
            ));
        }
        body
    }
}
