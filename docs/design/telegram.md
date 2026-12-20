# Telegram as a Harness client

## What the token unlocks

[Bot API 10.5](https://core.telegram.org/bots/api#recent-changes) introduced
[setMySettings](https://core.telegram.org/bots/api#setmysettings). Verify identity with getMe,
configure the following capabilities and register commands with setMyCommands.
Use a dedicated token. Telegram has one webhook per bot and changing it moves delivery.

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

The [update stream](https://core.telegram.org/bots/api#getting-updates) retains undelivered updates for at most 24 hours. The Bot API offers no general history scan. A topic routes replies but does not supply the transcript. Keep a bounded encrypted text window per bot, user, chat and topic, separate from Harness sessions and search. Clear it with /reset. Do not save attachments or tool transcripts. Model providers and Telegram have their own retention policies.

## Delivery

Use [setWebhook](https://core.telegram.org/bots/api#setwebhook) with an HTTPS origin, per-bot secret header and explicit update types. Telegram supports ports 443, 80, 88 and 8443. Remove the webhook before getUpdates long polling. Polling still requires a sign-in URL reachable from the user's browser. Deduplicate retries and stop workers on disconnect.
