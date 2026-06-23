#!/usr/bin/env node
import { startServer } from "../src/server.js";

function printHelp() {
  console.log(`codex-artifacts

Usage:
  codex-artifacts [artifact-root] [options]

Options:
  --port <number>      Port to listen on. Default: 8787
  --host <host>        Host to bind. Default: 127.0.0.1
  --no-open            Do not open the browser automatically
  --title <text>       Viewer title. Default: Codex Artifacts
  --demo               Create a demo artifact if the root is empty
  -h, --help           Show help

Examples:
  codex-artifacts artifacts --demo
  codex-artifacts artifacts --port 8788 --title "Project Report"
`);
}

function parseArgs(argv) {
  const args = {
    root: "artifacts",
    port: Number(process.env.CODEX_ARTIFACTS_PORT || 8787),
    host: "127.0.0.1",
    open: true,
    title: "Codex Artifacts",
    demo: false
  };

  const rest = [...argv];
  while (rest.length > 0) {
    const item = rest.shift();
    if (item === "-h" || item === "--help") {
      args.help = true;
      return args;
    }
    if (item === "--no-open") {
      args.open = false;
      continue;
    }
    if (item === "--demo") {
      args.demo = true;
      continue;
    }
    if (item === "--port") {
      args.port = Number(rest.shift());
      continue;
    }
    if (item === "--host") {
      args.host = rest.shift();
      continue;
    }
    if (item === "--title") {
      args.title = rest.shift();
      continue;
    }
    if (item?.startsWith("--")) {
      throw new Error(`Unknown option: ${item}`);
    }
    args.root = item;
  }

  if (!Number.isInteger(args.port) || args.port <= 0) {
    throw new Error("--port must be a positive integer");
  }
  if (!args.host) {
    throw new Error("--host cannot be empty");
  }
  if (!args.title) {
    throw new Error("--title cannot be empty");
  }
  return args;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`codex-artifacts: ${error.message}`);
    process.exitCode = 2;
    return;
  }

  if (args.help) {
    printHelp();
    return;
  }

  const server = await startServer(args);
  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
