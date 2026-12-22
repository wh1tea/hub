// Task page: render several lists, add steps, hide finished ones, and move data as JSON.

const API = "/api/task/lists";
const STORE_KEY = "task.showFinished";
const LISTS_KEY = "task.lists";
const LEGACY_STEPS_KEY = "task.steps";
const VERSION = 3;

const page = document.querySelector("#page-task");
const q = (selector) => page.querySelector(selector);
const statusEl = q("#task-status");
const listsRoot = q("#task-lists");
const sidebar = q("#task-sidebar");
const listNav = q("#task-list-nav");
const listsToggle = q("#task-lists-toggle");
const form = q("#task-add");
const listSelect = q("#task-list-select");
const addButton = form.querySelector("button[type=submit]");
const toggle = q("#task-show-finished");
const finishedCount = q("#task-finished-count");
const lockButton = q("#task-lock-toggle");
const exportButton = q("#task-export");
const importButton = q("#task-import");
const fileInput = q("#task-file");

let lists = [];
let mode = "api";
let locked = true;
let fieldSaveQueue = Promise.resolve();

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.dataset.error = isError ? "true" : "false";
}

async function request(url, options) {
  const response = await fetch(url, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
  return payload;
}

// Source data is written in Markdown; show it as plain text without the markers.
const plain = (value) => String(value ?? "").replace(/\*\*|`/g, "");

const safeLink = (value) => {
  if (typeof value !== "string") return "";
  const raw = value.trim().slice(0, 2000);
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? raw
      : "";
  } catch {
    return "";
  }
};

const newId = () =>
  crypto.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const slugify = (value) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/, "");

// Accept a bare array or a { steps } document; drop broken rows, keep ids unique.
function normalizeSteps(input) {
  const source = Array.isArray(input) ? input : input?.steps;
  if (!Array.isArray(source)) throw new Error("not a task file");

  const ids = new Set();
  return source
    .filter((item) => item && typeof item.step === "string" && item.step.trim())
    .map((item) => {
      let id = typeof item.id === "string" && item.id ? item.id : newId();
      if (ids.has(id)) id = newId();
      ids.add(id);
      return {
        id,
        step: item.step.trim(),
        decision: typeof item.decision === "string" ? item.decision : "",
        note: typeof item.note === "string" ? item.note : "",
        link: safeLink(item.link),
        finished: item.finished === true,
      };
    });
}

function normalizeList(input, fallback = {}) {
  const rawTitle = typeof input?.title === "string" ? input.title.trim() : "";
  const title = (rawTitle || fallback.title || "Task").slice(0, 120);
  const rawId =
    typeof input?.id === "string" && input.id.trim()
      ? input.id
      : rawTitle || fallback.id || fallback.title || title;
  const id = slugify(rawId) || `list-${newId()}`;
  return { id, title, steps: normalizeSteps(input) };
}

function normalizeLists(data) {
  if (!data || !Array.isArray(data.lists)) {
    throw new Error("not a task file");
  }
  return data.lists.map((item) => {
    if (!item || !Array.isArray(item.steps)) {
      throw new Error("every list needs a steps array");
    }
    return normalizeList(item);
  });
}

/** One file may hold one list ({ id, title, steps }, legacy { steps } or an
 *  array) or an exported bundle ({ lists: [...] }). */
function parseTaskFile(input, fileName) {
  const stem = fileName.replace(/\.json$/i, "") || "Task";
  if (!input || typeof input !== "object") {
    throw new Error("not a task file");
  }

  if (Array.isArray(input.lists)) {
    if (!input.lists.length) throw new Error("no task lists found");
    return input.lists.map((item, index) => {
      if (!item || !Array.isArray(item.steps)) {
        throw new Error(`list ${index + 1} needs a steps array`);
      }
      const hasName = Boolean(item.title || item.id);
      const fallback =
        input.lists.length > 1 && !hasName
          ? { title: `${stem} ${index + 1}`, id: `${stem}-${index + 1}` }
          : { title: stem, id: stem };
      return normalizeList(item, fallback);
    });
  }

  if (Array.isArray(input) || Array.isArray(input.steps)) {
    return [normalizeList(input, { title: stem, id: stem })];
  }
  throw new Error("not a task file");
}

function saveLocal() {
  localStorage.setItem(LISTS_KEY, JSON.stringify({ version: VERSION, lists }));
}

function stepCell(listId, step, field) {
  const node = document.createElement("td");
  node.textContent = locked ? plain(step[field]) : step[field];
  if (locked) return node;
  node.contentEditable = "plaintext-only";
  node.spellcheck = false;
  node.dataset.list = listId;
  node.dataset.id = step.id;
  node.dataset.field = field;
  node.setAttribute("aria-label", `Edit ${field}`);
  return node;
}

function renderList(list) {
  const finished = list.steps.filter((step) => step.finished);
  const visible = toggle.checked
    ? list.steps
    : list.steps.filter((step) => !step.finished);

  const section = document.createElement("section");
  section.className = "list";
  section.id = `task-list-${list.id}`;
  section.dataset.id = list.id;

  const heading = document.createElement("h2");
  heading.append(
    document.createTextNode(plain(list.title)),
    Object.assign(document.createElement("span"), {
      className: "count",
      textContent: `${list.steps.length} steps · ${finished.length} finished`,
    }),
  );

  const table = document.createElement("table");
  const headRow = document.createElement("tr");
  const labels = locked
    ? ["Step", "Decision", "Note", ""]
    : ["Step", "Decision", "Note", "Link", ""];
  for (const label of labels) {
    const th = document.createElement("th");
    th.textContent = label;
    headRow.append(th);
  }
  const head = document.createElement("thead");
  head.append(headRow);

  const body = document.createElement("tbody");
  body.append(
    ...visible.map((step) => {
      const row = document.createElement("tr");
      row.dataset.finished = step.finished ? "true" : "false";

      const action = document.createElement("button");
      action.type = "button";
      action.dataset.id = step.id;
      action.dataset.list = list.id;
      action.dataset.finished = String(step.finished);
      action.textContent = step.finished ? "unfinish" : "finish";

      const actionCell = document.createElement("td");
      actionCell.append(action);

      row.append(
        stepCell(list.id, step, "step"),
        stepCell(list.id, step, "decision"),
        stepCell(list.id, step, "note"),
        ...(locked ? [] : [stepCell(list.id, step, "link")]),
        actionCell,
      );
      return row;
    }),
  );

  table.append(head, body);
  section.append(heading, table);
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
  const finished = lists.reduce(
    (total, list) =>
      total + list.steps.filter((step) => step.finished).length,
    0,
  );
  const total = lists.reduce((sum, list) => sum + list.steps.length, 0);
  finishedCount.textContent = String(finished);

  if (!lists.length) {
    setStatus("No lists yet. Import one or more task JSON files to start.");
  } else {
    setStatus(
      `${total - finished} to do, ${finished} finished · ${lists.length} ${lists.length === 1 ? "list" : "lists"}`,
    );
  }
}

let activeListId = null;
let activeTick = false;

function renderSidebar() {
  if (!lists.length) {
    const empty = document.createElement("li");
    empty.className = "nav-empty";
    empty.textContent = "No lists";
    listNav.replaceChildren(empty);
    return;
  }
  listNav.replaceChildren(
    ...lists.map((list) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = `#task/${encodeURIComponent(list.id)}`;
      link.dataset.list = list.id;
      link.append(
        Object.assign(document.createElement("span"), {
          className: "nav-title",
          textContent: plain(list.title),
        }),
        Object.assign(document.createElement("span"), {
          className: "nav-count",
          textContent: String(list.steps.length),
        }),
      );
      item.append(link);
      return item;
    }),
  );
}

