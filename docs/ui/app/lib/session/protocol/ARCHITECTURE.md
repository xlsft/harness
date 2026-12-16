# Session protocol mappings

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/lib/session/protocol)

![The reducer consumes protocol mappings. Adapters never need a transcript to encode a request.](architecture.svg)

[Session options](../../../../../../packages/legacy/web/app/lib/session/options.ts), [user policy](../../../../../../packages/legacy/web/app/lib/users/connect.ts) and the [host adapter](../../../../../../packages/legacy/web/app/lib/hosts/connect.ts) need the same wire values as [event reduction](../../../../../../packages/legacy/web/app/lib/session/reducer.ts). Each imports its conversion from this directory. The reducer keeps its original exports for existing consumers.

## Ownership and compatibility

| Subject | Callers | Boundary |
| --- | --- | --- |
| [Permission mode](../../../../../../packages/legacy/web/app/lib/session/protocol/permissionMode.ts) | Initialization, session creation, policy and changes | Decode future values as default. Remote and host launchers retain their allowed subsets and external spellings. |
| [Status](../../../../../../packages/legacy/web/app/lib/session/protocol/status.ts) | Session list, session snapshots and cloud host views | Unknown session states display as idle. Missing cloud states display no label. |
| [Background reason](../../../../../../packages/legacy/web/app/lib/session/protocol/backgroundReason.ts) | Agent RPC, mock and tool completion | Use the agent label when replaying events recorded before reasons existed. |
| [Usage limit](../../../../../../packages/legacy/web/app/lib/session/protocol/usageLimit.ts) | Snapshots, streamed events and mock builder | Ignore unknown report states. Preserve zero values and use the provider ID when the label is absent. |

[createNameIndex](../../../../../../packages/legacy/web/app/lib/session/protocol/names.ts) builds the reverse lookup from the encoding table once. Each subject decides what an unrecognized code means. When adding a mode, check its generated definition, update the name table and exercise both directions in the [mode tests](../../../../../../packages/legacy/web/test/session.permissionMode.test.ts). Review launcher eligibility separately.

The [dependency check](../../../../../../packages/legacy/web/scripts/architecture/check.test.mjs) rejects direct reducer imports in Connect adapters and the RPC runtime. [Usage tests](../../../../../../packages/legacy/web/test/usageLimit.test.ts), [background tool tests](../../../../../../packages/legacy/web/test/backgroundTool.test.ts) and [cloud session tests](../../../../../../packages/legacy/web/test/cloudSessions.test.ts) exercise event replay and transport compatibility.
