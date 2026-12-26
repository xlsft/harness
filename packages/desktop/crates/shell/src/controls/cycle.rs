use super::{Command, Shell, Target, available_modes};
use gpui::Context;
use harness_session::Session;
use harness_wire::harness::agent::v1::{
    InitializeResponse, PermissionMode, SessionInfo, SetAcpModeRequest, SetPermissionModeRequest,
};

fn next<T: PartialEq>(choices: &[T], current: T) -> Option<&T> {
    let first = choices.first()?;
    let selection = choices
        .iter()
        .position(|choice| *choice == current)
        .and_then(|i| choices.get(i + 1))
        .unwrap_or(first);
    (*selection != current).then_some(selection)
}

fn cycle(info: &SessionInfo, profile: Option<&InitializeResponse>) -> Option<Command> {
    let session_id = info.id.clone();
    if let Some(agent) = &info.acp {
        if info.remote {
            return None;
        }
        let modes = agent
            .modes
            .iter()
            .map(|mode| mode.id.as_str())
            .collect::<Vec<_>>();
        let mode_id = (*next(&modes, agent.current_mode_id.as_str())?).to_owned();
        return Some(Command::SetAcpMode(SetAcpModeRequest {
            session_id,
            mode_id,
        }));
    }
    if !matches!(info.engine.as_str(), "" | "harness") {
        return None;
    }
    let profile = profile?;
    let target = Target::Active(info);
    let allowed = available_modes(profile, target)
        .map(|(mode, _)| mode)
        .collect::<Vec<_>>();
    let choices = if profile.permission_modes.is_empty() {
        allowed
            .into_iter()
            .filter(|mode| *mode != PermissionMode::BypassPermissions)
            .collect::<Vec<_>>()
    } else {
        profile
            .permission_modes()
            .filter(|mode| allowed.contains(mode))
            .collect::<Vec<_>>()
    };
    let mode = *next(&choices, target.mode())?;
    Some(Command::SetPermissionMode(SetPermissionModeRequest {
        session_id,
        mode: mode as i32,
    }))
}

impl Shell {
    pub(crate) fn cycle_mode(&mut self, cx: &mut Context<Self>) -> bool {
        if self.busy() {
            return false;
        }
        let command = self
            .active
            .as_ref()
            .and_then(|session| session.read().ok())
            .filter(|session| session.writable())
            .as_deref()
            .and_then(Session::info)
            .and_then(|info| cycle(info, self.profile.as_deref()));
        let Some(command) = command else { return false };
        self.resolve(command, cx);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cycle_obeys_server_order_and_skips_disabled_permissions() {
        use PermissionMode::{AcceptEdits, Plan};
        let info = SessionInfo {
            permission_mode: Plan as i32,
            ..Default::default()
        };
        let profile = InitializeResponse {
            permission_modes: vec![
                PermissionMode::Default as i32,
                Plan as i32,
                AcceptEdits as i32,
            ],
            disabled_permission_modes: vec![AcceptEdits as i32],
            ..Default::default()
        };
        assert!(
            matches!(cycle(&info, Some(&profile)), Some(Command::SetPermissionMode(request)) if request.mode() == PermissionMode::Default)
        );
    }
}
