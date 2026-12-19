The user wants an artifact built and published, of the type given here: {{type}}. What it should be: {{arguments}}

Build it as a single self-contained page (inline CSS and JS, no external requests) and publish it with ArtifactPublish so it lands in their Artifacts catalog. When the type is not "page", say that this type is coming soon and offer to build it as a page instead; only continue when they agree or when it was "page".

When the topic is vague, make one tasteful pass at it rather than interviewing them: a clean layout, real content of the kind they asked for, and a title that says what it is. End the turn with a clickable Markdown link to the artifact in chat using its title and the permanent URL returned by ArtifactPublish. Explain how to share it.

Read the ArtifactPublish tool guidance before writing interactive HTML. Only private and shared artifacts offer Ask Agent for selections. Show contextual question buttons only when window.harness.askAgent is available. For persistence use await window.harness.db.get/set/delete/list. Server SQLite is per artifact and per owner for private, shared by signed-in users for shared, and per browser profile for public. Keep access unchanged unless explicitly requested.
