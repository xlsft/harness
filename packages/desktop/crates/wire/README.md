# Harness wire protocol

Import messages from `harness_wire::harness::agent::v1` and method paths from
`harness_wire::harness::agent::v1::agent_service`. The paths come from protobuf
service descriptors. The transport owns request framing and authentication.

Run these commands from this directory after changing the [protobuf sources](../../../../proto).

```sh
cargo run --locked --manifest-path generator/Cargo.toml
cargo run --locked --manifest-path generator/Cargo.toml -- --check
```

Commit the generated files in `src/gen`. If a package disappears, review and
remove its obsolete generated file before running the check again. The check
generates into a temporary directory and leaves the source tree untouched.

The generator has its own Cargo workspace and pinned compiler binaries. Desktop
builds use the checked-in bindings and need only the matching protobuf runtime.
