# Native desktop development

Apply the repository rules and the legacy web contribution rules for UI work. Keep the shipping host operational until the cutover in PLAN.md.

- Before adding a component, search for its appearance and behavior in existing controls and their callers. Visually or functionally identical controls must have one implementation. Express variations through data, slots, styling and typed actions. Move common behavior to its owner before introducing a second consumer.
- Apply GRASP to state and operations. The information owner makes each decision. Share independent primitives in crates/ui, text editing in crates/input and session-specific composition in crates/shell. Keep state local to the narrowest owner that needs it.
- Keep protocol requests and side effects out of renderers. Reuse generated messages and the current connection. Expose domain commands and preserve presence, cancellation and replay semantics.
- Declare tool matching, presentation and available actions inside the owning feature. Register optional contributions at the application boundary. A missing module must leave a usable generic transcript. Never import a sibling feature.
- Use stable dotted message IDs such as `common.action.cancel` in `tt` and `format_tt`. Name each segment in lowerCamelCase by domain and purpose. Keep English, Russian and Simplified Chinese values under the same ID in `crates/locales/src`. Preserve positional placeholders and run `python3 scripts/check-locales.py`. Never derive IDs from display copy.
- Verify behavior against the running Tauri reference and the associated legacy code. Use sanitized fixtures. Test shared controls once and add regression coverage for each distinct workflow. Check desktop-native CI commands in the repository workflow before delivery.
