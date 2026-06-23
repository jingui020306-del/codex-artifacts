# Codex Artifacts

Claude Artifacts-style live workspace for OpenAI Codex.

`codex-artifacts` gives Codex a local artifact panel: a side workspace where AI-generated HTML, Markdown, SVG, JSON, CSV, CSS, JavaScript, and text artifacts can be previewed, edited, versioned, and restored while Codex works on real project files.

Codex is excellent at editing repositories, running tests, and using your terminal. What it does not currently provide is a Claude Artifacts-style workspace where you can watch a generated report, module map, app mockup, or before/after comparison evolve live. This project fills that gap.

`codex-artifacts` fills that gap with a small local server:

- Watches an `artifacts/` folder
- Shows a live browser panel
- Auto-refreshes HTML and SVG previews
- Renders Markdown and text artifacts
- Switches between multiple artifacts with a compact artifact selector
- Provides a Preview / Code toggle
- Provides a compact version selector
- Lets you edit artifact source in the browser and save back to disk
- Records version snapshots on every change
- Restores previous versions into the current artifact file
- Defines artifacts as user-facing objects, with files acting as local backing storage
- Creates pending "Edit with Codex" requests from selected Markdown/text
- Exposes local JSON APIs and server-sent events
- Uses no runtime dependencies

It is not affiliated with Anthropic or OpenAI. It is an open-source compatibility layer inspired by the Claude Artifacts workflow, built for local Codex sessions.

It is designed for prompts like:

> "Codex, build an HTML project map and let me watch it live."

## Quick Start

```bash
git clone https://github.com/jingui020306-del/codex-artifacts.git
cd codex-artifacts
npm link
```

From any project:

```bash
codex-artifacts artifacts --demo
```

Then open:

```text
http://127.0.0.1:8787/
```

Edit files under `artifacts/` and the browser panel updates automatically.

## Common Codex Workflow

Ask Codex:

```text
Build an HTML artifact for the project map and show me the live preview.
```

Codex can run:

```bash
codex-artifacts artifacts --title "Project Map" --demo
```

Then Codex writes or updates:

```text
artifacts/project-map.html
artifacts/change-report.md
artifacts/before-after.html
```

The viewer keeps the preview live while the agent works.

## CLI

```bash
codex-artifacts [artifact-root] [options]
```

Options:

```text
--port <number>      Port to listen on. Default: 8787
--host <host>        Host to bind. Default: 127.0.0.1
--no-open            Do not open the browser automatically
--title <text>       Viewer title. Default: Codex Artifacts
--demo               Create a demo artifact if the root is empty
```

Examples:

```bash
codex-artifacts artifacts --demo
codex-artifacts artifacts --port 8788 --title "Change Report"
codex-artifacts reports --no-open
```

## Supported Artifact Types

| Extension | Preview |
|---|---|
| `.html`, `.htm` | Sandboxed browser iframe |
| `.svg` | Browser iframe |
| `.md`, `.markdown` | Built-in Markdown renderer |
| `.txt`, `.json`, `.csv`, `.css`, `.js` | Text preview |

## Version History

Every time a supported artifact changes, Codex Artifacts records an artifact version in:

```text
<artifact-root>/.codex-artifacts/versions/
```

The UI exposes versions through a compact version selector. For HTML and SVG files, choosing a version previews that historical state, and restore writes the chosen version back as the current artifact.

## Local API

```text
GET /api/artifacts
GET /api/artifacts/:id/history
POST /api/artifacts/:id/edit-requests
POST /api/artifacts/:id/restore
GET /raw/:id
PUT /raw/:id
GET /version/:id/:versionId
GET /events
GET /health
```

The `/events` endpoint uses server-sent events so the UI can react to file changes without manual refresh.

## Claude Artifacts-Style Parity Map

This project aims to reproduce the practical Claude Artifacts loop for Codex:

```text
agent creates artifact -> preview opens beside the work -> user edits/steers -> versions are preserved
```

| Claude Artifacts concept | Codex Artifacts support |
|---|---|
| Dedicated artifact window separate from chat | Local browser workspace |
| Preview generated content | HTML, SVG, Markdown, and text previews |
| Continue modifying an artifact | Codex updates files; browser refreshes live |
| Edit artifact source | Code tab saves back to disk |
| Edit selected artifact text | Prototype creates a pending `ArtifactEditRequest` and copyable Codex payload |
| Revisit previous versions | Compact version selector with snapshots |
| Restore an earlier artifact | Restore action writes the version back |
| Share/publish | File-backed artifacts can be committed or deployed |
| Artifact object identity | Defined in `docs/ARTIFACT_OBJECT_MODEL.md`; API migration planned |
| React component runtime | Planned via Sandpack/WebContainers |
| Chat-message provenance | Planned |
| Hosted public share links | Planned |

Current release:

- Live preview panel
- Compact multi-artifact switcher
- File-backed artifacts
- Version snapshots
- Browser source editor
- Version restore
- HTML/Markdown/text rendering
- Documented artifact object model
- Selection-scoped "Edit with Codex" request prototype

Roadmap to get closer to Claude Artifacts:

- "Try fixing with Codex" runtime-error flow
- API migration from raw file list to artifact objects
- React/Sandpack multi-file runtime
- Chat-message-level artifact provenance
- Export/share bundle
- Optional hosted publish target
- Packaged desktop app

Those are good next milestones.

The detailed parity plan lives in [docs/CLAUDE_ARTIFACTS_PARITY.md](docs/CLAUDE_ARTIFACTS_PARITY.md). The object model that keeps implementation from drifting into a generic file viewer lives in [docs/ARTIFACT_OBJECT_MODEL.md](docs/ARTIFACT_OBJECT_MODEL.md). Core work should follow those documents before adding unrelated developer-tool features.

## Why File-Backed?

Claude Artifacts treats artifacts as product objects inside chat. Codex works directly in your filesystem. This project leans into that:

- Artifacts can be committed to git
- Reports can include real test output
- Screenshots and generated files live beside the code
- Agents can update artifacts with ordinary file edits

## Development

```bash
npm run check
node ./bin/codex-artifacts.js artifacts --demo
```

## License

MIT
