// Task API: one JSON document per list in data/task/*.json.

import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { decodePart, sendJson, text } from "./http.mjs";
import { createListStore } from "./list-store.mjs";

const VERSION = 3;
// A link may point at the web (http/https) or at a local file (file://).
const isLinkUrl = (value) => {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "file:"
    );
  } catch {
    return false;
  }
};

const safeLink = (value) => {
  const raw = text(value, 2000);
  return isLinkUrl(raw) ? raw : "";
};

function normalizeStep(item, usedIds) {
  if (typeof item?.step !== "string" || !item.step.trim()) return null;
  let id = typeof item.id === "string" && item.id ? item.id : randomUUID();
  if (usedIds.has(id)) id = randomUUID();
  usedIds.add(id);
  return {
    id,
    step: text(item.step, 120),
    decision: text(item.decision, 800),
    note: text(item.note, 800),
    link: safeLink(item.link),
    task: text(item.task, 120),
    finished: item.finished === true,
  };
}

let store = null;
function getStore(ctx) {
  return (store ??= createListStore({
    dataDir: join(ctx.dataDir, "task"),
    itemKey: "steps",
    itemLabel: "step",
    primaryField: "step",
    flagKey: "finished",
    patchFields: { step: 120, decision: 800, note: 800 },
    version: VERSION,
    makeItem: (input) => normalizeStep({ ...input, id: randomUUID() }, new Set()),
    normalizeItems: (source) => {
      const usedIds = new Set();
      return source.map((item) => normalizeStep(item, usedIds)).filter(Boolean);
    },
    extraPatch: (payload) => {
      if (!Object.hasOwn(payload, "link")) return {};
      if (typeof payload.link !== "string") {
        return { error: "link must be a string" };
      }
      const link = text(payload.link, 2000);
      if (link && !isLinkUrl(link)) {
        return { error: "link must be an http(s) or file URL" };
      }
      return { updates: { link } };
    },
  }));
}

export async function routeTask(request, response, pathname, method, ctx) {
  const rest = pathname.slice("/api/task".length) || "/";
  const api = getStore(ctx);

  if (rest === "/lists") {
    if (method === "GET") return api.listLists(response);
    return sendJson(response, 405, { error: "method not allowed" });
  }

  let match = rest.match(/^\/lists\/([^/]+)\/steps\/([^/]+)$/);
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

  match = rest.match(/^\/lists\/([^/]+)\/steps$/);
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
