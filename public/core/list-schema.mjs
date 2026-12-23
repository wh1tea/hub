// Pure normalization and import parsing for multi-list pages (Task, Vocabulary).

import { newId, slugify, isLinkUrl } from "./text.mjs";

export function createListSchema(config) {
  const {
    version,
    kindLabel,
    itemKey,
    flagKey,
    fields,
    preserveFields = [],
    parseError,
    parseEmpty,
  } = config;
  const primary = fields.find((field) => field.required);

  function normalizeItem(input, usedIds) {
    if (!input || typeof input !== "object") return null;
    const values = {
      id: typeof input.id === "string" && input.id ? input.id : newId(),
      [flagKey]: input[flagKey] === true,
    };
    for (const field of fields) {
      const raw = typeof input[field.name] === "string" ? input[field.name] : "";
      let value = raw.trim().slice(0, field.limit);
      if (field.url && value && !isLinkUrl(value)) value = "";
      values[field.name] = value;
    }
    // Data-only fields: kept in the payload, never rendered as a column.
    for (const field of preserveFields) {
      const raw = typeof input[field.name] === "string" ? input[field.name] : "";
      values[field.name] = raw.trim().slice(0, field.limit);
    }
    if (!values[primary.name]) return null;
    if (usedIds.has(values.id)) values.id = newId();
    usedIds.add(values.id);
    return values;
  }

  function normalizeItems(source) {
    if (!Array.isArray(source)) throw new Error(parseError);
    const usedIds = new Set();
    return source.map((item) => normalizeItem(item, usedIds)).filter(Boolean);
  }

  function normalizeList(input, fallback = {}) {
    const rawTitle = typeof input?.title === "string" ? input.title.trim() : "";
    const title = (rawTitle || fallback.title || kindLabel).slice(0, 120);
    const rawId =
      typeof input?.id === "string" && input.id.trim()
        ? input.id
        : rawTitle || fallback.id || fallback.title || title;
    const id = slugify(rawId) || `list-${newId()}`;
    return {
      id,
      title,
      [itemKey]: normalizeItems(input?.[itemKey]),
    };
  }

  function normalizeLists(data) {
    if (!data || !Array.isArray(data.lists)) throw new Error(parseError);
    return data.lists.map((item) => {
      if (!item || !Array.isArray(item[itemKey])) {
        throw new Error(`every list needs a ${itemKey} array`);
      }
      return normalizeList(item);
    });
  }

  /** One file may hold a bundle, one list, a legacy document, or a bare array. */
  function parseFile(input, fileName) {
    const stem = fileName.replace(/\.json$/i, "") || kindLabel;
    if (!input || typeof input !== "object") throw new Error(parseError);

    if (Array.isArray(input.lists)) {
      if (!input.lists.length) throw new Error(parseEmpty);
      return input.lists.map((item, index) => {
        if (!item || !Array.isArray(item[itemKey])) {
          throw new Error(`list ${index + 1} needs a ${itemKey} array`);
        }
        const hasName = Boolean(item.title || item.id);
        const fallback =
          input.lists.length > 1 && !hasName
            ? { title: `${stem} ${index + 1}`, id: `${stem}-${index + 1}` }
            : { title: stem, id: stem };
        return normalizeList(item, fallback);
      });
    }

    if (Array.isArray(input) || Array.isArray(input[itemKey])) {
      return [normalizeList(input, { title: stem, id: stem })];
    }
    throw new Error(parseError);
  }

  return {
    primary,
    normalizeItem,
    normalizeItems,
    normalizeList,
    normalizeLists,
    parseFile,
  };
}
