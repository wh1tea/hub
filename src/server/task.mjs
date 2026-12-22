// Task API: one JSON document per list in data/task/*.json.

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
const isHttpUrl = (value) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

const safeLink = (value) => {
  const raw = text(value, 2000);
  return isHttpUrl(raw) ? raw : "";
};

function makeStep(input) {
  return {
    id: randomUUID(),
    step: text(input?.step, 120),
    decision: text(input?.decision, 800),
    note: text(input?.note, 800),
    link: safeLink(input?.link),
    finished: false,
  };
}

function normalizeSteps(source) {
  const ids = new Set();
  return source
    .filter((item) => typeof item?.step === "string" && item.step.trim())
    .map((item) => {
      let id = typeof item.id === "string" && item.id ? item.id : randomUUID();
      if (ids.has(id)) id = randomUUID();
      ids.add(id);
      return {
        id,
        step: text(item.step, 120),
        decision: text(item.decision, 800),
        note: text(item.note, 800),
        link: safeLink(item.link),
        finished: item.finished === true,
      };
    });
}

function normalizeList(id, input) {
  const listId = slugify(id || input?.id) || `list-${randomUUID().slice(0, 8)}`;
  return {
    id: listId,
    title: text(input?.title, 120) || listId,
    steps: normalizeSteps(input.steps),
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
    steps: list.steps,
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
      throw new Error(`cannot read data/task/${name}: ${error.message}`);
    }
    if (!parsed || !Array.isArray(parsed.steps)) {
      throw new Error(`cannot read data/task/${name}: missing steps array`);
    }
    const id = basename(name, ".json");
    lists.push({
      id,
      title: text(parsed.title, 120) || id,
      steps: normalizeSteps(parsed.steps),
    });
  }
  return lists;
}

const collection = (lists) => ({ version: VERSION, lists });

async function putList(request, response, dataDir, id) {
  const payload = await readBody(request);
  if (!payload || !Array.isArray(payload.steps)) {
    return sendJson(response, 400, { error: "steps must be an array" });
  }

  const list = normalizeList(id, payload);
  const lists = await serialize(async () => {
    await writeList(dataDir, list);
    return readLists(dataDir);
  });
  sendJson(response, 200, collection(lists));
}

async function addStep(request, response, dataDir, listId) {
  const payload = await readBody(request);
  const entry = makeStep(payload);
  if (!entry.step) {
    return sendJson(response, 400, { error: "step is required" });
  }

  const lists = await serialize(async () => {
    const current = await readLists(dataDir);
    const list = current.find((item) => item.id === listId);
    if (!list) throw fail(404, "list not found");
    list.steps.push(entry);
    await writeList(dataDir, list);
    return current;
  });
  sendJson(response, 201, collection(lists));
}

const STEP_FIELDS = { step: 120, decision: 800, note: 800 };

async function updateStep(request, response, dataDir, listId, stepId) {
  const payload = await readBody(request);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return sendJson(response, 400, { error: "invalid update" });
  }

  const updates = {};
  if (Object.hasOwn(payload, "finished")) {
    if (typeof payload.finished !== "boolean") {
      return sendJson(response, 400, { error: "finished must be a boolean" });
    }
    updates.finished = payload.finished;
  }
  if (Object.hasOwn(payload, "link")) {
    if (typeof payload.link !== "string") {
      return sendJson(response, 400, { error: "link must be a string" });
    }
    const link = text(payload.link, 2000);
    if (link && !isHttpUrl(link)) {
      return sendJson(response, 400, { error: "link must be an http(s) URL" });
    }
    updates.link = link;
  }
  for (const [field, limit] of Object.entries(STEP_FIELDS)) {
    if (!Object.hasOwn(payload, field)) continue;
    if (typeof payload[field] !== "string") {
      return sendJson(response, 400, { error: `${field} must be a string` });
    }
    updates[field] = text(payload[field], limit);
  }
  if (updates.step === "") {
    return sendJson(response, 400, { error: "step is required" });
  }
  if (!Object.keys(updates).length) {
    return sendJson(response, 400, { error: "no fields to update" });
  }

  const lists = await serialize(async () => {
    const current = await readLists(dataDir);
    const list = current.find((item) => item.id === listId);
    if (!list) throw fail(404, "list not found");
    if (!list.steps.some((item) => item.id === stepId)) {
      throw fail(404, "step not found");
    }
    list.steps = list.steps.map((item) =>
      item.id === stepId ? { ...item, ...updates } : item,
    );
    await writeList(dataDir, list);
    return current;
  });
  sendJson(response, 200, collection(lists));
}

export async function routeTask(request, response, pathname, method, ctx) {
  const rest = pathname.slice("/api/task".length) || "/";
  const dataDir = join(ctx.dataDir, "task");

  if (rest === "/lists") {
    if (method === "GET") {
      return sendJson(response, 200, collection(await readLists(dataDir)));
    }
    return sendJson(response, 405, { error: "method not allowed" });
  }

  let match = rest.match(/^\/lists\/([^/]+)\/steps\/([^/]+)$/);
  if (match) {
    if (method !== "PATCH")
      return sendJson(response, 405, { error: "method not allowed" });
    return updateStep(
      request,
      response,
      dataDir,
      decodePart(match[1]),
      decodePart(match[2]),
    );
  }

  match = rest.match(/^\/lists\/([^/]+)\/steps$/);
  if (match) {
    if (method !== "POST")
      return sendJson(response, 405, { error: "method not allowed" });
    return addStep(request, response, dataDir, decodePart(match[1]));
  }

  match = rest.match(/^\/lists\/([^/]+)$/);
  if (match) {
    if (method !== "PUT")
      return sendJson(response, 405, { error: "method not allowed" });
    return putList(request, response, dataDir, decodePart(match[1]));
  }

  return sendJson(response, 404, { error: "not found" });
}
