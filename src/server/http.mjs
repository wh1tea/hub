// Shared HTTP and storage helpers for the three API modules.

import { readFile } from "node:fs/promises";
import { extname, join, sep } from "node:path";

const MAX_BODY = 8 * 1024 * 1024;

export const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

let chain = Promise.resolve();

/** Run mutations one at a time so two writes never race on the same file. */
export function serialize(task) {
  const started = chain.then(task, task);
  chain = started.then(
    () => {},
    () => {},
  );
  return started;
}

export const text = (value, limit = 500) =>
  typeof value === "string" ? value.trim().slice(0, limit) : "";

export const fail = (status, message) =>
  Object.assign(new Error(message), { status });

/** List ids double as file names, so keep them to a safe ASCII shape. */
export const slugify = (value) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/, "");

export function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  response.end(body);
}

export function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (tooLarge) return reject(fail(413, "body too large"));
      if (!size) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(fail(400, "invalid JSON"));
      }
    });
    request.on("error", reject);
  });
}

export function decodePart(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw fail(400, "invalid URL encoding");
  }
}

export async function serveStatic(publicDir, response, pathname) {
  const relative = pathname === "/" ? "index.html" : pathname.slice(1);
  const target = join(publicDir, relative);
  if (target !== publicDir && !target.startsWith(publicDir + sep)) {
    return sendJson(response, 403, { error: "forbidden" });
  }

  try {
    const body = await readFile(target);
    response.writeHead(200, {
      "Content-Type":
        CONTENT_TYPES[extname(target)] ?? "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": "no-store",
    });
    response.end(body);
  } catch {
    sendJson(response, 404, { error: "not found" });
  }
}
