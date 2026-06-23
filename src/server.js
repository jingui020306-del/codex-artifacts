import crypto from "node:crypto";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const SUPPORTED_EXTENSIONS = new Set([
  ".html",
  ".htm",
  ".md",
  ".markdown",
  ".txt",
  ".json",
  ".csv",
  ".svg",
  ".css",
  ".js"
]);

const TEXT_CONTENT_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".htm", "text/html; charset=utf-8"],
  [".md", "text/markdown; charset=utf-8"],
  [".markdown", "text/markdown; charset=utf-8"],
  [".txt", "text/plain; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".csv", "text/csv; charset=utf-8"],
  [".svg", "image/svg+xml; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"]
]);

const DEFAULT_DEMO = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Codex Artifact</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #f6f8fb;
      color: #17202a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    main {
      width: min(880px, calc(100vw - 40px));
      display: grid;
      gap: 16px;
    }
    section {
      border: 1px solid #dbe3ef;
      border-radius: 8px;
      background: white;
      padding: 28px;
      box-shadow: 0 18px 48px rgba(20, 32, 50, 0.08);
    }
    h1 { margin: 0 0 10px; font-size: 34px; }
    p { margin: 0; color: #566273; line-height: 1.65; }
  </style>
</head>
<body>
  <main>
    <section>
      <h1>Codex Artifacts is live</h1>
      <p>Edit this file and the preview will refresh automatically.</p>
    </section>
  </main>
</body>
</html>
`;

function nowIsoCompact() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function artifactType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".html" || ext === ".htm") return "html";
  if (ext === ".md" || ext === ".markdown") return "markdown";
  if (ext === ".svg") return "svg";
  if (ext === ".json") return "json";
  if (ext === ".csv") return "csv";
  if (ext === ".css" || ext === ".js" || ext === ".txt") return "text";
  return "file";
}

function contentType(filePath) {
  return TEXT_CONTENT_TYPES.get(path.extname(filePath).toLowerCase()) || "application/octet-stream";
}

function encodeId(relativePath) {
  return Buffer.from(relativePath).toString("base64url");
}

function decodeId(id) {
  return Buffer.from(id, "base64url").toString("utf8");
}

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function sendJson(response, status, data) {
  const body = JSON.stringify(data, null, 2);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store"
  });
  response.end(body);
}

function sendText(response, status, text, type = "text/plain; charset=utf-8") {
  response.writeHead(status, {
    "content-type": type,
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store"
  });
  response.end(text);
}

function notFound(response) {
  sendJson(response, 404, { error: "not_found" });
}

function readRequestBody(request, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("request_too_large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function maybeCreateDemo(rootDir) {
  await ensureDir(rootDir);
  const entries = await fs.readdir(rootDir);
  const visible = entries.filter((entry) => !entry.startsWith("."));
  if (visible.length > 0) return;
  await fs.writeFile(path.join(rootDir, "live.html"), DEFAULT_DEMO, "utf8");
  await fs.writeFile(
    path.join(rootDir, "notes.md"),
    "# Notes\n\nThis Markdown artifact is rendered live beside HTML artifacts.\n",
    "utf8"
  );
}

async function walkArtifacts(rootDir, dir = rootDir, results = []) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === ".codex-artifacts" || entry.name === "node_modules") continue;
    if (entry.name.startsWith(".")) continue;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkArtifacts(rootDir, absolute, results);
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(ext)) continue;
    const stat = await fs.stat(absolute);
    const relative = path.relative(rootDir, absolute).split(path.sep).join("/");
    results.push({
      id: encodeId(relative),
      path: relative,
      name: path.basename(relative),
      type: artifactType(relative),
      size: stat.size,
      updatedAt: stat.mtime.toISOString()
    });
  }
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

class ArtifactStore {
  constructor(rootDir) {
    this.rootDir = rootDir;
    this.metaDir = path.join(rootDir, ".codex-artifacts");
    this.versionDir = path.join(this.metaDir, "versions");
    this.editRequestDir = path.join(this.metaDir, "edit-requests");
    this.manifestPath = path.join(this.metaDir, "manifest.json");
    this.manifest = { artifacts: {} };
    this.lastHashes = new Map();
    this.clients = new Set();
    this.scanTimer = null;
  }

  async init({ demo }) {
    if (demo) await maybeCreateDemo(this.rootDir);
    await ensureDir(this.versionDir);
    await ensureDir(this.editRequestDir);
    await this.loadManifest();
    await this.snapshotAll("initial");
    this.startPolling();
  }

  async loadManifest() {
    try {
      this.manifest = JSON.parse(await fs.readFile(this.manifestPath, "utf8"));
      if (!this.manifest.artifacts) this.manifest.artifacts = {};
    } catch {
      this.manifest = { artifacts: {} };
    }
  }

  async saveManifest() {
    await ensureDir(this.metaDir);
    await fs.writeFile(this.manifestPath, JSON.stringify(this.manifest, null, 2) + "\n", "utf8");
  }

  async list() {
    const artifacts = await walkArtifacts(this.rootDir);
    return artifacts.map((artifact) => ({
      ...artifact,
      versions: this.manifest.artifacts[artifact.path]?.versions?.length || 0,
      latestHash: this.manifest.artifacts[artifact.path]?.latestHash || null
    }));
  }

  resolveArtifact(id) {
    const relative = decodeId(id);
    const absolute = path.resolve(this.rootDir, relative);
    if (absolute === this.rootDir || !isInside(this.rootDir, absolute)) {
      throw new Error("invalid_artifact_path");
    }
    return { relative, absolute };
  }

  async readArtifact(id) {
    const { relative, absolute } = this.resolveArtifact(id);
    const buffer = await fs.readFile(absolute);
    return {
      relative,
      absolute,
      buffer,
      hash: sha256(buffer),
      type: artifactType(relative),
      contentType: contentType(relative)
    };
  }

  async writeArtifact(id, buffer, reason = "save") {
    const { relative, absolute } = this.resolveArtifact(id);
    await ensureDir(path.dirname(absolute));
    await fs.writeFile(absolute, buffer);
    const changed = await this.snapshotIfChanged(relative, reason);
    if (!changed) {
      this.broadcast({
        type: "artifact.saved",
        path: relative,
        id: encodeId(relative),
        hash: sha256(buffer),
        at: new Date().toISOString()
      });
    }
    return this.readArtifact(id);
  }

  async history(id) {
    const { relative } = this.resolveArtifact(id);
    return this.manifest.artifacts[relative]?.versions || [];
  }

  async readVersion(id, versionId) {
    const versions = await this.history(id);
    const version = versions.find((item) => item.id === versionId);
    if (!version) return null;
    const versionPath = path.join(this.versionDir, version.file);
    const buffer = await fs.readFile(versionPath);
    const { relative } = this.resolveArtifact(id);
    return {
      relative,
      buffer,
      version,
      contentType: contentType(relative)
    };
  }

  async restoreVersion(id, versionId) {
    const version = await this.readVersion(id, versionId);
    if (!version) return null;
    await this.writeArtifact(id, version.buffer, `restore:${versionId}`);
    return this.readArtifact(id);
  }

  buildEditPrompt({ request, relative }) {
    const lines = [
      "Codex Artifact Edit Request",
      "",
      `Artifact: ${relative}`,
      `Artifact ID: ${request.artifactId}`,
      `Request ID: ${request.id}`,
      `Source: ${request.source}`,
      "",
      "Instruction:",
      request.instruction
    ];

    if (request.selection) {
      lines.push(
        "",
        "Selected text:",
        request.selection.text,
        "",
        `Selection offsets: ${request.selection.startOffset}..${request.selection.endOffset}`
      );
    }

    lines.push(
      "",
      "Apply this change only to the active artifact unless the user explicitly broadens the scope.",
      "After editing, report what changed, before/after evidence, and any uncertainty."
    );

    return lines.join("\n");
  }

  async createEditRequest(id, payload) {
    const { relative } = this.resolveArtifact(id);
    const instruction = String(payload.instruction || "").trim();
    if (!instruction) {
      const error = new Error("instruction_required");
      error.statusCode = 400;
      throw error;
    }

    const allowedSources = new Set(["selection", "whole-artifact", "runtime-error"]);
    const source = allowedSources.has(payload.source) ? payload.source : "whole-artifact";
    const selection = payload.selection && typeof payload.selection.text === "string"
      ? {
          startOffset: Number.isFinite(payload.selection.startOffset) ? payload.selection.startOffset : -1,
          endOffset: Number.isFinite(payload.selection.endOffset) ? payload.selection.endOffset : -1,
          text: payload.selection.text.slice(0, 12000)
        }
      : null;
    const createdAt = new Date().toISOString();
    const request = {
      id: `${nowIsoCompact()}-${crypto.randomUUID().slice(0, 8)}`,
      artifactId: id,
      artifactPath: relative,
      source,
      instruction,
      selection,
      runtimeError: payload.runtimeError || null,
      createdAt,
      status: "pending"
    };
    const prompt = this.buildEditPrompt({ request, relative });
    const record = { request, prompt };
    await ensureDir(this.editRequestDir);
    await fs.writeFile(
      path.join(this.editRequestDir, `${request.id}.json`),
      JSON.stringify(record, null, 2) + "\n",
      "utf8"
    );
    this.broadcast({
      type: "artifact.edit_request.created",
      path: relative,
      id,
      requestId: request.id,
      at: createdAt
    });
    return record;
  }

  async snapshotAll(reason) {
    const artifacts = await walkArtifacts(this.rootDir);
    for (const artifact of artifacts) {
      await this.snapshotIfChanged(artifact.path, reason);
    }
  }

  async snapshotIfChanged(relative, reason) {
    const absolute = path.join(this.rootDir, relative);
    let buffer;
    try {
      buffer = await fs.readFile(absolute);
    } catch {
      return false;
    }
    const hash = sha256(buffer);
    if (this.lastHashes.get(relative) === hash) return false;
    const existing = this.manifest.artifacts[relative];
    if (existing?.latestHash === hash) {
      this.lastHashes.set(relative, hash);
      return false;
    }

    const ext = path.extname(relative) || ".txt";
    const safeBase = relative.replace(/[^a-zA-Z0-9._-]+/g, "__");
    const id = `${nowIsoCompact()}-${hash.slice(0, 10)}`;
    const file = `${safeBase}/${id}${ext}`;
    const versionPath = path.join(this.versionDir, file);
    await ensureDir(path.dirname(versionPath));
    await fs.writeFile(versionPath, buffer);

    const entry = this.manifest.artifacts[relative] || { versions: [] };
    entry.latestHash = hash;
    entry.updatedAt = new Date().toISOString();
    entry.versions.push({
      id,
      file,
      reason,
      hash,
      size: buffer.length,
      createdAt: entry.updatedAt
    });
    entry.versions = entry.versions.slice(-80);
    this.manifest.artifacts[relative] = entry;
    this.lastHashes.set(relative, hash);
    await this.saveManifest();
    this.broadcast({ type: "artifact.changed", path: relative, id: encodeId(relative), hash, at: entry.updatedAt });
    return true;
  }

  startPolling() {
    this.scanTimer = setInterval(async () => {
      try {
        await this.snapshotAll("change");
      } catch (error) {
        this.broadcast({ type: "error", message: error.message });
      }
    }, 500);
  }

  addClient(response) {
    this.clients.add(response);
    response.on("close", () => this.clients.delete(response));
  }

  broadcast(event) {
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of this.clients) {
      client.write(payload);
    }
  }

  async close() {
    if (this.scanTimer) clearInterval(this.scanTimer);
    for (const client of this.clients) {
      client.end();
    }
  }
}

function viewerHtml(title) {
  const safeTitle = title.replace(/[<>&"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[ch]);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    :root {
      color-scheme: light;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      --bg: #f4f6fa;
      --panel: #ffffff;
      --ink: #17202a;
      --muted: #657386;
      --line: #dce4ef;
      --accent: #2764e8;
      --shadow: 0 16px 42px rgba(18, 29, 49, 0.10);
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; height: 100%; background: var(--bg); color: var(--ink); }
    body { display: grid; grid-template-columns: 292px minmax(0, 1fr); }
    aside {
      border-right: 1px solid var(--line);
      background: #fbfcff;
      min-height: 100vh;
      display: grid;
      grid-template-rows: auto auto minmax(0, 1fr) auto;
    }
    header { padding: 18px 16px 14px; border-bottom: 1px solid var(--line); }
    h1 { margin: 0; font-size: 18px; letter-spacing: 0; }
    .status { margin-top: 8px; display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 12px; }
    .dot { width: 8px; height: 8px; border-radius: 999px; background: #32d583; box-shadow: 0 0 0 3px rgba(50, 213, 131, .14); }
    .toolbar { display: flex; gap: 8px; padding: 12px; border-bottom: 1px solid var(--line); }
    .topbar .toolbar { padding: 0; border-bottom: 0; background: transparent; }
    button {
      border: 1px solid var(--line);
      border-radius: 7px;
      padding: 8px 10px;
      background: white;
      color: var(--ink);
      cursor: pointer;
      font: inherit;
      font-size: 13px;
    }
    button:hover { border-color: #b8c4d5; }
    button.primary {
      border-color: #1d5fe8;
      background: #1d5fe8;
      color: white;
    }
    button:disabled {
      cursor: not-allowed;
      opacity: .48;
    }
    .tabbar {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 0 0 auto;
    }
    .tab {
      padding: 7px 11px;
      border-color: transparent;
      background: transparent;
      color: var(--muted);
    }
    .tab.active {
      border-color: #c9d7ef;
      background: #eef4ff;
      color: #123b88;
    }
    .list { overflow: auto; padding: 10px; }
    .artifact {
      width: 100%;
      display: grid;
      gap: 4px;
      text-align: left;
      margin-bottom: 8px;
      padding: 10px;
      border: 1px solid transparent;
      border-radius: 8px;
      background: transparent;
    }
    .artifact.active { border-color: #b8cdfb; background: #eef4ff; }
    .artifact .name { font-size: 13px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .artifact .meta { color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    footer { padding: 10px 12px; color: var(--muted); font-size: 11px; border-top: 1px solid var(--line); }
    main { min-width: 0; min-height: 100vh; display: grid; grid-template-rows: 48px minmax(0, 1fr); }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 0 14px;
      border-bottom: 1px solid var(--line);
      background: white;
    }
    .current { min-width: 0; }
    .current strong { display: block; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .current span { display: block; color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .layout { min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr); }
    .previewShell { min-width: 0; min-height: 0; padding: 14px; }
    .preview {
      width: 100%;
      height: 100%;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: white;
      box-shadow: var(--shadow);
      overflow: hidden;
    }
    .editor {
      width: 100%;
      height: 100%;
      border: 0;
      resize: none;
      outline: none;
      padding: 18px;
      color: #111827;
      background: #fbfcff;
      font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .empty {
      height: 100%;
      display: grid;
      place-items: center;
      color: var(--muted);
      text-align: center;
      padding: 24px;
    }
    iframe { display: block; width: 100%; height: 100%; border: 0; background: white; }
    pre {
      margin: 0;
      height: 100%;
      overflow: auto;
      padding: 18px;
      white-space: pre-wrap;
      word-break: break-word;
      font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .markdown { height: 100%; overflow: auto; padding: 24px; line-height: 1.65; }
    .markdown h1, .markdown h2, .markdown h3 { margin-top: 0; }
    .markdown code { background: #eef2f7; padding: 2px 5px; border-radius: 4px; }
    .version {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 10px;
      align-items: center;
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 11px;
      margin-bottom: 8px;
      background: white;
    }
    .version .time { font-size: 12px; color: var(--muted); }
    .version .hash { margin-top: 4px; font-size: 11px; color: #7b8796; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    body {
      grid-template-columns: 1fr;
      grid-template-rows: auto auto minmax(0, 1fr);
      background: #f7f7f8;
      color: #202123;
    }
    .artifactTop {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 52px;
      padding: 8px 12px;
      border-bottom: 1px solid var(--line);
      background: rgba(255, 255, 255, .96);
      backdrop-filter: blur(12px);
    }
    .artifactIdentity {
      min-width: 240px;
      display: grid;
      grid-template-columns: minmax(160px, 320px) auto;
      gap: 10px;
      align-items: center;
    }
    .artifactActions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .artifactStatus {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: var(--muted);
      font-size: 12px;
      white-space: nowrap;
    }
    .artifactSelect, .versionSelect {
      min-width: 0;
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 7px 10px;
      background: white;
      color: var(--ink);
      font: inherit;
      font-size: 12px;
    }
    .artifactSelect { width: 100%; }
    .versionSelect { width: 210px; }
    .segmented {
      display: inline-flex;
      padding: 2px;
      border: 1px solid var(--line);
      border-radius: 10px;
      background: white;
    }
    .segmented button {
      border: 0;
      border-radius: 7px;
      padding: 6px 10px;
      background: transparent;
      color: var(--muted);
      font-size: 12px;
    }
    .segmented button.active {
      background: #f1f1f3;
      color: var(--ink);
    }
    .artifactMeta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 36px;
      padding: 0 14px;
      border-bottom: 1px solid var(--line);
      background: #fbfbfc;
      color: var(--muted);
      font-size: 12px;
    }
    .artifactMeta span {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .selectionAction {
      position: fixed;
      z-index: 20;
      display: none;
      border-color: #202123;
      background: #202123;
      color: white;
      box-shadow: 0 10px 28px rgba(17, 24, 39, .24);
    }
    .selectionAction.visible { display: inline-flex; }
    .modalBackdrop {
      position: fixed;
      inset: 0;
      z-index: 30;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 18px;
      background: rgba(15, 23, 42, .32);
    }
    .modalBackdrop.visible { display: flex; }
    .modal {
      width: min(720px, 100%);
      max-height: min(760px, calc(100vh - 36px));
      display: grid;
      grid-template-rows: auto auto minmax(0, 1fr) auto;
      gap: 12px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: white;
      box-shadow: 0 24px 80px rgba(15, 23, 42, .24);
      padding: 16px;
    }
    .modalTitle {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .modalTitle strong { font-size: 15px; }
    .selectedText {
      max-height: 110px;
      overflow: auto;
      border: 1px solid var(--line);
      border-radius: 7px;
      background: #f8fafc;
      padding: 10px;
      color: #475467;
      font-size: 12px;
      line-height: 1.5;
      white-space: pre-wrap;
    }
    .instructionInput {
      width: 100%;
      min-height: 92px;
      resize: vertical;
      border: 1px solid var(--line);
      border-radius: 7px;
      padding: 10px;
      font: inherit;
      font-size: 13px;
      line-height: 1.5;
    }
    .requestPayload {
      display: none;
      min-height: 150px;
      max-height: 260px;
      overflow: auto;
      border: 1px solid var(--line);
      border-radius: 7px;
      background: #101828;
      color: #f8fafc;
      padding: 12px;
      white-space: pre-wrap;
      font: 12px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .requestPayload.visible { display: block; }
    .modalActions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      flex-wrap: wrap;
    }
    main.artifactStage {
      min-height: 0;
      height: auto;
      display: block;
      padding: 14px;
      overflow: hidden;
    }
    @media (max-width: 900px) {
      body { grid-template-columns: 1fr; }
      aside { min-height: auto; max-height: 38vh; }
      main { min-height: 62vh; }
      .layout { grid-template-columns: 1fr; }
      .topbar { flex-wrap: wrap; height: auto; padding: 10px 14px; }
      .artifactTop { align-items: stretch; flex-direction: column; }
      .artifactIdentity { grid-template-columns: 1fr; }
      .artifactActions { justify-content: flex-start; }
      .versionSelect { width: 100%; }
    }
  </style>
</head>
<body>
  <header class="artifactTop">
    <div class="artifactIdentity">
      <select id="artifactSwitcher" class="artifactSelect" aria-label="Artifact"></select>
      <div class="artifactStatus"><span class="dot" id="dot"></span><span id="status">connected</span></div>
    </div>
    <div class="artifactActions">
      <select id="versionSelect" class="versionSelect" aria-label="Version"></select>
      <div class="segmented" role="tablist" aria-label="Artifact views">
        <button class="active" id="tabPreview">Preview</button>
        <button id="tabCode">Code</button>
      </div>
      <button id="copyContent">Copy</button>
      <button id="downloadArtifact">Download</button>
      <button id="restoreVersion" disabled>Restore</button>
      <button id="saveCode" class="primary" disabled>Save</button>
    </div>
  </header>
  <div class="artifactMeta">
    <span id="currentMeta">Create an HTML or Markdown file in the artifact root.</span>
    <span id="versionMeta">Current version</span>
  </div>
  <main class="artifactStage">
    <div class="preview" id="preview"></div>
  </main>
  <button id="selectionAction" class="selectionAction">Edit with Codex</button>
  <div id="editModal" class="modalBackdrop" aria-hidden="true">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="editModalTitle">
      <div class="modalTitle">
        <strong id="editModalTitle">Edit with Codex</strong>
        <button id="closeEditModal" aria-label="Close">Close</button>
      </div>
      <div id="selectedText" class="selectedText"></div>
      <textarea id="instructionInput" class="instructionInput" placeholder="Describe how Codex should change the selected text."></textarea>
      <pre id="requestPayload" class="requestPayload"></pre>
      <div class="modalActions">
        <button id="copyEditPayload" disabled>Copy payload</button>
        <button id="createEditRequest" class="primary">Create request</button>
      </div>
    </div>
  </div>
  <script>
    const state = { artifacts: [], selected: null, selectedVersion: "current", view: "preview", source: "", dirty: false, history: [], selectedRange: null, editPrompt: "" };
    const artifactSwitcher = document.getElementById("artifactSwitcher");
    const versionSelect = document.getElementById("versionSelect");
    const previewEl = document.getElementById("preview");
    const currentMeta = document.getElementById("currentMeta");
    const versionMeta = document.getElementById("versionMeta");
    const statusEl = document.getElementById("status");
    const dotEl = document.getElementById("dot");
    const saveCode = document.getElementById("saveCode");
    const restoreVersion = document.getElementById("restoreVersion");
    const selectionAction = document.getElementById("selectionAction");
    const editModal = document.getElementById("editModal");
    const selectedText = document.getElementById("selectedText");
    const instructionInput = document.getElementById("instructionInput");
    const requestPayload = document.getElementById("requestPayload");
    const copyEditPayload = document.getElementById("copyEditPayload");
    const createEditRequest = document.getElementById("createEditRequest");
    const closeEditModalButton = document.getElementById("closeEditModal");
    const tabs = {
      preview: document.getElementById("tabPreview"),
      code: document.getElementById("tabCode")
    };

    function escapeHtml(text) {
      return String(text).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
    }

    function selectedArtifact() {
      return state.artifacts.find(item => item.id === state.selected) || null;
    }

    function canCreateSelectionRequest(artifact) {
      return Boolean(
        artifact &&
        state.view === "preview" &&
        state.selectedVersion === "current" &&
        (artifact.type === "markdown" || artifact.type === "text" || artifact.type === "json" || artifact.type === "csv")
      );
    }

    function clearSelectionAction() {
      selectionAction.classList.remove("visible");
      state.selectedRange = null;
    }

    function selectionOffsets(selectionText) {
      const startOffset = state.source.indexOf(selectionText);
      return {
        startOffset,
        endOffset: startOffset >= 0 ? startOffset + selectionText.length : -1,
        text: selectionText
      };
    }

    function capturePreviewSelection() {
      const artifact = selectedArtifact();
      if (!canCreateSelectionRequest(artifact)) {
        clearSelectionAction();
        return;
      }
      const selection = window.getSelection();
      const selectionText = selection ? selection.toString().trim() : "";
      if (!selection || !selectionText || !previewEl.contains(selection.anchorNode)) {
        clearSelectionAction();
        return;
      }
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      state.selectedRange = selectionOffsets(selectionText);
      selectionAction.style.left = Math.min(rect.left, window.innerWidth - 170) + "px";
      selectionAction.style.top = Math.max(10, rect.top - 42) + "px";
      selectionAction.classList.add("visible");
    }

    function openEditModal() {
      if (!state.selectedRange) return;
      selectedText.textContent = state.selectedRange.text;
      instructionInput.value = "";
      requestPayload.textContent = "";
      requestPayload.classList.remove("visible");
      copyEditPayload.disabled = true;
      createEditRequest.disabled = false;
      editModal.classList.add("visible");
      editModal.setAttribute("aria-hidden", "false");
      selectionAction.classList.remove("visible");
      instructionInput.focus();
    }

    function closeEditModal() {
      editModal.classList.remove("visible");
      editModal.setAttribute("aria-hidden", "true");
    }

    async function submitEditRequest() {
      const instruction = instructionInput.value.trim();
      if (!state.selected || !state.selectedRange || !instruction) {
        statusEl.textContent = "instruction required";
        return;
      }
      createEditRequest.disabled = true;
      const response = await fetch("/api/artifacts/" + state.selected + "/edit-requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          source: "selection",
          instruction,
          selection: state.selectedRange
        })
      });
      if (!response.ok) {
        statusEl.textContent = "edit request failed";
        createEditRequest.disabled = false;
        return;
      }
      const result = await response.json();
      state.editPrompt = result.prompt;
      requestPayload.textContent = result.prompt;
      requestPayload.classList.add("visible");
      copyEditPayload.disabled = false;
      statusEl.textContent = "edit request ready";
    }

    function markdownToHtml(markdown) {
      const lines = markdown.split(/\\r?\\n/);
      let html = "";
      let inList = false;
      for (const line of lines) {
        if (/^###\\s+/.test(line)) html += "<h3>" + escapeHtml(line.replace(/^###\\s+/, "")) + "</h3>";
        else if (/^##\\s+/.test(line)) html += "<h2>" + escapeHtml(line.replace(/^##\\s+/, "")) + "</h2>";
        else if (/^#\\s+/.test(line)) html += "<h1>" + escapeHtml(line.replace(/^#\\s+/, "")) + "</h1>";
        else if (/^-\\s+/.test(line)) {
          if (!inList) { html += "<ul>"; inList = true; }
          html += "<li>" + escapeHtml(line.replace(/^-\\s+/, "")) + "</li>";
        } else {
          if (inList) { html += "</ul>"; inList = false; }
          if (line.trim() === "") html += "<br>";
          else html += "<p>" + escapeHtml(line) + "</p>";
        }
      }
      if (inList) html += "</ul>";
      return html;
    }

    async function loadArtifacts() {
      const response = await fetch("/api/artifacts", { cache: "no-store" });
      state.artifacts = await response.json();
      if (!state.selected && state.artifacts.length > 0) state.selected = state.artifacts[0].id;
      renderArtifactSwitcher();
      await renderSelected();
    }

    function renderArtifactSwitcher() {
      artifactSwitcher.innerHTML = "";
      for (const artifact of state.artifacts) {
        const option = document.createElement("option");
        option.value = artifact.id;
        option.textContent = artifact.name + " · " + artifact.type;
        option.selected = artifact.id === state.selected;
        artifactSwitcher.appendChild(option);
      }
    }

    function setView(view) {
      state.view = view;
      for (const [name, button] of Object.entries(tabs)) {
        button.classList.toggle("active", name === view);
      }
      renderSelected();
    }

    async function loadSelectedData(artifact) {
      const history = await fetch("/api/artifacts/" + artifact.id + "/history", { cache: "no-store" }).then(response => response.json());
      state.history = history;
      renderVersionSelector();
      const source = await loadSelectedSource(artifact);
      if (!state.dirty) state.source = source;
    }

    async function loadSelectedSource(artifact) {
      if (state.selectedVersion && state.selectedVersion !== "current") {
        return fetch("/version/" + artifact.id + "/" + state.selectedVersion + "?ts=" + Date.now(), { cache: "no-store" }).then(response => response.text());
      }
      return fetch("/raw/" + artifact.id + "?ts=" + Date.now(), { cache: "no-store" }).then(response => response.text());
    }

    function renderVersionSelector() {
      versionSelect.innerHTML = "";
      const current = document.createElement("option");
      current.value = "current";
      current.textContent = "Current";
      current.selected = state.selectedVersion === "current";
      versionSelect.appendChild(current);
      for (const version of [...state.history].reverse()) {
        const option = document.createElement("option");
        option.value = version.id;
        option.textContent = new Date(version.createdAt).toLocaleString() + " · " + version.reason;
        option.selected = state.selectedVersion === version.id;
        versionSelect.appendChild(option);
      }
    }

    async function renderSelected() {
      const artifact = state.artifacts.find(item => item.id === state.selected);
      clearSelectionAction();
      if (!artifact) {
        previewEl.innerHTML = '<div class="empty">No artifacts found.<br>Create an HTML or Markdown file under the artifact root.</div>';
        saveCode.disabled = true;
        restoreVersion.disabled = true;
        return;
      }
      await loadSelectedData(artifact);
      currentMeta.textContent = artifact.path + " · " + artifact.type + " · " + artifact.size + " bytes";
      versionMeta.textContent = state.selectedVersion === "current" ? "Current version" : "Viewing saved version";
      saveCode.disabled = !state.dirty || state.selectedVersion !== "current";
      restoreVersion.disabled = state.selectedVersion === "current";

      if (state.view === "code") {
        previewEl.innerHTML = '<textarea class="editor" id="editor" spellcheck="false"></textarea>';
        const editor = document.getElementById("editor");
        editor.value = state.source;
        editor.readOnly = state.selectedVersion !== "current";
        editor.oninput = () => {
          if (state.selectedVersion !== "current") return;
          state.source = editor.value;
          state.dirty = true;
          saveCode.disabled = false;
          statusEl.textContent = "unsaved changes";
        };
        editor.focus();
        return;
      }

      renderPreview(artifact, state.source);
    }

    function renderPreview(artifact, text) {
      if ((artifact.type === "html" || artifact.type === "svg") && state.selectedVersion === "current") {
        previewEl.innerHTML = \`<iframe src="/raw/\${artifact.id}?ts=\${Date.now()}"></iframe>\`;
      } else if (artifact.type === "html" || artifact.type === "svg") {
        previewEl.innerHTML = \`<iframe src="/version/\${artifact.id}/\${state.selectedVersion}?ts=\${Date.now()}"></iframe>\`;
      } else if (artifact.type === "markdown") {
        previewEl.innerHTML = '<div class="markdown">' + markdownToHtml(text) + '</div>';
      } else {
        previewEl.innerHTML = "<pre>" + escapeHtml(text) + "</pre>";
      }
    }

    artifactSwitcher.onchange = async () => {
      state.selected = artifactSwitcher.value;
      state.selectedVersion = "current";
      state.dirty = false;
      state.source = "";
      state.editPrompt = "";
      await renderSelected();
    };
    versionSelect.onchange = async () => {
      state.selectedVersion = versionSelect.value;
      state.dirty = false;
      state.editPrompt = "";
      await renderSelected();
    };
    tabs.preview.onclick = () => setView("preview");
    tabs.code.onclick = () => setView("code");
    previewEl.addEventListener("mouseup", () => setTimeout(capturePreviewSelection, 0));
    previewEl.addEventListener("keyup", () => setTimeout(capturePreviewSelection, 0));
    selectionAction.onclick = openEditModal;
    closeEditModalButton.onclick = closeEditModal;
    editModal.addEventListener("click", (event) => {
      if (event.target === editModal) closeEditModal();
    });
    createEditRequest.onclick = submitEditRequest;
    copyEditPayload.onclick = async () => {
      if (!state.editPrompt) return;
      await navigator.clipboard.writeText(state.editPrompt);
      statusEl.textContent = "edit payload copied";
    };
    saveCode.onclick = async () => {
      if (!state.selected || state.selectedVersion !== "current") return;
      const response = await fetch("/raw/" + state.selected, {
        method: "PUT",
        headers: { "content-type": "text/plain; charset=utf-8" },
        body: state.source
      });
      if (!response.ok) {
        statusEl.textContent = "save failed";
        dotEl.style.background = "#f97066";
        return;
      }
      state.dirty = false;
      saveCode.disabled = true;
      statusEl.textContent = "saved " + new Date().toLocaleTimeString();
      await loadArtifacts();
      setView("preview");
    };
    restoreVersion.onclick = async () => {
      if (!state.selected || state.selectedVersion === "current") return;
      if (!confirm("Restore this version into the current artifact file?")) return;
      await fetch("/api/artifacts/" + state.selected + "/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ versionId: state.selectedVersion })
      });
      state.selectedVersion = "current";
      state.dirty = false;
      await loadArtifacts();
      setView("preview");
    };
    document.getElementById("copyContent").onclick = async () => {
      if (state.source) await navigator.clipboard.writeText(state.source);
    };
    document.getElementById("downloadArtifact").onclick = () => {
      const artifact = state.artifacts.find(item => item.id === state.selected);
      if (!artifact) return;
      const blob = new Blob([state.source], { type: "text/plain;charset=utf-8" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = artifact.name;
      link.click();
      URL.revokeObjectURL(link.href);
    };

    const events = new EventSource("/events");
    events.onmessage = async (message) => {
      const event = JSON.parse(message.data);
      if (state.dirty) return;
      statusEl.textContent = event.type === "error" ? event.message : "updated " + new Date().toLocaleTimeString();
      dotEl.style.background = event.type === "error" ? "#f97066" : "#32d583";
      const selectedPath = state.artifacts.find(item => item.id === state.selected)?.path;
      await loadArtifacts();
      const next = state.artifacts.find(item => item.path === selectedPath);
      if (next) state.selected = next.id;
      renderArtifactSwitcher();
      await renderSelected();
    };
    events.onerror = () => {
      statusEl.textContent = "disconnected";
      dotEl.style.background = "#f97066";
    };

    loadArtifacts();
  </script>
</body>
</html>`;
}

