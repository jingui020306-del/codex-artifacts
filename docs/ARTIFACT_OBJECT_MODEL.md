# Artifact Object Model

This model keeps Codex Artifacts aligned with Claude Artifacts. The runtime may stay file-backed, but the product model is not "a list of files"; it is a set of user-facing artifacts with explicit targets, versions, and edit requests.

## Claude Mapping

| Claude Artifacts concept | Codex Artifacts object |
|---|---|
| Generated standalone artifact | `Artifact` |
| Version selector | `ArtifactVersion` |
| Current artifact Claude should modify | `ActiveArtifactTarget` |
| "Edit with Claude" selection flow | `ArtifactEditRequest` |
| "Try fixing with Claude" error flow | `ArtifactEditRequest` with `source: "runtime-error"` |
| Artifact side window | `ArtifactWindowState` |

## Artifact

An `Artifact` is the user-facing object. A backing file is storage, not identity by itself.

```ts
type Artifact = {
  id: string;
  title: string;
  kind: ArtifactKind;
  backingPath: string;
  contentType: string;
  size: number;
  createdAt: string | null;
  updatedAt: string;
  latestVersionId: string | null;
  versionCount: number;
};

type ArtifactKind =
  | "html"
  | "markdown"
  | "svg"
  | "text"
  | "json"
  | "csv"
  | "code"
  | "react";
```

Rules:

- `id` must remain stable when the artifact title changes.
- `title` is what appears in the artifact switcher and window header.
- `backingPath` is internal local storage and should not be the primary UI label unless no title exists yet.
- `kind` chooses the preview/runtime behavior.
- Multiple files can later back one artifact, but the UI should still present one artifact object.

## Artifact Version

An `ArtifactVersion` is the object behind the version selector. It is not a developer changelog entry.

```ts
type ArtifactVersion = {
  id: string;
  artifactId: string;
  label: string;
  reason: VersionReason;
  hash: string;
  size: number;
  createdAt: string;
  backingPath: string;
};

type VersionReason =
  | "created"
  | "agent-edit"
  | "user-save"
  | "restore"
  | "runtime-repair"
  | "external-change";
```

Rules:

- Versions belong to an artifact, not merely to a path.
- The version selector should show compact user-facing labels such as "Latest" or a timestamp.
- Restoring a version creates a new current state; it should not erase the old version chain.

## Active Artifact Target

The `ActiveArtifactTarget` answers: "which artifact is Codex supposed to work on next?"

```ts
type ActiveArtifactTarget = {
  artifactId: string;
  versionId: string | null;
  viewMode: "preview" | "code";
  selectedRange: ArtifactSelection | null;
};

type ArtifactSelection = {
  startOffset: number;
  endOffset: number;
  text: string;
};
```

Rules:

- Every edit, repair, restore, copy, and download action must target the active artifact explicitly.
- Switching artifacts clears selection-scoped edit state unless the request has already been submitted.
- Selecting an older version changes preview state, but follow-up edits should resolve back to the artifact's current editable state unless the user explicitly restores first.

## Artifact Edit Request

An `ArtifactEditRequest` is the bridge between the artifact window and Codex. It is deliberately structured so Codex can consume it without guessing which file or region is meant.

```ts
type ArtifactEditRequest = {
  id: string;
  artifactId: string;
  source: "selection" | "whole-artifact" | "runtime-error";
  instruction: string;
  selection: ArtifactSelection | null;
  runtimeError: ArtifactRuntimeError | null;
  createdAt: string;
  status: "pending" | "applied" | "dismissed";
};

type ArtifactRuntimeError = {
  message: string;
  stack: string | null;
  filename: string | null;
  line: number | null;
  column: number | null;
};
```

Rules:

- "Edit with Codex" creates a pending request before code changes are attempted.
- "Try fixing with Codex" is the same request shape with runtime error details attached.
- Requests should be inspectable and copyable so the user can hand them to Codex even before deeper app integration exists.
- A request is scoped to exactly one artifact.

## Artifact Window State

The artifact window is the dedicated workspace around the active artifact.

```ts
type ArtifactWindowState = {
  artifacts: Artifact[];
  activeTarget: ActiveArtifactTarget | null;
  pendingRequestId: string | null;
};
```

Rules:

- The primary UI is the active artifact, not a project dashboard.
- The artifact switcher changes `activeTarget.artifactId`.
- The Preview / Code toggle changes only `activeTarget.viewMode`.
- The version selector changes viewed version state without turning the UI into a history browser.

## Implementation Implications

The current server can keep scanning an artifact directory, but API responses should gradually move toward these objects:

- `GET /api/artifacts` should return `Artifact[]`.
- `GET /api/artifacts/:id/history` should return `ArtifactVersion[]`.
- `POST /api/artifacts/:id/edit-requests` writes an `ArtifactEditRequest`.
- Runtime error capture should produce an `ArtifactEditRequest`, not a loose console log.

This is the boundary that keeps future work close to Claude Artifacts. If a proposed object does not support artifact preview, version selection, edit requests, runtime repair, copy/download, library, or share/publish behavior, it belongs outside the core parity model.
