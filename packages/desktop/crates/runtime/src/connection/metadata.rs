use super::Connection;
use async_channel::Sender;
use harness_actions::Update;
use harness_locales::tt;
use harness_session::Catalog;
use harness_transport::Error;
use harness_wire::harness::agent::v1::UpdateSessionRequest;
use std::collections::{HashMap, HashSet};

impl Connection {
    pub(super) async fn update_session(
        &mut self,
        request: UpdateSessionRequest,
        updates: &Sender<Update>,
    ) -> Result<Update, Error> {
        if self.catalog.get(&request.session_id).is_none()
            || request
                .title
                .as_ref()
                .is_some_and(|title| title.trim().is_empty())
        {
            return Ok(Update::Error(
                tt("This action is no longer available").into(),
            ));
        }
        let mut changed = false;
        let mut result = Ok(Update::Resolved);
        for operation in operations(&self.catalog, request) {
            match self.update_one(operation).await {
                Ok(updated) => changed |= updated,
                Err(error) => {
                    result = Err(error);
                    break;
                }
            }
        }
        // Archiving a tree is sequential. Keep successful changes visible on partial failure.
        if changed {
            self.publish(updates).await?;
        }
        result
    }

    async fn update_one(&mut self, request: UpdateSessionRequest) -> Result<bool, Error> {
        let info = self
            .client
            .update_session(request.clone())
            .await?
            .session
            .filter(|info| info.id == request.session_id)
            .ok_or(Error::Protocol)?;
        let Some(active) = &self.active else {
            return Ok(self.catalog.upsert(&info));
        };
        {
            let mut data = active.write().map_err(|_| Error::Protocol)?;
            if data.id() != info.id {
                return Ok(self.catalog.upsert(&info));
            }
            if data.apply_update(&request, &info) && !info.archived && data.caught_up() {
                return Ok(self.catalog.observe(&data));
            }
        }
        if info.archived {
            self.readers.shutdown().await;
            self.active = None;
        }
        Ok(self.catalog.upsert(&info))
    }
}

fn operations(catalog: &Catalog, request: UpdateSessionRequest) -> Vec<UpdateSessionRequest> {
    if request.archived != Some(true) {
        return vec![request];
    }
    let mut children = HashMap::<_, Vec<_>>::new();
    for info in catalog.sessions() {
        children
            .entry(info.parent_session_id.as_str())
            .or_default()
            .push(info);
    }
    let mut seen = HashSet::from([request.session_id.as_str()]);
    let mut pending = vec![request.session_id.as_str()];
    let mut descendants = Vec::new();
    while let Some(parent) = pending.pop() {
        if let Some(group) = children.remove(parent) {
            for child in group {
                if !seen.insert(child.id.as_str()) {
                    continue;
                }
                pending.push(&child.id);
                if !child.archived {
                    descendants.push(UpdateSessionRequest {
                        session_id: child.id.clone(),
                        archived: Some(true),
                        pinned: Some(false),
                        ..Default::default()
                    });
                }
            }
        }
    }
    std::iter::once(request).chain(descendants).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::SessionInfo;

    fn tree() -> Catalog {
        let session = |id: &str, parent: &str, archived| SessionInfo {
            id: id.into(),
            parent_session_id: parent.into(),
            archived,
            ..Default::default()
        };
        Catalog::new(vec![
            session("root", "nested", false),
            session("child", "root", false),
            session("nested", "child", false),
            session("hidden", "root", true),
            session("other", "", false),
        ])
    }

    #[test]
    fn archive_walks_each_listed_descendant_once_without_copying_unrelated_fields() {
        let archive = UpdateSessionRequest {
            session_id: "root".into(),
            archived: Some(true),
            pinned: Some(false),
            title: Some("root title".into()),
            ..Default::default()
        };
        let requests = operations(&tree(), archive.clone());
        assert_eq!(requests.len(), 3);
        assert_eq!(requests[0], archive);
        for (request, id) in requests[1..].iter().zip(["child", "nested"]) {
            assert_eq!(
                request,
                &UpdateSessionRequest {
                    session_id: id.into(),
                    archived: Some(true),
                    pinned: Some(false),
                    ..Default::default()
                }
            );
        }
    }

    #[test]
    fn metadata_changes_keep_explicit_false_and_never_cascade() {
        let request = UpdateSessionRequest {
            session_id: "root".into(),
            title: Some("Renamed".into()),
            pinned: Some(false),
            archived: Some(false),
            ..Default::default()
        };
        assert_eq!(operations(&tree(), request.clone()), vec![request]);
    }
}
