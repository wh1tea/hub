#!/usr/bin/env node
// Unified local server for Task, Vocabulary and Ideas.
// Serves ./public and exposes three namespaced JSON APIs over ./data.
// No dependencies: Node's built-in http/fs is enough.

import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sendJson, serveStatic } from "./src/server/http.mjs";
import { routeTask } from "./src/server/task.mjs";
import { routeVocab } from "./src/server/vocab.mjs";
import { routeIdeas } from "./src/server/ideas.mjs";
import { routeLog } from "./src/server/log.mjs";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC = join(ROOT, "public");
const DATA_DIR = process.env.DATA_DIR ?? join(ROOT, "data");
const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT ?? 2027);

const ctx = { root: ROOT, publicDir: PUBLIC, dataDir: DATA_DIR };

async function route(request, response) {
  const { pathname } = new URL(
    request.url,
    `http://${request.headers.host ?? HOST}`,
  );
  const method = request.method ?? "GET";

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    if (pathname === "/api/task" || pathname.startsWith("/api/task/")) {
      return routeTask(request, response, pathname, method, ctx);
    }
    if (pathname === "/api/vocab" || pathname.startsWith("/api/vocab/")) {
      return routeVocab(request, response, pathname, method, ctx);
    }
    if (pathname === "/api/ideas" || pathname.startsWith("/api/ideas/")) {
      return routeIdeas(request, response, pathname, method, ctx);
    }
    if (pathname === "/api/log" || pathname.startsWith("/api/log/")) {
      return routeLog(request, response, pathname, method, ctx);
    }
    return sendJson(response, 404, { error: "not found" });
  }

  if (method === "GET" || method === "HEAD") {
    return serveStatic(PUBLIC, response, pathname);
  }
  return sendJson(response, 405, { error: "method not allowed" });
}

const server = createServer((request, response) => {
  route(request, response).catch((error) => {
    console.error(`[hub] ${request.method} ${request.url}: ${error.message}`);
    if (!response.headersSent) {
      sendJson(response, error.status ?? 500, { error: error.message });
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Hub: http://${HOST}:${PORT}/`);
  console.log(`Data directory: ${DATA_DIR}`);
  console.log("Press Ctrl+C to stop.");
});
