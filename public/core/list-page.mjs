// Generic controller for multi-list pages (Task and Vocabulary).
// All domain differences are supplied through a configuration object.

import { request, downloadJson } from "./http.mjs";
import { createStatus } from "./status.mjs";
import {
  plain,
  newId,
  slugify,
  normalizeFieldText,
  isHttpUrl,
} from "./text.mjs";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function createListPage(config) {
  const {
    pageSelector,
    prefix,
    hashPage,
    api,
    version,
    kindLabel,
    filterKey,
    listsKey,
    legacyKey,
    itemKey,
    itemLabel,
    itemPlural,
    flagKey,
    flagOff,
    flagOn,
    flagWord,
    pendingVerb,
    fields,
    addFields,
    downloadName,
    parseError,
    parseEmpty,
    lockTitles,
    numberColumn = false,
    highlightCurrent = false,
    prefixFlag = false,
  } = config;

  const primary = fields.find((field) => field.required);
  const page = document.querySelector(pageSelector);
  const q = (selector) => page.querySelector(selector);
  const setStatus = createStatus(q(`#${prefix}-status`));
  const listsRoot = q(`#${prefix}-lists`);
  const form = q(`#${prefix}-add`);
  const listSelect = q(`#${prefix}-list-select`);
  const addButton = form.querySelector("button[type=submit]");
  const toggle = q(`#${prefix}-show-${flagWord}`);
  const toggleCount = q(`#${prefix}-${flagWord}-count`);
  const lockButton = q(`#${prefix}-lock-toggle`);
  const exportButton = q(`#${prefix}-export`);
  const importButton = q(`#${prefix}-import`);
  const fileInput = q(`#${prefix}-file`);

  let sidebar = null;
  let lists = [];
  let mode = "api";
  let locked = true;
  let activeListId = null;
  let activeTick = false;
  let navPending = false;
  let fieldSaveQueue = Promise.resolve();

  // -------------------------------------------------------------------------
  // Normalization
  // -------------------------------------------------------------------------

  function normalizeItem(input, usedIds) {
    if (!input || typeof input !== "object") return null;
    const values = {
      id: typeof input.id === "string" && input.id ? input.id : newId(),
      [flagKey]: input[flagKey] === true,
    };
    for (const field of fields) {
      const raw = typeof input[field.name] === "string" ? input[field.name] : "";
      let value = raw.trim().slice(0, field.limit);
      if (field.url && value && !isHttpUrl(value)) value = "";
      values[field.name] = value;
    }
    if (!values[primary.name]) return null;
    if (usedIds.has(values.id)) values.id = newId();
    usedIds.add(values.id);
    return values;
  }

  function normalizeItems(source) {
    if (!Array.isArray(source)) throw new Error(parseError);
    const usedIds = new Set();
    return source
      .map((item) => normalizeItem(item, usedIds))
      .filter(Boolean);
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

  /** One file may hold one list, a legacy single-list document, or a bundle. */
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

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------

  function saveLocal() {
    localStorage.setItem(listsKey, JSON.stringify({ version, lists }));
  }

  function itemCell(listId, entry, field) {
    const node = document.createElement("td");
    node.textContent = locked ? plain(entry[field.name]) : entry[field.name];
    if (locked) return node;
    node.contentEditable = "plaintext-only";
    node.spellcheck = false;
    node.dataset.list = listId;
    node.dataset.id = entry.id;
    node.dataset.field = field.name;
    node.setAttribute("aria-label", `Edit ${field.name}`);
    return node;
  }

  /** With prefixFlag, all entries before the current position are flagged. */
  function currentIndex(list) {
    const entries = list[itemKey];
    const index = entries.findIndex((entry) => !entry[flagKey]);
    return index === -1 ? entries.length : index;
  }

  function stepNav(list) {
    const entries = list[itemKey];
    const index = currentIndex(list);

    const prev = Object.assign(document.createElement("button"), {
      type: "button",
      textContent: "<",
      title: "Back to previous step",
      disabled: index === 0,
    });
    prev.dataset.nav = "prev";
    prev.dataset.list = list.id;
    prev.setAttribute("aria-label", "Previous step");

    const position = document.createElement("span");
    position.className = "step-position";
    position.textContent =
      index < entries.length
        ? `Step ${index + 1} / ${entries.length}`
        : `Done · ${entries.length} / ${entries.length}`;

    const next = Object.assign(document.createElement("button"), {
      type: "button",
      textContent: ">",
      title: "Go to next step",
      disabled: index === entries.length,
    });
    next.dataset.nav = "next";
    next.dataset.list = list.id;
    next.setAttribute("aria-label", "Next step");

    const nav = document.createElement("div");
    nav.className = "step-nav";
    nav.append(prev, position, next);
    return nav;
  }

  function renderList(list) {
    const entries = list[itemKey];
    const flagged = entries.filter((entry) => entry[flagKey]);
    const numbered = entries.map((entry, index) => ({
      entry,
      number: index + 1,
    }));
    const visible = toggle.checked
      ? numbered
      : numbered.filter(({ entry }) => !entry[flagKey]);
    // The current entry is the first unfinished one, i.e. the top row shown
    // when the finished entries are hidden. It stays marked even when shown.
    const currentId = highlightCurrent
      ? (entries[currentIndex(list)]?.id ?? null)
      : null;

    const section = document.createElement("section");
    section.className = "list";
    section.id = `${prefix}-list-${list.id}`;
    section.dataset.id = list.id;

    const heading = document.createElement("h2");
    heading.append(
      document.createTextNode(plain(list.title)),
      Object.assign(document.createElement("span"), {
        className: "count",
        textContent: `${entries.length} ${itemPlural} · ${flagged.length} ${flagWord}`,
      }),
    );
    const header = document.createElement("div");
    header.className = "list-header";
    header.append(heading);
    if (prefixFlag) header.append(stepNav(list));

    const table = document.createElement("table");
    const headRow = document.createElement("tr");
    if (numberColumn) {
      const th = document.createElement("th");
      th.textContent = "#";
      th.className = "row-number";
      headRow.append(th);
    }
    const visibleFields = fields.filter((field) => !locked || !field.unlockedOnly);
    for (const field of visibleFields) {
      const th = document.createElement("th");
      th.textContent = field.label;
      headRow.append(th);
    }
    if (!prefixFlag) headRow.append(document.createElement("th"));
    const head = document.createElement("thead");
    head.append(headRow);

    const body = document.createElement("tbody");
    body.append(
      ...visible.map(({ entry, number }) => {
        const row = document.createElement("tr");
        row.dataset[flagKey] = entry[flagKey] ? "true" : "false";
        if (entry.id === currentId) {
          row.dataset.current = "true";
          row.setAttribute("aria-current", "step");
        }

        let actionCell = null;
        if (!prefixFlag) {
          const action = document.createElement("button");
          action.type = "button";
          action.dataset.id = entry.id;
          action.dataset.list = list.id;
          action.dataset[flagKey] = String(entry[flagKey]);
          action.textContent = entry[flagKey] ? flagOn : flagOff;

          actionCell = document.createElement("td");
          actionCell.append(action);
        }

        const numberCell = numberColumn
          ? Object.assign(document.createElement("td"), {
              className: "row-number",
              textContent: String(number),
            })
          : null;

        row.append(
          ...(numberCell ? [numberCell] : []),
          ...visibleFields.map((field) => itemCell(list.id, entry, field)),
          ...(actionCell ? [actionCell] : []),
        );
        return row;
      }),
    );

    table.append(head, body);
    section.append(header, table);
    return section;
  }

  function renderListOptions() {
    const previous = listSelect.value;
    listSelect.replaceChildren(
      ...lists.map((list) => {
        const option = document.createElement("option");
        option.value = list.id;
        option.textContent = plain(list.title);
        return option;
      }),
    );
    const stillExists = lists.some((list) => list.id === previous);
    if (stillExists) listSelect.value = previous;
    else if (lists.length) listSelect.value = lists[0].id;
    listSelect.disabled = !lists.length;
    addButton.disabled = !lists.length;
  }

  function updateSummary() {
    const flagged = lists.reduce(
      (total, list) =>
        total + list[itemKey].filter((entry) => entry[flagKey]).length,
      0,
    );
    const total = lists.reduce((sum, list) => sum + list[itemKey].length, 0);
    toggleCount.textContent = String(flagged);

    if (!lists.length) {
      setStatus(`No lists yet. Import one or more ${kindLabel} JSON files to start.`);
    } else {
      setStatus(
        `${total - flagged} ${pendingVerb}, ${flagged} ${flagWord} · ${plural(lists.length, "list")}`,
      );
    }
  }

  function renderSidebar() {
    const entries = lists.map((list) => ({
      id: list.id,
      title: plain(list.title),
      count: list[itemKey].length,
      href: `#${hashPage}/${encodeURIComponent(list.id)}`,
    }));
    sidebar?.render(entries, "Lists");
    if (!entries.length) activeListId = null;
  }

  function setActiveLink(listId) {
    if (listId === activeListId) return;
    activeListId = listId;
    sidebar?.setActive(listId);
  }

  function syncActiveLink() {
    const sections = [...listsRoot.querySelectorAll("section.list")];
    if (!sections.length) {
      setActiveLink(null);
      return;
    }
    const scrollable =
      document.documentElement.scrollHeight > window.innerHeight + 2;
    if (
      scrollable &&
      window.scrollY + window.innerHeight >=
        document.documentElement.scrollHeight - 2
    ) {
      setActiveLink(sections[sections.length - 1].dataset.id);
      return;
    }
    let current = sections[0].dataset.id;
    for (const section of sections) {
      if (section.getBoundingClientRect().top > 120) break;
      current = section.dataset.id;
    }
    setActiveLink(current);
  }

  function scheduleActiveSync() {
    if (activeTick) return;
    activeTick = true;
    requestAnimationFrame(() => {
      activeTick = false;
      syncActiveLink();
    });
  }

  function render() {
    listsRoot.replaceChildren(...lists.map(renderList));
    renderListOptions();
    renderSidebar();
    updateSummary();
    syncActiveLink();
  }

  // -------------------------------------------------------------------------
  // Loading
  // -------------------------------------------------------------------------

  function loadLocal() {
    try {
      const saved = JSON.parse(localStorage.getItem(listsKey) ?? "null");
      if (saved) {
        lists = normalizeLists(saved);
        render();
        return;
      }
    } catch {
      // Fall through to the previous single-list format, then an empty page.
    }

    try {
      const legacy = JSON.parse(localStorage.getItem(legacyKey) ?? "null");
      if (legacy && Array.isArray(legacy[itemKey])) {
        lists = [normalizeList(legacy, { title: kindLabel, id: kindLabel })];
        render();
        return;
      }
    } catch {
      // Ignore unreadable legacy data and start empty.
    }

    lists = [];
    render();
  }

  async function load() {
    let response = null;
    try {
      response = await fetch(api);
    } catch {
      // No server (e.g. opened from GitHub Pages or a file path): use local data.
    }

    if (response?.ok) {
      try {
        mode = "api";
        lists = normalizeLists(await response.json());
        render();
      } catch (error) {
        setStatus(`Could not load lists: ${error.message}`, true);
      }
      return;
    }

    if (response && response.status !== 404) {
      setStatus(`Could not load lists: HTTP ${response.status}`, true);
      return;
    }

    mode = "local";
    loadLocal();
  }

  // -------------------------------------------------------------------------
  // Mutations
  // -------------------------------------------------------------------------

  function mapList(listsSnapshot, listId, update) {
    return listsSnapshot.map((list) =>
      list.id === listId ? { ...list, ...update(list) } : list,
    );
  }

  function mapItem(listsSnapshot, listId, entryId, update) {
    return mapList(listsSnapshot, listId, (list) => ({
      [itemKey]: list[itemKey].map((entry) =>
        entry.id === entryId ? { ...entry, ...update } : entry,
      ),
    }));
  }

  async function updateFlag(listId, entryId, flagged) {
    if (mode === "local") {
      const previous = lists;
      lists = mapItem(lists, listId, entryId, { [flagKey]: flagged });
      try {
        saveLocal();
      } catch (error) {
        lists = previous;
        setStatus(`Could not save in this browser: ${error.message}`, true);
        return;
      }
      render();
      return;
    }

    try {
      const data = await request(
        `${api}/${encodeURIComponent(listId)}/${itemKey}/${encodeURIComponent(entryId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [flagKey]: flagged }),
        },
      );
      lists = normalizeLists(data);
      render();
    } catch (error) {
      setStatus(`Could not save: ${error.message}`, true);
      // The server is the source of truth; reload instead of showing stale rows.
      try {
        lists = normalizeLists(await request(api));
        render();
      } catch {
        // Keep the original error visible if reloading also fails.
      }
      setStatus(`Could not save: ${error.message}`, true);
    }
  }

  /** Shift the current position, flagging every entry before it as done. */
  async function moveCurrent(listId, delta) {
    if (navPending) return;
    const index = lists.findIndex((list) => list.id === listId);
    if (index === -1) return;
    const list = lists[index];
    const entries = list[itemKey];
    const from = currentIndex(list);
    const to = Math.max(0, Math.min(entries.length, from + delta));
    if (to === from) return;

    const nextList = {
      ...list,
      [itemKey]: entries.map((entry, i) => ({
        ...entry,
        [flagKey]: i < to,
      })),
    };
    const nextLists = lists.map((item, i) => (i === index ? nextList : item));

    if (mode === "local") {
      const previous = lists;
      lists = nextLists;
      try {
        saveLocal();
      } catch (error) {
        lists = previous;
        setStatus(`Could not save in this browser: ${error.message}`, true);
        return;
      }
      render();
      return;
    }

    navPending = true;
    try {
      const data = await request(`${api}/${encodeURIComponent(listId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version,
          id: nextList.id,
          title: nextList.title,
          [itemKey]: nextList[itemKey],
        }),
      });
      lists = normalizeLists(data);
      render();
    } catch (error) {
      setStatus(`Could not save: ${error.message}`, true);
      // The server is the source of truth; reload instead of showing stale rows.
      try {
        lists = normalizeLists(await request(api));
        render();
      } catch {
        // Keep the original error visible if reloading also fails.
      }
      setStatus(`Could not save: ${error.message}`, true);
    } finally {
      navPending = false;
    }
  }

  function findItem(listId, entryId) {
    return lists
      .find((list) => list.id === listId)
      ?.[itemKey].find((entry) => entry.id === entryId);
  }

  function syncFieldCells(snapshot, previousValue, savedValue) {
    for (const cell of listsRoot.querySelectorAll("td[contenteditable]")) {
      if (
        cell.dataset.list !== snapshot.listId ||
        cell.dataset.id !== snapshot.entryId ||
        cell.dataset.field !== snapshot.field
      ) {
        continue;
      }
      if (cell === snapshot.cell) {
        if (normalizeFieldText(cell.textContent) === snapshot.value) {
          cell.textContent = savedValue;
        }
      } else if (cell.textContent === previousValue) {
        cell.textContent = savedValue;
      }
    }
  }

  function revertFieldCell(snapshot, previousValue) {
    if (
      snapshot.cell.isConnected &&
      normalizeFieldText(snapshot.cell.textContent) === snapshot.value
    ) {
      snapshot.cell.textContent = previousValue;
    }
  }

  async function saveField(snapshot) {
    const { listId, entryId, field, value } = snapshot;
    const entry = findItem(listId, entryId);
    if (!entry) return;
    const previousValue = entry[field];

    if (field === primary.name && !value) {
      revertFieldCell(snapshot, previousValue);
      setStatus(`${primary.label} cannot be empty.`, true);
      return;
    }
    if (value === previousValue) {
      if (normalizeFieldText(snapshot.cell.textContent) === snapshot.value) {
        snapshot.cell.textContent = previousValue;
      }
      return;
    }

    if (mode === "local") {
      const previousLists = lists;
      lists = mapItem(lists, listId, entryId, { [field]: value });
      try {
        saveLocal();
      } catch (error) {
        lists = previousLists;
        revertFieldCell(snapshot, previousValue);
        setStatus(`Could not save in this browser: ${error.message}`, true);
        return;
      }
      updateSummary();
      if (locked) render();
      else syncFieldCells(snapshot, previousValue, value);
      return;
    }

    try {
      const data = await request(
        `${api}/${encodeURIComponent(listId)}/${itemKey}/${encodeURIComponent(entryId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [field]: value }),
        },
      );
      const savedEntry = data.lists
        ?.find((list) => list.id === listId)
        ?.[itemKey].find((item) => item.id === entryId);
      const savedValue =
        typeof savedEntry?.[field] === "string" ? savedEntry[field] : value;
      lists = mapItem(lists, listId, entryId, { [field]: savedValue });
      updateSummary();
      if (locked) render();
      else syncFieldCells(snapshot, previousValue, savedValue);
    } catch (error) {
      revertFieldCell(snapshot, previousValue);
      setStatus(`Could not save: ${error.message}`, true);
    }
  }

  function enqueueFieldSave(cell) {
    if (locked) return;
    const snapshot = {
      cell,
      listId: cell.dataset.list,
      entryId: cell.dataset.id,
      field: cell.dataset.field,
      value: normalizeFieldText(cell.textContent),
    };
    fieldSaveQueue = fieldSaveQueue
      .then(() => saveField(snapshot))
      .catch((error) => setStatus(`Could not save: ${error.message}`, true));
  }

  function exportLists() {
    downloadJson(downloadName, { version, lists });
    const total = lists.reduce((sum, list) => sum + list[itemKey].length, 0);
    setStatus(
      `Exported ${plural(lists.length, "list")} (${total} ${itemPlural}).`,
    );
  }

  async function importFiles(fileList) {
    const files = [...fileList];
    if (!files.length) return;
    let changed = false;

    try {
      const incoming = [];
      for (const file of files) {
        let parsed;
        try {
          parsed = JSON.parse(await file.text());
        } catch {
          throw new Error(`${file.name}: invalid JSON`);
        }
        let found;
        try {
          found = parseFile(parsed, file.name);
        } catch (error) {
          throw new Error(`${file.name}: ${error.message}`);
        }
        for (const list of found) {
          if (incoming.some((item) => item.id === list.id)) {
            throw new Error(
              `More than one imported list uses the id "${list.id}". Rename one id or import the files separately.`,
            );
          }
          incoming.push(list);
        }
      }

      const replacing = incoming.filter((item) =>
        lists.some((list) => list.id === item.id),
      );
      const itemCount = incoming.reduce(
        (sum, list) => sum + list[itemKey].length,
        0,
      );
      const summary = `${plural(incoming.length, "list")} (${plural(itemCount, itemLabel)})`;
      const message = replacing.length
        ? `Import ${summary}? This replaces the existing ${replacing.map((list) => `"${plain(lists.find((item) => item.id === list.id).title)}"`).join(", ")}. Other lists are kept.`
        : `Import ${summary}? Existing lists are kept.`;
      if (!window.confirm(message)) return;

      if (mode === "api") {
        for (const list of incoming) {
          const data = await request(`${api}/${encodeURIComponent(list.id)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ version, ...list }),
          });
          lists = normalizeLists(data);
          changed = true;
        }
        render();
      } else {
        const previous = lists;
        const next = [...lists];
        for (const list of incoming) {
          const index = next.findIndex((item) => item.id === list.id);
          if (index === -1) next.push(list);
          else next[index] = list;
        }
        lists = next;
        try {
          saveLocal();
        } catch (error) {
          lists = previous;
          throw new Error(`could not save in this browser: ${error.message}`);
        }
        render();
        changed = true;
      }
      setStatus(`Imported ${summary}.`);
    } catch (error) {
      if (changed) render();
      setStatus(`Could not import: ${error.message}`, true);
    } finally {
      fileInput.value = "";
    }
  }

  // -------------------------------------------------------------------------
  // Events and public API
  // -------------------------------------------------------------------------

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const listId = String(values.list ?? "");
    if (!lists.some((list) => list.id === listId)) {
      setStatus(`Choose a ${kindLabel} list first.`, true);
      return;
    }

    const entry = Object.fromEntries(
      addFields.map((name) => [name, String(values[name] ?? "").trim()]),
    );
    if (!entry[primary.name]) return;

    if (mode === "local") {
      const previous = lists;
      lists = mapList(lists, listId, (list) => ({
        [itemKey]: [
          ...list[itemKey],
          { id: newId(), ...entry, [flagKey]: false },
        ],
      }));
      try {
        saveLocal();
      } catch (error) {
        lists = previous;
        setStatus(`Could not save in this browser: ${error.message}`, true);
        return;
      }
      render();
    } else {
      try {
        const data = await request(
          `${api}/${encodeURIComponent(listId)}/${itemKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(entry),
          },
        );
        lists = normalizeLists(data);
        render();
      } catch (error) {
        setStatus(`Could not add ${itemLabel}: ${error.message}`, true);
        return;
      }
    }

    form.reset();
    listSelect.value = listId;
    form.elements[primary.name].focus();
  });

  listsRoot.addEventListener("click", (event) => {
    const nav = event.target.closest("button[data-nav]");
    if (nav) {
      moveCurrent(nav.dataset.list, nav.dataset.nav === "prev" ? -1 : 1);
      return;
    }
    const button = event.target.closest("button[data-id]");
    if (!button) return;
    updateFlag(
      button.dataset.list,
      button.dataset.id,
      button.dataset[flagKey] !== "true",
    );
  });

  listsRoot.addEventListener("focusout", (event) => {
    const cell = event.target.closest?.("td[contenteditable]");
    if (cell) enqueueFieldSave(cell);
  });

  listsRoot.addEventListener("keydown", (event) => {
    const cell = event.target.closest?.("td[contenteditable]");
    if (!cell) return;
    if (event.key === "Enter") {
      event.preventDefault();
      cell.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      const entry = findItem(cell.dataset.list, cell.dataset.id);
      if (entry) cell.textContent = entry[cell.dataset.field];
      cell.blur();
    }
  });

  window.addEventListener("scroll", scheduleActiveSync, { passive: true });
  window.addEventListener("resize", scheduleActiveSync);

  function focusList(listId) {
    if (!listId) return;
    const section = listsRoot.querySelector(`[data-id="${CSS.escape(listId)}"]`);
    if (section) {
      section.scrollIntoView({ behavior: "smooth", block: "start" });
      setActiveLink(listId);
    }
  }

  function applyLock() {
    lockButton.textContent = locked ? "Unlock" : "Lock";
    lockButton.title = locked ? lockTitles.locked : lockTitles.unlocked;
    lockButton.dataset.locked = String(locked);
  }

  function activate({ sidebar: sidebarController }) {
    sidebar = sidebarController;
    sidebar.setHandler((listId) => {
      setActiveLink(listId);
      focusList(listId);
    });
    renderSidebar();
  }

  return {
    activate,
    init({ sidebar: sidebarController }) {
      activate({ sidebar: sidebarController });

      toggle.checked = localStorage.getItem(filterKey) === "true";
      toggle.addEventListener("change", () => {
        localStorage.setItem(filterKey, String(toggle.checked));
        render();
      });

      lockButton.addEventListener("click", () => {
        locked = !locked;
        applyLock();
        render();
      });

      exportButton.addEventListener("click", exportLists);
      importButton.addEventListener("click", () => fileInput.click());
      fileInput.addEventListener("change", () => {
        if (fileInput.files?.length) importFiles(fileInput.files);
      });

      applyLock();
      return load();
    },
    refresh: load,
    focusList,
  };
}
