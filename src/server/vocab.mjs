// Vocabulary API: one JSON document per list in data/vocab/*.json.

import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { decodePart, sendJson, text } from "./http.mjs";
import { createListStore } from "./list-store.mjs";

const VERSION = 3;

function normalizeWord(item, usedIds) {
  if (typeof item?.word !== "string" || !item.word.trim()) return null;
  let id = typeof item.id === "string" && item.id ? item.id : randomUUID();
  if (usedIds.has(id)) id = randomUUID();
  usedIds.add(id);
  return {
    id,
    word: text(item.word, 120),
    sentence: text(item.sentence, 800),
    meaning: text(item.meaning, 800),
    remembered: item.remembered === true,
  };
}

let store = null;
function getStore(ctx) {
  return (store ??= createListStore({
    dataDir: join(ctx.dataDir, "vocab"),
    itemKey: "words",
    itemLabel: "word",
    primaryField: "word",
    flagKey: "remembered",
    patchFields: { word: 120, sentence: 800, meaning: 800 },
    version: VERSION,
    makeItem: (input) => normalizeWord({ ...input, id: randomUUID() }, new Set()),
    normalizeItems: (source) => {
      const usedIds = new Set();
      return source.map((item) => normalizeWord(item, usedIds)).filter(Boolean);
    },
  }));
}

export async function routeVocab(request, response, pathname, method, ctx) {
  const rest = pathname.slice("/api/vocab".length) || "/";
  const api = getStore(ctx);

  if (rest === "/lists") {
    if (method === "GET") return api.listLists(response);
    return sendJson(response, 405, { error: "method not allowed" });
  }

  let match = rest.match(/^\/lists\/([^/]+)\/words\/([^/]+)$/);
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

  match = rest.match(/^\/lists\/([^/]+)\/words$/);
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
