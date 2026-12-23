// Log API: one JSON document per list in data/log/*.json.
// Every added entry is stamped with the current local time by the server.

import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { decodePart, sendJson, text } from "./http.mjs";
import { createListStore } from "./list-store.mjs";

const VERSION = 3;

const formatTimestamp = (date = new Date()) => {
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())} ${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
};

function normalizeEntry(item, usedIds) {
  if (typeof item?.content !== "string" || !item.content.trim()) return null;
  let id = typeof item.id === "string" && item.id ? item.id : randomUUID();
  if (usedIds.has(id)) id = randomUUID();
  usedIds.add(id);
  return {
    id,
    time: text(item.time, 40),
    content: text(item.content, 4000),
    archived: item.archived === true,
  };
}

let store = null;
function getStore(ctx) {
  return (store ??= createListStore({
    dataDir: join(ctx.dataDir, "log"),
    itemKey: "entries",
    itemLabel: "entry",
    primaryField: "content",
    flagKey: "archived",
    patchFields: { time: 40, content: 4000 },
    version: VERSION,
    // Client-provided time is ignored: adding an entry always stamps "now".
    makeItem: (input) =>
      normalizeEntry(
        { ...input, id: randomUUID(), time: formatTimestamp() },
        new Set(),
      ),
    normalizeItems: (source) => {
      const usedIds = new Set();
      return source
        .map((item) => normalizeEntry(item, usedIds))
        .filter(Boolean);
    },
  }));
}

export async function routeLog(request, response, pathname, method, ctx) {
  const rest = pathname.slice("/api/log".length) || "/";
  const api = getStore(ctx);

  if (rest === "/lists") {
    if (method === "GET") return api.listLists(response);
    return sendJson(response, 405, { error: "method not allowed" });
  }

  let match = rest.match(/^\/lists\/([^/]+)\/entries\/([^/]+)$/);
  if (match) {
    if (method !== "PATCH")
      return sendJson(response, 405, { error: "method not allowed" });
    return api.updateItem(
      request,
      response,
      decodePart(match[1]),
      decodePart(match[2]),
    );
  }

  match = rest.match(/^\/lists\/([^/]+)\/entries$/);
  if (match) {
    if (method !== "POST")
      return sendJson(response, 405, { error: "method not allowed" });
    return api.addItem(request, response, decodePart(match[1]));
  }

  match = rest.match(/^\/lists\/([^/]+)$/);
  if (match) {
    if (method !== "PUT")
      return sendJson(response, 405, { error: "method not allowed" });
    return api.putList(request, response, decodePart(match[1]));
  }

  return sendJson(response, 404, { error: "not found" });
}
