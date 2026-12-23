// Generic controller for multi-list pages (Task and Vocabulary).
// All domain differences are supplied through a configuration object.

import { request, downloadJson } from "./http.mjs";
import { createStatus } from "./status.mjs";
import { createDualStore } from "./persistence.mjs";
import { createListSchema } from "./list-schema.mjs";
import { createListRenderer } from "./list-render.mjs";
import { newId, normalizeFieldText } from "./text.mjs";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function createListPage(config) {
  const {
    pageSelector,
    prefix,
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
    flagWord,
    addFields,
    autoAddFields = null,
    downloadName,
    lockTitles,
    stepMode = "toggle",
  } = config;
  const progressMode = stepMode === "progress";

  const {
    primary,
    normalizeList,
    normalizeLists,
    parseFile,
  } = createListSchema(config);
  const store = createDualStore({
    api,
    storageKey: listsKey,
    version,
    legacyKey,
    itemKey,
  });
  const {
    currentIndex,
    renderList,
    renderListOptions,
    updateSummary,
    sidebarEntries,
  } = createListRenderer(config);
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
  let locked = true;
  let activeListId = null;
  let activeTick = false;
  let navPending = false;
  let fieldSaveQueue = Promise.resolve();

  // -------------------------------------------------------------------------
  // Rendering and active section sync
  // -------------------------------------------------------------------------

  function renderSidebar() {
    sidebar?.render(sidebarEntries(lists), "Lists");
    if (!lists.length) activeListId = null;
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

  function syncSummary() {
    updateSummary(lists, toggleCount, setStatus);
  }

  function render() {
    const view = { locked, showFlagged: toggle.checked };
    listsRoot.replaceChildren(...lists.map((list) => renderList(list, view)));
    renderListOptions(lists, listSelect, addButton);
    renderSidebar();
    syncSummary();
    syncActiveLink();
  }

  // -------------------------------------------------------------------------
  // Loading
  // -------------------------------------------------------------------------

  async function load() {
    let data;
    try {
      data = await store.load();
    } catch (error) {
      setStatus(error.message, true);
      return;
    }
    try {
      lists = data ? normalizeLists(data) : [];
    } catch (error) {
      if (store.mode === "api") {
        setStatus(`Could not load lists: ${error.message}`, true);
        return;
      }
      lists = [];
    }
    render();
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
    if (store.mode === "local") {
      const previous = lists;
      lists = mapItem(lists, listId, entryId, { [flagKey]: flagged });
      try {
        store.saveLocal({ lists });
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
    if (!progressMode || navPending) return;
    const index = lists.findIndex((list) => list.id === listId);
    if (index === -1) return;
    const list = lists[index];
    const entries = list[itemKey];
    const from = currentIndex(entries);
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

    if (store.mode === "local") {
      const previous = lists;
      lists = nextLists;
      try {
        store.saveLocal({ lists });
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

    if (store.mode === "local") {
      const previousLists = lists;
      lists = mapItem(lists, listId, entryId, { [field]: value });
      try {
        store.saveLocal({ lists });
      } catch (error) {
        lists = previousLists;
        revertFieldCell(snapshot, previousValue);
        setStatus(`Could not save in this browser: ${error.message}`, true);
        return;
      }
      syncSummary();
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
      syncSummary();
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

      if (store.mode === "api") {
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
          store.saveLocal({ lists });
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

    const entry = {
      ...(autoAddFields ? autoAddFields() : {}),
      ...Object.fromEntries(
        addFields.map((name) => [name, String(values[name] ?? "").trim()]),
      ),
    };
    if (!entry[primary.name]) return;

    if (store.mode === "local") {
      const previous = lists;
      lists = mapList(lists, listId, (list) => ({
        [itemKey]: [
          ...list[itemKey],
          { id: newId(), ...entry, [flagKey]: false },
        ],
      }));
      try {
        store.saveLocal({ lists });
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
    if (progressMode) return;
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
