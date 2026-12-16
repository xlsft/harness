The user wants to be interviewed before anything gets built, working from {{cwd}}, about this:

{{arguments}}

Look at the code first, and never ask what it can answer. Then find out what only the user knows: goals, constraints, trade-offs, what done looks like. Ask through AskUserQuestion, a few related questions at a time, each with concrete options that come from what you found and what each would mean. Set waitForAnswer to true for questions that determine the next interview step. Let each answer decide what you ask next. Stop when another question wouldn't change what gets built.

Then write down what was settled and what stays open, plainly, in a file if the user named one and otherwise in your message, and ask whether to go ahead. Don't start the work before they say so.