function setActiveLink(listId) {
  if (listId === activeListId) return;
  activeListId = listId;
  for (const link of listNav.querySelectorAll("a")) {
    if (link.dataset.list === listId) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  }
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

function loadLocal() {
  try {
    const saved = JSON.parse(localStorage.getItem(LISTS_KEY) ?? "null");
    if (saved) {
      lists = normalizeLists(saved);
      render();
      return;
    }
  } catch {
    // Fall through to the previous single-list format, then an empty page.
  }

  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STEPS_KEY) ?? "null");
    if (legacy && Array.isArray(legacy.steps)) {
      lists = [normalizeList(legacy, { title: "Task", id: "task" })];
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
    response = await fetch(API);
  } catch {
    // No server (e.g. opened from GitHub Pages or a file path): use local data.
  }

  if (response?.ok) {
    try {
      const data = await response.json();
      mode = "api";
      lists = normalizeLists(data);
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

function setFinished(source, listId, stepId, finished) {
  return source.map((list) =>
    list.id !== listId
      ? list
      : {
          ...list,
          steps: list.steps.map((step) =>
            step.id === stepId ? { ...step, finished } : step,
          ),
        },
  );
}

async function updateFinished(listId, stepId, finished) {
  if (mode === "local") {
    const previous = lists;
    lists = setFinished(lists, listId, stepId, finished);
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
      `${API}/${encodeURIComponent(listId)}/steps/${encodeURIComponent(stepId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ finished }),
      },
    );
    lists = normalizeLists(data);
    render();
  } catch (error) {
    setStatus(`Could not save: ${error.message}`, true);
    // The server is the source of truth; reload instead of showing stale rows.
    try {
      const data = await request(API);
      lists = normalizeLists(data);
      render();
    } catch {
      // Keep the original error visible if reloading also fails.
    }
    setStatus(`Could not save: ${error.message}`, true);
  }
}

function normalizeFieldText(value) {
  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .trim();
}

function findStep(listId, stepId) {
  return lists
    .find((list) => list.id === listId)
    ?.steps.find((step) => step.id === stepId);
}

function setStepField(source, listId, stepId, field, value) {
  return source.map((list) =>
    list.id !== listId
      ? list
      : {
          ...list,
          steps: list.steps.map((step) =>
            step.id === stepId ? { ...step, [field]: value } : step,
          ),
        },
  );
}

function syncFieldCells(snapshot, previousValue, savedValue) {
  for (const cell of listsRoot.querySelectorAll("td[contenteditable]")) {
    if (
      cell.dataset.list !== snapshot.listId ||
      cell.dataset.id !== snapshot.stepId ||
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
  const { listId, stepId, field, value } = snapshot;
  const step = findStep(listId, stepId);
  if (!step) return;
  const previousValue = step[field];

  if (field === "step" && !value) {
    revertFieldCell(snapshot, previousValue);
    setStatus("Step cannot be empty.", true);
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
    lists = setStepField(lists, listId, stepId, field, value);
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
      `${API}/${encodeURIComponent(listId)}/steps/${encodeURIComponent(stepId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      },
    );
    const savedStep = data.lists
      ?.find((list) => list.id === listId)
      ?.steps.find((item) => item.id === stepId);
    const savedValue =
      typeof savedStep?.[field] === "string" ? savedStep[field] : value;
    lists = setStepField(lists, listId, stepId, field, savedValue);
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
    stepId: cell.dataset.id,
    field: cell.dataset.field,
    value: normalizeFieldText(cell.textContent),
  };
  fieldSaveQueue = fieldSaveQueue
    .then(() => saveField(snapshot))
    .catch((error) => setStatus(`Could not save: ${error.message}`, true));
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  const listId = String(values.list ?? "");
  const target = lists.find((list) => list.id === listId);
  if (!target) {
    setStatus("Choose a task list first.", true);
    return;
  }

  const entry = {
    step: String(values.step ?? "").trim(),
    decision: String(values.decision ?? "").trim(),
    note: String(values.note ?? "").trim(),
  };

  if (mode === "local") {
    const previous = lists;
    lists = lists.map((list) =>
      list.id === listId
        ? {
            ...list,
            steps: [
              ...list.steps,
              { id: newId(), ...entry, finished: false },
            ],
          }
        : list,
    );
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
      const data = await request(`${API}/${encodeURIComponent(listId)}/steps`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entry),
      });
      lists = normalizeLists(data);
      render();
    } catch (error) {
      setStatus(`Could not add step: ${error.message}`, true);
      return;
    }
  }

  form.reset();
  listSelect.value = listId;
  form.elements.step.focus();
});

