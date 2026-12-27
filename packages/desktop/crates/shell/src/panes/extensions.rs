//! Installed extensions, discovery, and the current session’s MCP commands and resources.

mod add;
mod auth;
mod catalog;
mod changes;
mod connectors;
mod form;
mod inventory;
mod management;
mod operation;
mod search;

use gpui::{AnyElement, AnyView, App, Context, Window, div, prelude::*};
use harness_input::Confirmation;
use harness_locales::tt;
use harness_ui::{LoaderSize, Theme, icon_button, loading_mark, menu_item, pane};
use harness_wire::harness::agent::v1::{
    DiscoverExtensionsResponse, GetSkillDetailResponse, InspectMcpServerResponse,
    ListExtensionConnectorsRequest, ListExtensionConnectorsResponse, ListExtensionPluginsRequest,
    ListExtensionPluginsResponse, ListExtensionSkillsRequest, ListExtensionSkillsResponse,
    ListMcpCommandsRequest, ListMcpCommandsResponse, ListMcpResourcesRequest,
    ListMcpResourcesResponse,
};

use super::{
    PaneContext,
    resource::Resource,
    search::{Search, matches},
};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Tab {
    Discover,
    Skills,
    Plugins,
    Connectors,
    Commands,
    Resources,
}

enum Listing {
    Discover(Box<DiscoverExtensionsResponse>),
    Skills(ListExtensionSkillsResponse),
    Plugins(ListExtensionPluginsResponse),
    Connectors(ListExtensionConnectorsResponse),
    Commands(ListMcpCommandsResponse),
    Resources(ListMcpResourcesResponse),
}

struct Extensions {
    ctx: PaneContext,
    catalog: catalog::Catalog,
    filter: Search,
    form: Option<form::Form>,
    draft: Option<add::Draft>,
    tab: Tab,
    folder: String,
    revision: Option<(String, u64)>,
    listing: Resource<Listing>,
    selected: Option<String>,
    removal: Option<Confirmation>,
    inspection: Resource<InspectMcpServerResponse>,
    skill: Resource<GetSkillDetailResponse>,
    save: Resource<()>,
    login: Resource<()>,
}

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let mut view = Extensions {
            tab: Tab::from_section(ctx.section.as_deref()),
            ctx,
            catalog: catalog::Catalog::new(window, cx),
            filter: Search::new(window, cx),
            form: None,
            draft: None,
            folder: String::new(),
            revision: None,
            listing: Resource::default(),
            selected: None,
            removal: None,
            inspection: Resource::default(),
            skill: Resource::default(),
            save: Resource::default(),
            login: Resource::default(),
        };
        view.load(cx);
        view
    })
    .into()
}

impl Tab {
    fn from_section(section: Option<&str>) -> Self {
        match section {
            Some("discover") => Self::Discover,
            Some("plugins") => Self::Plugins,
            Some("skills") => Self::Skills,
            Some("resources") => Self::Resources,
            Some("commands") => Self::Commands,
            _ => Self::Connectors,
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Discover => tt("extensions.tabs.discover"),
            Self::Skills => tt("session.context.category.skills"),
            Self::Plugins => tt("extensions.tabs.plugins"),
            Self::Connectors => tt("extensions.tabs.connectors"),
            Self::Commands => tt("extensions.tabs.commands"),
            Self::Resources => tt("extensions.resources.title"),
        }
    }

    fn empty(self) -> &'static str {
        match self {
            Self::Discover | Self::Skills | Self::Plugins => tt("common.search.empty"),
            Self::Connectors => tt("extensions.connectors.empty"),
            Self::Commands => tt("commands.catalog.empty"),
            Self::Resources => tt("extensions.resources.empty"),
        }
    }
}

impl Extensions {
    fn load(&mut self, cx: &mut Context<Self>) {
        if self.save.loading() {
            return;
        }
        self.form = None;
        self.draft = None;
        self.revision = self.ctx.mcp_revision();
        self.login.clear();
        self.save.clear();
        self.inspection.clear();
        self.skill.clear();
        self.catalog.clear();
        self.selected = None;
        self.removal = None;
        self.folder = self.ctx.project_folder();
        let tab = self.tab;
        if tab == Tab::Discover {
            self.fetch_catalog(false, false, cx);
            return;
        }
        if matches!(tab, Tab::Commands | Tab::Resources) && self.ctx.session_id.is_empty() {
            self.listing.clear();
            cx.notify();
            return;
        }
        let folder = self.folder.clone();
        let service = self.ctx.service.clone();
        let session_id = self.ctx.session_id.clone();
        self.listing.load(cx, |this| &mut this.listing, async move {
            match tab {
                Tab::Discover => unreachable!("discovery owns its filters and requests"),
                Tab::Skills => service
                    .list_extension_skills(ListExtensionSkillsRequest { cwd: folder })
                    .await
                    .map(Listing::Skills),
                Tab::Plugins => service
                    .list_extension_plugins(ListExtensionPluginsRequest { cwd: folder })
                    .await
                    .map(Listing::Plugins),
                Tab::Connectors => service
                    .list_extension_connectors(ListExtensionConnectorsRequest { cwd: folder })
                    .await
                    .map(Listing::Connectors),
                Tab::Commands => service
                    .list_mcp_commands(ListMcpCommandsRequest { session_id })
                    .await
                    .map(Listing::Commands),
                Tab::Resources => service
                    .list_mcp_resources(ListMcpResourcesRequest {
                        session_id,
                        ..Default::default()
                    })
                    .await
                    .map(Listing::Resources),
            }
        });
    }

