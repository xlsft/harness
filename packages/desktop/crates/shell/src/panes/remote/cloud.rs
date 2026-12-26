use gpui::{Context, Task};
use harness_locales::tt;
use harness_wire::harness::cloud::v1::{
    Instance, InstanceState, WatchInstancesRequest, WatchInstancesResponse,
};

use super::Remote;

#[derive(Default)]
pub(super) struct Cloud {
    pub(super) list: Option<WatchInstancesResponse>,
    pub(super) error: Option<String>,
    task: Option<Task<()>>,
}

impl Cloud {
    pub(super) fn available(&self, id: &str) -> bool {
        self.error.is_none()
            && self.list.as_ref().is_some_and(|list| {
                list.instances.iter().any(|item| {
                    item.id == id && item.can_use && item.state() == InstanceState::Running
                })
            })
    }
}

pub(super) fn address(item: &Instance) -> String {
    let label = item.name.to_ascii_lowercase();
    let valid = (1..=63).contains(&label.len())
        && !label.starts_with('-')
        && !label.ends_with('-')
        && label
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-');
    format!("{}.harness.host", if valid { &label } else { &item.id })
}

impl Remote {
    pub(super) fn watch(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.cloud = Cloud::default();
        self.cloud.task = Some(cx.spawn(async move |view, cx| {
            let result: Result<(), String> = async {
                let mut stream = service.watch_instances(WatchInstancesRequest {}).await?;
                while let Some(list) = stream.next().await? {
                    if view
                        .update(cx, |this, cx| {
                            this.cloud.list = Some(list);
                            cx.notify();
                        })
                        .is_err()
                    {
                        break;
                    }
                }
                Ok(())
            }
            .await;
            let _ = view.update(cx, |this, cx| {
                this.cloud.error = Some(
                    result
                        .err()
                        .unwrap_or_else(|| tt("connection.error.closed").into()),
                );
                cx.notify();
            });
        }));
        cx.notify();
    }
}
