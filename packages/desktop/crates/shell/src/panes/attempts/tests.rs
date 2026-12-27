use super::*;
use harness_ui::Theme;
use harness_wire::harness::agent::v1::AttemptCheck;

fn group() -> AttemptGroup {
    AttemptGroup {
        kept_index: 0,
        attempts: (0..3)
            .map(|index| Attempt {
                index,
                kept: index == 0,
                branch: format!("branch-{index}"),
                session_id: format!("s-{index}"),
                state: AttemptState::Idle.into(),
                ..Default::default()
            })
            .collect(),
        ..Default::default()
    }
}

#[test]
fn selection_cannot_destroy_in_progress_attempts_or_the_kept_branch() {
    let mut data = group();
    assert!(can_discard(&data));
    assert!(!can_keep(&data.attempts[0]));
    assert!(can_keep(&data.attempts[1]));
    for state in [
        AttemptState::Pending,
        AttemptState::Running,
        AttemptState::Discarding,
    ] {
        data.attempts[1].state = state.into();
        assert!(!can_discard(&data));
    }
    assert!(!can_keep(&data.attempts[1]));
    data.attempts[1].state = AttemptState::Discarded.into();
    assert_eq!(shown(&data).count(), 2);
    assert!(can_discard(&data));
    data.attempts[2].state = AttemptState::Discarded.into();
    assert!(!can_discard(&data));
}

#[test]
fn replacing_a_branch_or_choosing_another_winner_invalidates_confirmation() {
    let old = group();
    let mut new = old.clone();
    new.attempts[1].check = Some(AttemptCheck::default());
    assert!(same_selection(&old, &new));
    new.attempts[1].branch = "other".into();
    assert!(!same_selection(&old, &new));
    let mut new = old.clone();
    new.kept_index = 1;
    new.attempts[0].kept = false;
    new.attempts[1].kept = true;
    assert!(!same_selection(&old, &new));
}

#[test]
fn test_policy_and_deadlines_override_exit_code() {
    Theme::set_mode("dark");
    let theme = Theme::current();
    let mut check = AttemptCheck {
        refused: true,
        timed_out: true,
        ..Default::default()
    };
    let refused = status::check(&check);
    assert_eq!(refused.1, theme.bad);
    check.refused = false;
    let timeout = status::check(&check);
    assert_ne!(refused.0, timeout.0);
    assert_eq!(timeout.1, theme.bad);
    check.timed_out = false;
    assert_eq!(status::check(&check).1, theme.ok);
    check.exit_code = 2;
    assert_eq!(status::check(&check).1, theme.bad);
}

#[path = "test/fixtures/watch.rs"]
mod watch;
