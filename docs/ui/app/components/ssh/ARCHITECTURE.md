# SSH host lifecycle

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/ssh)

![Local SSH operations remain on the original client when the session connects through a tunnel.](architecture.svg)

## Two client lifetimes

[Session initialization](../../../../../packages/legacy/web/app/lib/session/connection.ts) gives the original client's generated [SshHostService](../../../../../packages/legacy/web/app/gen/harness/agent/v1/ssh_hosts_pb.ts) to the [SSH store](../../../../../packages/legacy/web/app/stores/ssh.store.ts). On a browser reload, the store matches the saved host against live connections and returns the active endpoint. The session store can then switch its transport without changing where saved machines are managed.

[Settings](../../../../../packages/legacy/web/app/components/settings/hosts/Ssh.vue) edits the local directory. The [environment menu](../../../../../packages/legacy/web/app/components/session/create/EnvMenu.vue) reads the same directory. Save and removal refresh the same store list. Only the latest list request can publish hosts. Attaching a client invalidates older reads and clears that list. Both screens use [ConnectModal](../../../../../packages/legacy/web/app/components/ssh/ConnectModal.vue) to display progress. The dialog reads the generated key status and progress messages directly. The store consumes the final frame containing the URL and token privately and returns only the host ID.

## Closing the dialog

Dismissal aborts the dialog lifetime immediately. Waiting for the closing animation to finish would allow a pending verification to start a connection. A late ready response must also leave the current window unchanged. [HostBar](../../../../../packages/legacy/web/app/components/ssh/HostBar.vue) displays connection loss and offers a return to the local client.

Run `pnpm exec vitest run test/ssh.store.test.ts test/sshConnectModal.test.ts test/ssh.test.ts test/sessionCreateMenus.test.ts` from the UI package. The fixtures exercise delayed checks, late connection completion, normal entry and replacement of the local client.

## Tunnel health

The SSH store watches the active host. It clears the interval on host replacement or store disposal, so showing two host bars cannot start two pollers. A result applies only to the same host object and cannot replace a newer successful check. A failed local request leaves the last known tunnel state intact. To reproduce the ordering case, resolve the second check with an empty list before resolving the first with the host present. The warning must remain visible.

ConnectModal shares one submission lock and error state across key verification, trust and removal. Follow-up checks run inside the same action. Closing the dialog aborts the connection and prevents late responses from switching the window.
