// Shared storage and mutation logic for multi-list APIs (task and vocabulary).

import {
  mkdir,
  readFile,
  readdir,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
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

export function createListStore({
  dataDir,
  itemKey,
  itemLabel,
  primaryField,
  flagKey,
  patchFields,
  version,
  makeItem,
  normalizeItems,
  extraPatch,
}) {
  const collection = (lists) => ({ version, lists });

  function normalizeList(id, input) {
    const listId = slugify(id || input?.id) || `list-${randomUUID().slice(0, 8)}`;
    return {
      id: listId,
      title: text(input?.title, 120) || listId,
      [itemKey]: normalizeItems(input[itemKey]),
    };
  }

  async function writeList(list) {
    await mkdir(dataDir, { recursive: true });
    const target = join(dataDir, `${list.id}.json`);
    const temp = `${target}.${randomUUID()}.tmp`;
    const doc = {
      version,
      id: list.id,
      title: list.title,
      [itemKey]: list[itemKey],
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
  async function readLists() {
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
        throw new Error(`cannot read ${dataDir}/${name}: ${error.message}`);
      }
      if (!parsed || !Array.isArray(parsed[itemKey])) {
        throw new Error(`cannot read ${dataDir}/${name}: missing ${itemKey} array`);
      }
      const id = basename(name, ".json");
      lists.push({
        id,
        title: text(parsed.title, 120) || id,
        [itemKey]: normalizeItems(parsed[itemKey]),
      });
    }
    return lists;
  }

  async function listLists(response) {
    sendJson(response, 200, collection(await readLists()));
  }

  /** Replace (or create) one list by id; other lists stay untouched. */
  async function putList(request, response, id) {
    const payload = await readBody(request);
    if (!payload || !Array.isArray(payload[itemKey])) {
      return sendJson(response, 400, { error: `${itemKey} must be an array` });
    }

    const list = normalizeList(id, payload);
    const lists = await serialize(async () => {
      await writeList(list);
      return readLists();
    });
    sendJson(response, 200, collection(lists));
  }

  async function addItem(request, response, listId) {
    const payload = await readBody(request);
    const entry = makeItem(payload);
    if (!entry[primaryField]) {
      return sendJson(response, 400, { error: `${itemLabel} is required` });
    }

    const lists = await serialize(async () => {
      const current = await readLists();
      const list = current.find((item) => item.id === listId);
      if (!list) throw fail(404, "list not found");
      list[itemKey].push(entry);
      await writeList(list);
      return current;
    });
    sendJson(response, 201, collection(lists));
  }

  async function updateItem(request, response, listId, itemId) {
    const payload = await readBody(request);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return sendJson(response, 400, { error: "invalid update" });
    }

    const updates = {};
    if (Object.hasOwn(payload, flagKey)) {
      if (typeof payload[flagKey] !== "boolean") {
        return sendJson(response, 400, { error: `${flagKey} must be a boolean` });
      }
      updates[flagKey] = payload[flagKey];
    }
    for (const [field, limit] of Object.entries(patchFields)) {
      if (!Object.hasOwn(payload, field)) continue;
      if (typeof payload[field] !== "string") {
        return sendJson(response, 400, { error: `${field} must be a string` });
      }
      updates[field] = text(payload[field], limit);
    }
    if (updates[primaryField] === "") {
      return sendJson(response, 400, { error: `${itemLabel} is required` });
    }
    if (extraPatch) {
      const extra = extraPatch(payload);
      if (extra.error) return sendJson(response, 400, { error: extra.error });
      Object.assign(updates, extra.updates);
    }
    if (!Object.keys(updates).length) {
      return sendJson(response, 400, { error: "no fields to update" });
    }

    const lists = await serialize(async () => {
      const current = await readLists();
      const list = current.find((item) => item.id === listId);
      if (!list) throw fail(404, "list not found");
      if (!list[itemKey].some((item) => item.id === itemId)) {
        throw fail(404, `${itemLabel} not found`);
      }
      list[itemKey] = list[itemKey].map((item) =>
        item.id === itemId ? { ...item, ...updates } : item,
      );
      await writeList(list);
      return current;
    });
    sendJson(response, 200, collection(lists));
  }

  return { listLists, putList, addItem, updateItem };
}
