# Codex Artifacts Context

Codex Artifacts gives Codex a Claude Artifacts-style artifact workspace. The language below keeps the product centered on user-facing artifacts rather than a generic file browser or developer dashboard.

## Language

**Artifact**:
A substantial, standalone piece of generated or edited content that the user can preview, revisit, modify, copy, download, or publish.
_Avoid_: File, raw file, document tab, preview item

**Artifact Version**:
A restorable point-in-time state of an Artifact that can be selected from the artifact window.
_Avoid_: Snapshot file, backup, history row, diff entry

**Active Artifact Target**:
The Artifact that the user or agent is currently referring to for a follow-up edit, repair, copy, download, or version action.
_Avoid_: Selected file, current row, active path

**Artifact Edit Request**:
A structured instruction asking Codex to modify a specific Artifact, optionally scoped to a selected region or runtime error.
_Avoid_: Prompt snippet, TODO, chat note

**Artifact Window**:
The dedicated workspace where the Active Artifact Target is previewed, edited, versioned, copied, downloaded, or repaired.
_Avoid_: Dashboard, file manager, admin panel
