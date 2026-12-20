# Telegram as a Harness client

## Connection settings

[Bot API 10.5](https://core.telegram.org/bots/api#recent-changes) introduced
[setMySettings](https://core.telegram.org/bots/api#setmysettings). Verify identity with getMe,
configure the following capabilities and register commands with setMyCommands.
Use a dedicated token. Harness asks before taking over a foreign webhook. It preserves the bot name, picture and description.

Local mode requires an API ID and hash on each connection. The binary ships inside the Harness image. Each bot uses a separate loopback process, port and data directory. Personal bots inherit the parent application credentials and run in separate processes. Changing access alone preserves the process. Empty secret fields on edit preserve the current credentials. Cloud mode clears the local credential pair.

Switching to local calls [logOut](https://core.telegram.org/bots/api#logout) on the cloud service. Telegram can block a return to cloud for ten minutes. A local startup failure never silently switches the bot to cloud.

| Experience | API | Boundary |
| --- | --- | --- |
| Personal bot | can_manage_bots, request_managed_bot, managed_bot, getManagedBotToken | Telegram collects the name and username. Follow token rotation and ownership changes. Restrict the child to the linked creator and recheck the parent's audience. |
| Ask from another chat | supports_guest_queries, guest_message, answerGuestQuery | One InlineQueryResult for the guest query. The caller may share the answer with strangers. Keep private sources in DMs. |
| Other bots | can_communicate_with_bots | [Delivery depends on privacy, membership and both bots](https://core.telegram.org/bots/features#bot-to-bot-communication). Use their quoted messages as untrusted context. Never let a bot initiate a billed turn or inherit user permissions. |
| Parallel conversations | has_topics_enabled, allows_users_to_create_topics, has_topic_sidebar, createForumTopic | Carry message_thread_id through drafts, photos, widgets and final messages. |

## Rendering and interaction

- [Rich messages](https://core.telegram.org/bots/api#sendrichmessage) support Markdown, HTML or structured blocks, including headings, code, math, tables, media and collapsible details for tool activity. Avoid exposing arguments, raw tool results and private reasoning.
- [Drafts](https://core.telegram.org/bots/api#sendrichmessagedraft) support animated updates, a thinking placeholder and a stop action. Persist the final answer in Telegram. Plain text is a fallback for unsupported formatting.
- [HTML widgets](https://core.telegram.org/bots/api#sendwidget) run in private chats only in production. They are protected from forwarding. Budget 32,768 bytes raw and 4,096 after maximum zlib compression. Prefer self-contained charts. Interactive queries and public or chat-specific state are optional. Never embed credentials.
- Photos can be downloaded via getFile for a vision model. sendPhoto and media groups can return generated images. Other extensions include speech transcription, voice replies, inline keyboards and ephemeral callback responses.

## Identity and history

Use the configured server origin for sign-in. Bind a short-lived challenge to the bot and sender, then require proof in the original Telegram account. Resolve the active Harness user and audience on every turn. An empty audience means any authenticated server user. Run only read operations using that user's model, quotas, synchronized skills and knowledge access.

The [update stream](https://core.telegram.org/bots/api#getting-updates) retains undelivered updates for at most 24 hours. The Bot API offers no general history scan. A topic routes replies but does not supply the transcript. Reuse a hidden Harness session per bot, user, chat and topic. Encrypt transcript entries and exclude them from normal lists, sync access and search. Read up to 24 recent entries for a turn. Fork the entire prefix through the selected answer. /reset clears a thread. /logout suspends access and schedules until the same account signs in again. /forget removes the account link and its sessions after confirmation. Model providers and Telegram have their own retention policies.

## Delivery

Use [setWebhook](https://core.telegram.org/bots/api#setwebhook) with a per-bot secret header and explicit update types. The built-in service calls Harness on loopback. Cloud uses the public HTTPS origin. Telegram supports ports 443, 80, 88 and 8443. Remove the webhook before getUpdates long polling. Polling still requires a sign-in URL reachable from the user's browser. Deduplicate retries and stop workers on disconnect.

## Access boundaries

- Private turns use the sender's permitted read tools. Group, guest and inline turns omit personal skills, memory and internal search. A Telegram group allowlist disables inline results because the destination cannot be verified.
- /context on lets a group administrator enable a one-hour in-memory window of up to 20 group messages, including bot context. Bot messages cannot initiate generation.
- /schedule takes an interval in minutes and a prompt. One recurring prompt runs per private topic. /schedule off cancels it. Delivery depends on an active account binding and worker.
- The Mini App menu opens the existing web client on HTTPS. Telegram Web may frame only the designated entry point. Normal Harness authentication still applies.