listsRoot.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-id]");
  if (!button) return;
  updateFinished(
    button.dataset.list,
    button.dataset.id,
    button.dataset.finished !== "true",
  );
});

function setSidebarOpen(open) {
  sidebar.hidden = !open;
  listsToggle.setAttribute("aria-expanded", String(open));
  listsToggle.setAttribute(
    "aria-label",
    open ? "Hide list navigation" : "Show list navigation",
  );
  listsToggle.textContent = open ? "×" : "☰";
  if (open) syncActiveLink();
}

listsToggle.addEventListener("click", () => setSidebarOpen(sidebar.hidden));

document.addEventListener("click", (event) => {
  if (!sidebar.hidden && !event.target.closest("#task-sidebar, #task-lists-toggle")) {
    setSidebarOpen(false);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !sidebar.hidden) {
    setSidebarOpen(false);
    listsToggle.focus();
  }
});

listNav.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-list]");
  if (!link) return;
  setActiveLink(link.dataset.list);
  setSidebarOpen(false);
  focusList(link.dataset.list);
});

window.addEventListener("scroll", scheduleActiveSync, { passive: true });
window.addEventListener("resize", scheduleActiveSync);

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
    const step = findStep(cell.dataset.list, cell.dataset.id);
    if (step) cell.textContent = step[cell.dataset.field];
    cell.blur();
  }
});

