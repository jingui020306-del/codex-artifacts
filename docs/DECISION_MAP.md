# Decision Map: Claude Artifacts Parity For Codex

This map prevents code generation from drifting into a generic developer dashboard.

Rule: every implementation ticket must map directly to the Claude Artifacts parity spec in [CLAUDE_ARTIFACTS_PARITY.md](CLAUDE_ARTIFACTS_PARITY.md). If a task does not make the project more like Claude Artifacts, it is out of core scope.

## #1: What Is The Next Non-Negotiable Parity Slice?

Blocked by: none  
Type: Discuss

### Question

Which single slice should be implemented next so the product feels more like Claude Artifacts rather than a custom Codex dashboard?

### Answer

Resolved: **Phase 1 UI parity shell** was implemented before adding any new functional surface.

The completed slice changed only the artifact window shell:

- Replaced the left developer sidebar with a Claude-like artifact window layout.
- Kept artifact switching compact, not dashboard-like.
- Kept `Preview` / `Code` as the primary toggle.
- Replaced the big developer version list with a compact version selector.
- Added copy/download actions in the artifact toolbar.

No diff views, dashboards, analytics, project management, plugin systems, or new artifact types were added in this slice.

Next implementation work should move to #2 before touching #3-#6.

## #2: What Should The Artifact Object Model Be?

Blocked by: #1  
Type: Discuss

### Question

What is the minimum artifact object model needed to support Claude-like updates without inventing a separate product?

### Answer

Resolved: the project now uses the minimal object model in [ARTIFACT_OBJECT_MODEL.md](ARTIFACT_OBJECT_MODEL.md).

Key decision: files are backing storage, but the product model is user-facing `Artifact` objects with explicit `ArtifactVersion`, `ActiveArtifactTarget`, and `ArtifactEditRequest` records.

This keeps the next implementation work from treating the UI as a raw file list or developer dashboard.

## #3: How Should "Edit With Codex" Work?

Blocked by: none (#1 and #2 resolved)  
Type: Prototype

### Question

How do we imitate Claude's in-place Markdown edit request flow when Codex is outside the browser UI?

### Answer

Resolved: the first `ArtifactEditRequest` prototype is implemented.

The artifact window can create a pending edit request for a selected Markdown/text region and returns a copyable Codex payload. Requests are stored under `.codex-artifacts/edit-requests/` as JSON records containing:

- `request`: the structured `ArtifactEditRequest`
- `prompt`: the Codex-ready instruction payload

Known verification boundary: the HTTP request path and file persistence are verified. Browser automation could open the page and inspect the Markdown preview, but did not successfully create a native text selection through automated drag; manual browser verification is still needed for the floating selection button.

Next implementation work should move to #4 or deepen #3 with stronger manual/E2E coverage before adding broader features.

## #4: How Should Runtime Errors Become Agent Repair Requests?

Blocked by: none (#2 and #3 request shape resolved)
Type: Prototype

### Question

How do we imitate "Try fixing with Claude" for HTML/JS artifacts?

### Answer

Unresolved.

Expected output: capture iframe errors, display a repair action, and serialize error details into a Codex-ready `ArtifactEditRequest`.

## #5: Which Interactive Runtime Matches Claude Artifacts Closest?

Blocked by: #1  
Type: Research

### Question

Should React/component artifacts use Sandpack, WebContainers, a simple iframe bundle, or another runtime?

### Answer

Unresolved.

Expected output: compare options against Claude Artifacts behavior: fast preview, sandboxing, multi-file support, npm dependency support, local-file integration, and installation weight.

## #6: What Is The Publish/Share Story?

Blocked by: #2  
Type: Research

### Question

How should Codex Artifacts imitate Claude's publish/share/embed workflow while remaining local-first?

### Answer

Unresolved.

Expected output: choose a first share target: static export, GitHub Pages, local bundle, or hosted service. Defer implementation until UI parity and edit/repair loops are credible.