    fn listing(&self, cx: &Context<Self>) -> AnyElement {
        if let Some(draft) = &self.draft {
            return self.draft_editor(draft, cx);
        }
        if let Some(form) = &self.form {
            return self.editor(form, cx).into_any_element();
        }
        if self.listing.loading() {
            return pane::loading().into_any_element();
        }
        if let Some(error) = self.listing.error() {
            return pane::retry(
                error.to_owned(),
                cx.listener(|this, _, _, cx| this.load(cx)),
            )
            .into_any_element();
        }
        let query = self.filter.query(cx);
        match self.listing.data() {
            Some(Listing::Discover(data)) => return self.discover(data, cx),
            Some(Listing::Skills(data)) => return self.skills(data, &query, cx),
            Some(Listing::Plugins(data)) => return self.plugins(data, &query, cx),
            Some(Listing::Connectors(data)) => return self.connectors(data, &query, cx),
            Some(Listing::Commands(data)) if !data.commands.is_empty() => {
                return self.mentions(
                    &query,
                    data.commands
                        .iter()
                        .map(|c| (c.command.as_str(), c.description.as_str())),
                    cx,
                );
            }
            Some(Listing::Resources(data)) if !data.resources.is_empty() => {
                return self.mentions(
                    &query,
                    data.resources
                        .iter()
                        .map(|r| (r.mention.as_str(), r.description.as_str())),
                    cx,
                );
            }
            _ => {}
        }
        pane::empty(
            "box",
            self.tab.empty(),
            if self.ctx.session_id.is_empty() {
                tt("extensions.sessionRequired")
            } else {
                ""
            },
        )
        .into_any_element()
    }

    fn mentions<'a>(
        &self,
        query: &str,
        entries: impl Iterator<Item = (&'a str, &'a str)>,
        cx: &Context<Self>,
    ) -> AnyElement {
        let mut filtered = entries
            .enumerate()
            .filter(|(_, (name, detail))| matches(query, &[name, detail]))
            .peekable();
        if filtered.peek().is_none() {
            return Search::empty(query, self.tab.empty()).into_any_element();
        }
        pane::body("mcp-mentions")
            .children(filtered.map(|(i, (name, detail))| self.mention(i, name, detail, cx)))
            .into_any_element()
    }

    fn mention(
        &self,
        index: usize,
        text: &str,
        description: &str,
        cx: &Context<Self>,
    ) -> pane::Suggestion {
        let draft = text.to_owned();
        pane::suggestion(
            ("mcp-mention", index),
            draft.clone(),
            description.to_owned(),
        )
        .on_click(cx.listener(move |this, _, window, cx| {
            this.ctx.append_draft(&draft, window, cx);
        }))
    }
}

impl Render for Extensions {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        if matches!(self.tab, Tab::Commands | Tab::Resources)
            && self.revision != self.ctx.mcp_revision()
        {
            self.load(cx);
        }
        let tabs = pane::select_menu("mcp-tabs", self.tab.label())
            .disabled(self.save.loading() || self.editing())
            .items(
                [
                    Tab::Discover,
                    Tab::Skills,
                    Tab::Plugins,
                    Tab::Connectors,
                    Tab::Commands,
                    Tab::Resources,
                ]
                .map(|tab| {
                    menu_item(tab.label())
                        .selected(self.tab == tab)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            if this.save.loading() || this.tab == tab {
                                return;
                            }
                            this.tab = tab;
                            this.load(cx);
                        }))
                }),
            );
        pane::frame()
            .child(
                pane::toolbar()
                    .child(tabs)
                    .child(div().flex_1())
                    .children(self.add_action(cx))
                    .when(self.save.loading(), |bar| {
                        bar.child(loading_mark("mcp-saving", LoaderSize::Inline))
                    })
                    .child(
                        icon_button("mcp-refresh", "refresh", tt("common.action.refresh"))
                            .disabled(
                                self.listing.loading() || self.save.loading() || self.editing(),
                            )
                            .on_click(cx.listener(|this, _, _, cx| {
                                if this.tab == Tab::Discover {
                                    this.fetch_catalog(false, true, cx);
                                } else {
                                    this.load(cx);
                                }
                            })),
                    ),
            )
            .when_some(
                self.save.error().or_else(|| self.login.error()),
                |view, message| {
                    view.child(div().text_color(theme.bad).p_2().child(message.to_owned()))
                },
            )
            .when(self.tab == Tab::Discover && !self.editing(), |view| {
                view.child(self.catalog_search(cx))
            })
            .when(self.tab != Tab::Discover && !self.editing(), |view| {
                view.child(self.filter.field())
            })
            .child(self.listing(cx))
    }
}

#[cfg(test)]
mod tests;