function exportLists() {
  const blob = new Blob(
    [`${JSON.stringify({ version: VERSION, lists }, null, 2)}\n`],
    { type: "application/json" },
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "task.json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const total = lists.reduce((sum, list) => sum + list.steps.length, 0);
  setStatus(
    `Exported ${lists.length} ${lists.length === 1 ? "list" : "lists"} (${total} steps).`,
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
        found = parseTaskFile(parsed, file.name);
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
    const stepCount = incoming.reduce(
      (sum, list) => sum + list.steps.length,
      0,
    );
    const summary = `${incoming.length} ${incoming.length === 1 ? "list" : "lists"} (${stepCount} ${stepCount === 1 ? "step" : "steps"})`;
    const message = replacing.length
      ? `Import ${summary}? This replaces the existing ${replacing.map((list) => `"${plain(lists.find((item) => item.id === list.id).title)}"`).join(", ")}. Other lists are kept.`
      : `Import ${summary}? Existing lists are kept.`;
    if (!window.confirm(message)) return;

    if (mode === "api") {
      for (const list of incoming) {
        const data = await request(`${API}/${encodeURIComponent(list.id)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version: VERSION, ...list }),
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

export function focusList(listId) {
  if (!listId) return;
  const section = listsRoot.querySelector(`[data-id="${CSS.escape(listId)}"]`);
  if (section) {
    section.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveLink(listId);
  }
}

export function refresh() {
  return load();
}

export function init() {
  toggle.checked = localStorage.getItem(STORE_KEY) === "true";
  toggle.addEventListener("change", () => {
    localStorage.setItem(STORE_KEY, String(toggle.checked));
    render();
  });

  function applyLock() {
    lockButton.textContent = locked ? "Unlock" : "Lock";
    lockButton.title = locked
      ? "Unlock to edit task text"
      : "Lock to prevent editing";
    lockButton.dataset.locked = String(locked);
  }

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
}
