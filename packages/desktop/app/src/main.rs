mod language;
mod layout;
mod links;
mod menu;
mod microphone;
mod pins;
mod playback;
mod quit;
use gpui::{App, Application, TitlebarOptions, WindowOptions, prelude::*, px};
use harness_auth::Auth;
use harness_desktop::tools;
use harness_platform::Supervisor;
use harness_runtime::Desktop;
use harness_shell::Shell;
use std::{env, path::PathBuf, sync::Arc, thread};
use tokio::runtime::Builder;

const COMMAND_CAPACITY: usize = 16;
const UPDATE_CAPACITY: usize = 32;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = env::args_os().skip(1);
    let binary = match args.next() {
        Some(option) if option == "--sidecar" => {
            PathBuf::from(args.next().ok_or("missing sidecar path")?).canonicalize()?
        }
        Some(_) => return Err("expected --sidecar PATH".into()),
        None => {
            env::current_exe()?.with_file_name(format!("harness-client{}", env::consts::EXE_SUFFIX))
        }
    };
    language::init();
    let registry = Arc::new(tools()?);
    let desktop = Desktop {
        auth: Auth::new(&binary, harness_runtime::DESKTOP_VERSION),
        supervisor: Supervisor::new(binary),
        registry: registry.clone(),
    };
    let (commands, requests) = async_channel::bounded(COMMAND_CAPACITY);
    let (events, updates) = async_channel::bounded(UPDATE_CAPACITY);
    let runtime = Builder::new_current_thread().enable_all().build()?;
    let worker = thread::Builder::new().name("agent".into()).spawn(move || {
        runtime.block_on(desktop.run(requests, events));
    })?;
    let placement = layout::Placement::load();
    let application = Application::new().with_assets(harness_ui::Icons);
    let links = links::listen(&application);
    application.run(move |cx: &mut App| {
        harness_input::init(cx);
        playback::install(cx);
        harness_shell::AutoRead::install(
            harness_platform::Preferences::auto_read()
                .and_then(|file| file.read())
                .unwrap_or_default()
                .unwrap_or(false),
            |enabled| harness_platform::Preferences::auto_read()?.write(&enabled),
            cx,
        );
        cx.on_window_closed(|cx| {
            if cx.windows().is_empty() {
                cx.quit();
            }
        })
        .detach();
        let options = WindowOptions {
            titlebar: Some(TitlebarOptions {
                title: Some("Harness".into()),
                appears_transparent: true,
                traffic_light_position: Some(gpui::point(px(14.), px(15.))),
            }),
            ..placement.options(cx)
        };
        let window = cx
            .open_window(options, move |window, cx| {
                cx.new(|cx| {
                    let shell = Shell::new(
                        commands,
                        updates,
                        harness_desktop::transcript(registry),
                        window,
                        cx,
                        harness_platform::resolve_reveal_path,
                    )
                    .with_preferences(
                        |tag| harness_platform::Preferences::language()?.write(tag),
                        cx,
                    );
                    microphone::install(shell)
                })
            })
            .expect("could not open Harness");
        placement.install(window, cx);
        pins::install(window, cx);
        quit::install(window, cx);
        menu::install(cx);
        links.attach(window, cx);
        cx.activate(true);
    });
    worker.join().map_err(|_| "agent worker panicked")?;
    Ok(())
}
