// Ideas API: one JSON document at data/ideas.json, seeded from seed/ideas.json.

import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fail, readBody, sendJson, serialize, text } from "./http.mjs";

const STATUSES = ["Backlog", "Todo", "Doing", "Waiting", "Review", "Done"];

// Accept both a bare array and our own { version, ideas } export.
function normalizeIdeas(input) {
  const source = Array.isArray(input) ? input : input?.ideas;
  if (!Array.isArray(source)) return [];

  const used = new Set();
  let next = 1;
  return source
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const raw = Number(item.id);
      let id = Number.isInteger(raw) && raw > 0 && !used.has(raw) ? raw : next;
      used.add(id);
      while (used.has(next)) next += 1;
      return {
        id,
        content: text(item.content, 500),
        tags: text(item.tags, 64),
        status: STATUSES.includes(item.status) ? item.status : "Backlog",
        notes: text(item.notes, 4000),
      };
    });
}

async function readDoc(dataFile, seedFile) {
  try {
    const parsed = JSON.parse(await readFile(dataFile, "utf8"));
    return { version: 2, ideas: normalizeIdeas(parsed) };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    // First run: adopt the committed seed so a fresh clone is not empty.
    try {
      const seed = JSON.parse(await readFile(seedFile, "utf8"));
      return { version: 2, ideas: normalizeIdeas(seed) };
    } catch (seedError) {
      if (seedError.code !== "ENOENT") throw seedError;
      return { version: 2, ideas: [] };
    }
  }
}

async function writeDoc(dataFile, next) {
  await mkdir(dirname(dataFile), { recursive: true });
  const temp = `${dataFile}.tmp`;
  await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  try {
    await rename(temp, dataFile);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
  return next;
}

const nextId = (ideas) =>
  ideas.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;

async function addIdea(request, response, dataFile, seedFile) {
  const payload = await readBody(request);
  const next = await serialize(async () => {
    const current = await readDoc(dataFile, seedFile);
    const ideas = [...current.ideas];
    const entry = {
      id: nextId(ideas),
      content: text(payload?.content, 500),
      tags: text(payload?.tags, 64),
      status: STATUSES.includes(payload?.status) ? payload.status : "Backlog",
      notes: text(payload?.notes, 4000),
    };
    const index = ideas.findIndex(
      (item) => String(item.id) === String(payload?.afterId),
    );
    ideas.splice(index < 0 ? ideas.length : index + 1, 0, entry);
    const updated = { version: 2, ideas };
    await writeDoc(dataFile, updated);
    return updated;
  });
  sendJson(response, 201, next);
}

async function replaceIdeas(request, response, dataFile, seedFile) {
  const payload = await readBody(request);
  const source = Array.isArray(payload) ? payload : payload?.ideas;
  if (!Array.isArray(source)) {
    return sendJson(response, 400, { error: "ideas must be an array" });
  }

  const next = await serialize(async () => {
    const updated = { version: 2, ideas: normalizeIdeas(source) };
    await writeDoc(dataFile, updated);
    return updated;
  });
  sendJson(response, 200, next);
}

async function patchIdea(request, response, dataFile, seedFile, id) {
  const payload = await readBody(request);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return sendJson(response, 400, { error: "invalid update" });
  }
  const limits = { content: 500, tags: 64, notes: 4000 };
  const patch = {};

  for (const field of [...Object.keys(limits), "status"]) {
    if (!(field in payload)) continue;
    if (field === "status") {
      if (!STATUSES.includes(payload.status)) {
        return sendJson(response, 400, { error: "invalid status" });
      }
      patch.status = payload.status;
    } else {
      if (typeof payload[field] !== "string") {
        return sendJson(response, 400, { error: `${field} must be a string` });
      }
      patch[field] = payload[field].slice(0, limits[field]);
    }
  }
  if (!Object.keys(patch).length) {
    return sendJson(response, 400, { error: "no fields to update" });
  }

  const next = await serialize(async () => {
    const current = await readDoc(dataFile, seedFile);
    if (!current.ideas.some((item) => String(item.id) === id)) {
      throw fail(404, "idea not found");
    }
    const updated = {
      version: 2,
      ideas: current.ideas.map((item) =>
        String(item.id) === id ? { ...item, ...patch } : item,
      ),
    };
    await writeDoc(dataFile, updated);
    return updated;
  });
  sendJson(response, 200, next);
}

async function deleteIdea(response, dataFile, seedFile, id) {
  const next = await serialize(async () => {
    const current = await readDoc(dataFile, seedFile);
    const ideas = current.ideas.filter((item) => String(item.id) !== id);
    if (ideas.length === current.ideas.length) {
      throw fail(404, "idea not found");
    }
    const updated = { version: 2, ideas };
    await writeDoc(dataFile, updated);
    return updated;
  });
  sendJson(response, 200, next);
}

export async function routeIdeas(request, response, pathname, method, ctx) {
  const rest = pathname.slice("/api/ideas".length) || "/";
  const dataFile = join(ctx.dataDir, "ideas.json");
  const seedFile = join(ctx.root, "seed", "ideas.json");

  if (rest === "/") {
    if (method === "GET") return sendJson(response, 200, await readDoc(dataFile, seedFile));
    if (method === "POST") return addIdea(request, response, dataFile, seedFile);
    if (method === "PUT") return replaceIdeas(request, response, dataFile, seedFile);
    return sendJson(response, 405, { error: "method not allowed" });
  }

  const match = rest.match(/^\/([^/]+)$/);
  if (match) {
    const id = decodeURIComponent(match[1]);
    if (method === "PATCH") return patchIdea(request, response, dataFile, seedFile, id);
    if (method === "DELETE") return deleteIdea(response, dataFile, seedFile, id);
    return sendJson(response, 405, { error: "method not allowed" });
  }

  return sendJson(response, 404, { error: "not found" });
}
