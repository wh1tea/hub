// Vocabulary API: one JSON document per list in data/vocab/*.json.

import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  decodePart,
  fail,
  readBody,
  sendJson,
  serialize,
  slugify,
  text,
} from "./http.mjs";

const VERSION = 3;

function makeWord(input) {
  return {
    id: randomUUID(),
    word: text(input?.word, 120),
    sentence: text(input?.sentence, 800),
    meaning: text(input?.meaning, 800),
    remembered: false,
  };
}

function normalizeWords(source) {
  const ids = new Set();
  return source
    .filter((item) => typeof item?.word === "string" && item.word.trim())
    .map((item) => {
      let id = typeof item.id === "string" && item.id ? item.id : randomUUID();
      if (ids.has(id)) id = randomUUID();
      ids.add(id);
      return {
        id,
        word: text(item.word, 120),
        sentence: text(item.sentence, 800),
        meaning: text(item.meaning, 800),
        remembered: item.remembered === true,
      };
    });
}

function normalizeList(id, input) {
  const listId = slugify(id || input?.id) || `list-${randomUUID().slice(0, 8)}`;
  return {
    id: listId,
    title: text(input?.title, 120) || listId,
    words: normalizeWords(input.words),
  };
}

async function writeList(dataDir, list) {
  await mkdir(dataDir, { recursive: true });
  const target = join(dataDir, `${list.id}.json`);
  const temp = `${target}.${randomUUID()}.tmp`;
  const doc = {
    version: VERSION,
    id: list.id,
    title: list.title,
    words: list.words,
  };
  await writeFile(temp, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  try {
    await rename(temp, target);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
  return list;
}

// Always read from disk: the JSON files may be edited by hand between requests.
async function readLists(dataDir) {
  let entries;
  try {
    entries = await readdir(dataDir, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const lists = [];
  for (const name of files) {
    let parsed;
    try {
      parsed = JSON.parse(await readFile(join(dataDir, name), "utf8"));
    } catch (error) {
      throw new Error(`cannot read data/vocab/${name}: ${error.message}`);
    }
    if (!parsed || !Array.isArray(parsed.words)) {
      throw new Error(`cannot read data/vocab/${name}: missing words array`);
    }
    const id = basename(name, ".json");
    lists.push({
      id,
      title: text(parsed.title, 120) || id,
      words: normalizeWords(parsed.words),
    });
  }
  return lists;
}

const collection = (lists) => ({ version: VERSION, lists });

async function putList(request, response, dataDir, id) {
  const payload = await readBody(request);
  if (!payload || !Array.isArray(payload.words)) {
    return sendJson(response, 400, { error: "words must be an array" });
  }

  const list = normalizeList(id, payload);
  const lists = await serialize(async () => {
    await writeList(dataDir, list);
    return readLists(dataDir);
  });
  sendJson(response, 200, collection(lists));
}

async function addWord(request, response, dataDir, listId) {
  const payload = await readBody(request);
  const entry = makeWord(payload);
  if (!entry.word) {
    return sendJson(response, 400, { error: "word is required" });
  }

  const lists = await serialize(async () => {
    const current = await readLists(dataDir);
    const list = current.find((item) => item.id === listId);
    if (!list) throw fail(404, "list not found");
    list.words.push(entry);
    await writeList(dataDir, list);
    return current;
  });
  sendJson(response, 201, collection(lists));
}

const WORD_FIELDS = { word: 120, sentence: 800, meaning: 800 };

async function updateWord(request, response, dataDir, listId, wordId) {
  const payload = await readBody(request);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return sendJson(response, 400, { error: "invalid update" });
  }

  const updates = {};
  if (Object.hasOwn(payload, "remembered")) {
    if (typeof payload.remembered !== "boolean") {
      return sendJson(response, 400, { error: "remembered must be a boolean" });
    }
    updates.remembered = payload.remembered;
  }
  for (const [field, limit] of Object.entries(WORD_FIELDS)) {
    if (!Object.hasOwn(payload, field)) continue;
    if (typeof payload[field] !== "string") {
      return sendJson(response, 400, { error: `${field} must be a string` });
    }
    updates[field] = text(payload[field], limit);
  }
  if (updates.word === "") {
    return sendJson(response, 400, { error: "word is required" });
  }
  if (!Object.keys(updates).length) {
    return sendJson(response, 400, { error: "no fields to update" });
  }

  const lists = await serialize(async () => {
    const current = await readLists(dataDir);
    const list = current.find((item) => item.id === listId);
    if (!list) throw fail(404, "list not found");
    if (!list.words.some((item) => item.id === wordId)) {
      throw fail(404, "word not found");
    }
    list.words = list.words.map((item) =>
      item.id === wordId ? { ...item, ...updates } : item,
    );
    await writeList(dataDir, list);
    return current;
  });
  sendJson(response, 200, collection(lists));
}

export async function routeVocab(request, response, pathname, method, ctx) {
  const rest = pathname.slice("/api/vocab".length) || "/";
  const dataDir = join(ctx.dataDir, "vocab");

  if (rest === "/lists") {
    if (method === "GET") {
      return sendJson(response, 200, collection(await readLists(dataDir)));
    }
    return sendJson(response, 405, { error: "method not allowed" });
  }

  let match = rest.match(/^\/lists\/([^/]+)\/words\/([^/]+)$/);
  if (match) {
    if (method !== "PATCH")
      return sendJson(response, 405, { error: "method not allowed" });
    return updateWord(
      request,
      response,
      dataDir,
      decodePart(match[1]),
      decodePart(match[2]),
    );
  }

  match = rest.match(/^\/lists\/([^/]+)\/words$/);
  if (match) {
    if (method !== "POST")
      return sendJson(response, 405, { error: "method not allowed" });
    return addWord(request, response, dataDir, decodePart(match[1]));
  }

  match = rest.match(/^\/lists\/([^/]+)$/);
  if (match) {
    if (method !== "PUT")
      return sendJson(response, 405, { error: "method not allowed" });
    return putList(request, response, dataDir, decodePart(match[1]));
  }

  return sendJson(response, 404, { error: "not found" });
}
