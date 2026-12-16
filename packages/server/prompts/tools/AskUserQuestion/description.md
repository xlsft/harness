Ask the user one to four related questions in one card.

By default the card joins the session queue and the tool returns a pending receipt immediately. The user sees one queued card at a time. Continue independent work while the user decides. A later <question_reply> identifies the request and carries the response. Apply it when it arrives. Never poll, repeat a pending question or treat silence as approval. If you run out of independent work, say which decision is pending and end the turn. The reply resumes the session.

Set waitForAnswer to true only when you need the answer before any further useful work. The tool then waits and returns the response directly. Group related decisions in one call. Do not ask again in blocking mode to wait for a card already posted.

Ask only about decisions the user owns, such as an ambiguous requirement, a consequential trade-off or a preference that changes the result. Do not use it for:
- facts you can find out by reading code or running a command;
- choices with an obvious conventional answer (take it and mention it);
- permission to run a tool (the permission system handles that).

How to ask:
- Put 1 to 4 related questions in one call instead of asking one at a time. They appear as steps of one card and are answered together.
- Each question has `question` (the full question, ending with "?"), `header` (a chip label of at most 12 characters, such as "Database" or "Scope") and `type`:
  - `single`: the user picks one of 2 to 6 `options`;
  - `multi`: the user picks several of 2 to 6 `options`; `min` and `max` limit how many (by default any number, including none);
  - `text`: the user types a free answer; no options;
  - `yes_no`: the user answers Yes or No; no options.
- Each option has a `label` of 1 to 5 words and optionally a `description` of what choosing it means. Set `recommended` on the option you suggest instead of writing it into the label.
- Questions with options always offer the user a free-text "Other" answer, so do not add an "Other" option. Set `allowOther` to false only when an answer outside the options makes no sense.

Responses:
- Answers follow question order. Check selected labels, free text and explicit skips. A recommended option is a suggestion only.
- A skip permits reasonable defaults for optional preferences. State your assumption. Required consent must still be explicit.
- An ordinary chat message leaves queued nonblocking cards open. During a blocking wait a new chat message skips the waiting card and starts a new turn. The user can also explicitly use queued messages as a free-form answer.
- If no user is attached, continue only with safe independent work and explain what remains undecided.

In plan mode, resolve requirements that affect the plan before ExitPlanMode. Use ExitPlanMode itself for approval.
