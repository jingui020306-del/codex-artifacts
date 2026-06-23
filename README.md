# Codex Artifacts

A local Claude Artifacts-style live preview panel for Codex-generated artifacts.

Codex is excellent at editing real project files, running tests, and using your terminal. What it does not currently provide is a Claude Artifacts-style live panel where you can watch an HTML report, module map, or before/after comparison update as the agent edits it.

`codex-artifacts` fills that gap with a small local server:

- Watches an `artifacts/` folder
- Shows a live browser panel
- Auto-refreshes HTML and SVG previews
- Renders Markdown and text artifacts
- Lists multiple artifacts in a sidebar
- Provides Preview, Code, and Versions tabs
- Lets you edit artifact source in the browser and save back to disk
- Records version snapshots on every change
- Restores previous versions into the current artifact file
- Exposes local JSON APIs and server-sent events
- Uses no runtime dependencies

It is designed for prompts like:

> "Codex, build an HTML project map and let me watch it live."

## Quick Start

```bash
git clone https://github.com/YOUR_NAME/codex-artifacts.git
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

Every time a supported artifact changes, Codex Artifacts records a snapshot in:

```text
<artifact-root>/.codex-artifacts/versions/
```

The UI shows recent versions in the right sidebar. For HTML and SVG files, clicking a version previews that historical snapshot.

## Local API

```text
GET /api/artifacts
GET /api/artifacts/:id/history
POST /api/artifacts/:id/restore
GET /raw/:id
PUT /raw/:id
GET /version/:id/:versionId
GET /events
GET /health
```

The `/events` endpoint uses server-sent events so the UI can react to file changes without manual refresh.

## How It Compares To Claude Artifacts

This project aims to give Codex the most important artifact loop:

```text
agent edits file -> live preview updates -> user watches and steers
```

Current capabilities:

- Live preview panel
- Multi-artifact sidebar
- File-backed artifacts
- Version snapshots
- Browser source editor
- Version restore
- HTML/Markdown/text rendering

Not yet implemented:

- React/Sandpack multi-file runtime
- Artifact comments
- Chat-message-level artifact provenance
- Built-in diff view between versions
- Packaged desktop app

Those are good next milestones.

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
