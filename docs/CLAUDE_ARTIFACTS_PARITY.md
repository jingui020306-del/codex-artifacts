# Claude Artifacts Parity Spec

This project should imitate the Claude Artifacts workflow for Codex, not invent an unrelated artifact viewer.

## Source Of Truth

Primary references:

- Claude Help Center: <https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them>
- Claude release notes: <https://support.claude.com/en/articles/12138966-release-notes>

Key behaviors from Claude's documented artifact model:

1. Artifacts are substantial, standalone pieces of content likely to be edited, reused, or referenced later.
2. Artifacts appear in a dedicated window separate from the main conversation.
3. Common artifact types include Markdown/plain text documents, code snippets, single-page HTML, SVG, diagrams, flowcharts, and interactive React components.
4. Users iterate by asking Claude to modify the artifact; changes appear directly in the artifact window.
5. Markdown artifacts support in-place edit requests: highlight text, choose "Edit with Claude", and submit an instruction.
6. Users can switch between versions using a version selector.
7. The artifact window exposes actions to view underlying code, copy content, and download files.
8. Multiple artifacts can exist in one conversation; users can switch between them and select which artifact Claude should reference.
9. If an artifact errors, the UI offers a "Try fixing with Claude" path that sends error details back into the conversation.
10. Artifacts can be accessed later from a dedicated artifacts space/sidebar.
11. Published/shared artifacts can be embedded.

## Product Principle

Do not add features merely because they are useful in a developer tool.

Every new feature should map to one of these Claude Artifacts concepts:

- dedicated artifact window
- preview/code toggle
- version selector
- edit-with-agent flow
- copy/download/publish actions
- multiple artifact switcher
- error-to-agent repair loop
- persistent artifact library
- interactive component runtime

If a proposed feature does not map to the list above, it belongs in a separate "developer extensions" backlog, not the core parity path.

## Current State

Implemented:

- Local artifact window in a browser
- Compact artifact switcher
- Preview / Code toggle
- Compact version selector
- Copy/download action cluster
- Source editing and save-back-to-disk
- Version restore
- Live reload from file changes
- HTML, SVG, Markdown, and text preview
- Pending `ArtifactEditRequest` creation for selection-scoped edits

Partially matching:

- Dedicated artifact window: currently standalone browser window, not embedded next to Codex chat.
- Multiple artifacts: compact selector exists, but not yet tied to Codex conversation targeting.
- Version selector: compact selector exists, but not yet a full Claude-like version timeline.
- Artifact object model: documented in [ARTIFACT_OBJECT_MODEL.md](ARTIFACT_OBJECT_MODEL.md), but not fully reflected in API responses yet.
- In-place "Edit with Claude" text selection flow: prototype exists for Markdown/text selections, but still hands a copyable Codex payload to the user instead of sending directly into Codex chat.

Not yet matching:

- "Try fixing with Claude" error flow
- Publish/share/embed flow
- Persistent artifact library across projects
- React/Sandpack-style interactive component runtime
- Chat-message provenance and artifact reference targeting

## Implementation Order

### Phase 1: UI Parity Before More Features

Goal: make the viewer look and behave like an artifact window, not a generic dashboard.

1. Replace the left developer sidebar with a Claude-like artifact shell:
   - top artifact title
   - compact artifact switcher
   - Preview / Code toggle
   - version selector
   - copy/download actions
2. Move version history behind a selector instead of showing it as a primary developer panel.
3. Add a clear "current artifact target" state so Codex knows which artifact follow-up edits should update.

The target model for this phase is defined in [ARTIFACT_OBJECT_MODEL.md](ARTIFACT_OBJECT_MODEL.md).

### Phase 2: Edit-With-Agent Flow

Goal: match the Claude artifact iteration loop.

1. Allow text selection inside Markdown/plain text artifacts.
2. Show an "Edit with Codex" action near selected text.
3. Store pending edit requests as structured artifact instructions. Implemented in `.codex-artifacts/edit-requests/`.
4. Provide a copyable or file-backed prompt that Codex can consume to apply the edit. Implemented as a copyable payload returned from the request API.

### Phase 3: Error Repair Flow

Goal: match "Try fixing with Claude".

1. Capture iframe runtime errors from HTML/SVG/JS artifacts.
2. Show a "Try fixing with Codex" action.
3. Convert console/runtime errors into an edit instruction for the active artifact.

### Phase 4: Interactive Runtime

Goal: support Claude-like React component artifacts.

1. Add Sandpack or a similar browser runtime.
2. Support multi-file artifacts.
3. Keep the sandbox isolated and file-backed.

### Phase 5: Library And Share

Goal: match artifact persistence and distribution.

1. Add a project artifact library.
2. Add export bundles.
3. Add publish/share targets.
4. Add embeddable output.

## Non-Goals For Core Parity

These are useful but should not be prioritized until parity is stronger:

- Git-style diff viewer
- Analytics dashboards
- Arbitrary plugin system
- Multi-user collaboration
- Heavy project management UI

They can be revisited as optional developer extensions after the core Claude Artifacts loop feels right.