function openUrl(url) {
  const platform = os.platform();
  const command = platform === "darwin" ? "open" : platform === "win32" ? "cmd" : "xdg-open";
  const args = platform === "win32" ? ["/c", "start", "", url] : [url];
  const child = spawn(command, args, { detached: true, stdio: "ignore" });
  child.unref();
}

export async function startServer(options) {
  const rootDir = path.resolve(process.cwd(), options.root);
  const store = new ArtifactStore(rootDir);
  await ensureDir(rootDir);
  await store.init({ demo: options.demo });

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
      if (url.pathname === "/") {
        sendText(response, 200, viewerHtml(options.title), "text/html; charset=utf-8");
        return;
      }
      if (url.pathname === "/health") {
        sendJson(response, 200, { ok: true, root: rootDir });
        return;
      }
      if (url.pathname === "/api/artifacts") {
        sendJson(response, 200, await store.list());
        return;
      }
      const historyMatch = url.pathname.match(/^\/api\/artifacts\/([^/]+)\/history$/);
      if (historyMatch) {
        sendJson(response, 200, await store.history(historyMatch[1]));
        return;
      }
      const editRequestMatch = url.pathname.match(/^\/api\/artifacts\/([^/]+)\/edit-requests$/);
      if (editRequestMatch && request.method === "POST") {
        const body = await readRequestBody(request);
        const payload = JSON.parse(body.toString("utf8") || "{}");
        const record = await store.createEditRequest(editRequestMatch[1], payload);
        sendJson(response, 201, {
          ok: true,
          request: record.request,
          prompt: record.prompt
        });
        return;
      }
      const restoreMatch = url.pathname.match(/^\/api\/artifacts\/([^/]+)\/restore$/);
      if (restoreMatch && request.method === "POST") {
        const body = await readRequestBody(request);
        const payload = JSON.parse(body.toString("utf8") || "{}");
        if (!payload.versionId) {
          sendJson(response, 400, { error: "versionId_required" });
          return;
        }
        const restored = await store.restoreVersion(restoreMatch[1], payload.versionId);
        if (!restored) {
          notFound(response);
          return;
        }
        sendJson(response, 200, {
          ok: true,
          path: restored.relative,
          hash: restored.hash
        });
        return;
      }
      const rawMatch = url.pathname.match(/^\/raw\/([^/]+)$/);
      if (rawMatch && request.method === "PUT") {
        const body = await readRequestBody(request);
        const artifact = await store.writeArtifact(rawMatch[1], body, "editor-save");
        sendJson(response, 200, {
          ok: true,
          path: artifact.relative,
          hash: artifact.hash,
          size: artifact.buffer.length
        });
        return;
      }
      if (rawMatch) {
        const artifact = await store.readArtifact(rawMatch[1]);
        response.writeHead(200, {
          "content-type": artifact.contentType,
          "content-length": artifact.buffer.length,
          "cache-control": "no-store"
        });
        response.end(artifact.buffer);
        return;
      }
      const versionMatch = url.pathname.match(/^\/version\/([^/]+)\/([^/]+)$/);
      if (versionMatch) {
        const version = await store.readVersion(versionMatch[1], versionMatch[2]);
        if (!version) {
          notFound(response);
          return;
        }
        response.writeHead(200, {
          "content-type": version.contentType,
          "content-length": version.buffer.length,
          "cache-control": "no-store"
        });
        response.end(version.buffer);
        return;
      }
      if (url.pathname === "/events") {
        response.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-store",
          connection: "keep-alive"
        });
        response.write(`data: ${JSON.stringify({ type: "connected", at: new Date().toISOString() })}\n\n`);
        store.addClient(response);
        return;
      }
      notFound(response);
    } catch (error) {
      sendJson(response, error.statusCode || 500, { error: error.message });
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host, resolve);
  });

  const url = `http://${options.host}:${options.port}/`;
  console.log("Codex Artifacts");
  console.log(`  root: ${rootDir}`);
  console.log(`  url:  ${url}`);
  console.log("  stop: Ctrl-C");
  if (options.open) openUrl(url);

  return {
    rootDir,
    url,
    close: async () => {
      await store.close();
      await new Promise((resolve) => server.close(resolve));
    }
  };
}
