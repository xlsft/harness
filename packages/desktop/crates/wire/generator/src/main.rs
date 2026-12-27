//! Generate Rust messages and RPC paths from the repository's protobuf sources.

use heck::{ToShoutySnakeCase, ToSnakeCase};
use prost_build::{Config, Service, ServiceGenerator};
use std::fmt::Write;
use std::path::{Path, PathBuf};
use std::{fs, io};

struct Procedures;

impl ServiceGenerator for Procedures {
    fn generate(&mut self, service: Service, output: &mut String) {
        let name = format!("{}.{}", service.package, service.proto_name);
        writeln!(output, "/// Connect paths for `{name}`.").unwrap();
        writeln!(output, "pub mod {} {{", service.proto_name.to_snake_case()).unwrap();
        for method in service.methods {
            let rpc = method.proto_name;
            let id = rpc.to_shouty_snake_case();
            writeln!(output, "/// Connect path for `{rpc}`.").unwrap();
            writeln!(output, "pub const {id}: &str = \"/{name}/{rpc}\";").unwrap();
        }
        output.push_str("}\n");
    }
}

fn collect_sources(directory: &Path, sources: &mut Vec<PathBuf>) -> io::Result<()> {
    for entry in fs::read_dir(directory)? {
        let entry = entry?;
        let path = entry.path();
        if entry.file_type()?.is_dir() {
            collect_sources(&path, sources)?;
        } else if path.extension().is_some_and(|ext| ext == "proto") {
            sources.push(path);
        }
    }
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let wire = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    let proto = wire.join("../../../../proto").canonicalize()?;
    let output = wire.join("src/gen");
    let mut sources = Vec::new();
    collect_sources(&proto, &mut sources)?;
    sources.sort();
    let check = match std::env::args().skip(1).collect::<Vec<_>>().as_slice() {
        [] => false,
        [arg] if arg == "--check" => true,
        _ => return Err("usage: harness-wire-generator [--check]".into()),
    };
    let generated = tempfile::tempdir()?;
    Config::new()
        .protoc_executable(protoc_bin_vendored::protoc_bin_path()?)
        .service_generator(Box::new(Procedures))
        .include_file("mod.rs")
        // Keep infrequent large variants off the inline event and command paths.
        .boxed(".harness.agent.v1.SessionEvent.event.session_updated")
        .boxed(".harness.agent.v1.WatchInboxResponse.event.change")
        .boxed(".harness.relay.v1.OpenHostStreamResponse.event.command")
        .boxed(".harness.relay.v1.Command.payload.spawn_session")
        .boxed(".harness.relay.v1.CommandAck.result.spawn_session")
        .boxed(".harness.relay.v1.SubscribeSessionResponse.event.session_event")
        .boxed(".harness.sync.v1.WatchChangesResponse.event.change")
        .boxed(".harness.vcs.v1.WatchEventsResponse.event.vcs_event")
        .disable_comments([".harness.prompts.v1.PromptBundle"])
        .out_dir(generated.path())
        .compile_protos(&sources, &[proto])?;

    if !check {
        fs::create_dir_all(&output)?;
    }
    for file in fs::read_dir(generated.path())? {
        let file = file?;
        let path = output.join(file.file_name());
        let expected = fs::read(file.path())?;
        if fs::read(&path).is_ok_and(|actual| actual == expected) {
            continue;
        }
        if check {
            return Err(format!("regenerate {}", path.display()).into());
        }
        fs::write(path, expected)?;
    }
    for file in fs::read_dir(&output)? {
        let file = file?;
        if file.path().extension().is_some_and(|ext| ext == "rs")
            && !generated.path().join(file.file_name()).exists()
        {
            return Err(format!("obsolete generated file {}", file.path().display()).into());
        }
    }
    Ok(())
}
