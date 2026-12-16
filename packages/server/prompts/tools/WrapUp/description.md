Closes a turn because the session's provider is nearly out of usage: the user sees a small box under your last message with a recap, and optionally one question with buttons. A click on a button sends its label to you as the user's reply.

Call it only when the usage limit is nearly reached: the `usage_limit_wrap_up` reminder says so in this turn, or the user asks you to stop for that reason. Do not call it to end an ordinary turn — ordinary work, however many steps it took, ends with your answer alone. It is not a summary ritual, not a sign that the work is done, and a decision the user must make goes through AskUserQuestion instead.

Call it once, after the last tool call of the turn and before your closing message: your full answer still comes after the box, and the box does not replace it. Make no more tool calls after it in this turn.

- `recap`: two or three short sentences on what is now true and where it stands, including what is not done or not verified (nothing committed, not checked in the app). The user may read it away from the conversation, so do not point at anything else ("see above", "listed below").
- `ask`: only when stopping leaves the user a decision right now, such as whether to continue when the limit resets. One decision in one short sentence, without the reason, your recommendation or the options. Leave it out when nothing waits on them. Do not repeat this question in your closing message.
- `actions`: the answers to `ask`, one or two, in the user's words ("Yes, fix it", "Later"). The first is your recommendation; add a second only if the user might really pick it.
