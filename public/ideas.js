// Ideas page: load, render and edit the list; work offline with localStorage.

const API = "/api/ideas";
const IDEAS_KEY = "ideas.items";
const STATUSES = ["Backlog", "Todo", "Doing", "Waiting", "Review", "Done"];
const EDITABLE = new Set(["content", "tags", "notes"]);

const page = document.querySelector("#page-ideas");
const q = (selector) => page.querySelector(selector);
const statusEl = q("#ideas-status");
const tbody = q("#ideas-table tbody");
const exportButton = q("#ideas-export");
const importButton = q("#ideas-import");
const clearButton = q("#ideas-clear");
const fileInput = q("#ideas-file");
const addForm = q("#ideas-add");

let ideas = [];
let mode = "api";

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

// Accept our own export and a bare array; drop broken rows, keep ids unique.
function normalizeList(input) {
  const source = Array.isArray(input) ? input : input?.ideas;
  if (!Array.isArray(source)) throw new Error("not an ideas file");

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
        content: typeof item.content === "string" ? item.content : "",
        tags: typeof item.tags === "string" ? item.tags : "",
        status: STATUSES.includes(item.status) ? item.status : "Backlog",
        notes: typeof item.notes === "string" ? item.notes : "",
      };
    });
}

function saveLocal() {
  localStorage.setItem(IDEAS_KEY, JSON.stringify({ version: 2, ideas }));
}

function newId() {
  return ideas.reduce((max, idea) => Math.max(max, Number(idea.id) || 0), 0) + 1;
}

function cell(text, field) {
  const node = document.createElement("td");
  node.dataset.field = field;
  node.textContent = text;
  if (EDITABLE.has(field)) {
    node.contentEditable = "true";
    node.dataset.editable = "true";
    node.spellcheck = false;
    node.title = "Click to edit";
  }
  return node;
}

function actionCell(idea) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.action = "delete";
  button.textContent = "Delete";
  button.title = `Delete idea #${idea.id}`;
  const td = document.createElement("td");
  td.append(button);
  return td;
}

function findIdea(id) {
  return ideas.find((idea) => String(idea.id) === String(id)) ?? null;
}

function render() {
  tbody.replaceChildren(
    ...ideas.map((idea, index) => {
      const row = document.createElement("tr");
      row.dataset.id = String(idea.id);
      row.dataset.status = idea.status;

      const number = document.createElement("td");
      number.textContent = String(index + 1);

      const select = document.createElement("select");
      for (const status of STATUSES) {
        const option = document.createElement("option");
        option.value = status;
        option.textContent = status;
        option.selected = status === idea.status;
        select.append(option);
      }
      const statusCell = document.createElement("td");
      statusCell.dataset.field = "status";
      statusCell.append(select);

      row.append(
        number,
        cell(idea.content, "content"),
        cell(idea.tags, "tags"),
        statusCell,
        cell(idea.notes, "notes"),
        actionCell(idea),
      );
      return row;
    }),
  );

  const done = ideas.filter((idea) => idea.status === "Done").length;
  const suffix = mode === "local" ? " · local" : "";
  setStatus(`${ideas.length} ideas, ${done} done${suffix}`);
}

function focusRow(at) {
  const target = tbody.children[at] ?? tbody.lastElementChild;
  target?.scrollIntoView?.({ block: "nearest" });
  target?.querySelector('td[data-field="content"]')?.focus();
}

async function saveField(row, field, value) {
  const idea = findIdea(row.dataset.id);
  if (!idea || idea[field] === value) return;
  const original = idea[field];
  idea[field] = value;

  try {
    if (mode === "local") {
      saveLocal();
    } else {
      await request(`${API}/${encodeURIComponent(idea.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      });
    }
    setStatus(`Saved idea #${idea.id}`);
  } catch (error) {
    idea[field] = original;
    setStatus(`Could not save: ${error.message}`, true);
    render();
  }
}

tbody.addEventListener("focusout", (event) => {
  const td = event.target.closest?.('td[data-editable="true"]');
  if (td) saveField(td.closest("tr"), td.dataset.field, td.textContent);
});

tbody.addEventListener("change", (event) => {
  const select = event.target;
  if (select.tagName === "SELECT") {
    saveField(select.closest("tr"), "status", select.value);
  }
});

async function insertBelow(row) {
  const after = row ? findIdea(row.dataset.id) : null;
  const at = after ? ideas.indexOf(after) + 1 : ideas.length;

  if (mode === "local") {
    ideas.splice(at, 0, {
      id: newId(), content: "", tags: "", status: "Backlog", notes: "",
    });
    try {
      saveLocal();
    } catch (error) {
      setStatus(`Could not save in this browser: ${error.message}`, true);
      return;
    }
    render();
    focusRow(at);
    return;
  }

  try {
    const data = await request(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        afterId: after?.id ?? null,
        content: "", tags: "", status: "Backlog", notes: "",
      }),
    });
    ideas = normalizeList(data);
    render();
    focusRow(at);
  } catch (error) {
    setStatus(`Could not add idea: ${error.message}`, true);
  }
}

async function deleteIdea(row) {
  const idea = findIdea(row.dataset.id);
  if (!idea || !window.confirm(`Delete idea #${idea.id}?`)) return;

  if (mode === "local") {
    ideas = ideas.filter((item) => item.id !== idea.id);
    try {
      saveLocal();
    } catch (error) {
      setStatus(`Could not save in this browser: ${error.message}`, true);
      return;
    }
    render();
    setStatus(`Deleted idea #${idea.id}`);
    return;
  }

  try {
    const data = await request(`${API}/${encodeURIComponent(idea.id)}`, { method: "DELETE" });
    ideas = normalizeList(data);
    render();
    setStatus(`Deleted idea #${idea.id}`);
  } catch (error) {
    setStatus(`Could not delete: ${error.message}`, true);
  }
}

tbody.addEventListener("click", (event) => {
  const button = event.target.closest?.('button[data-action="delete"]');
  if (button) deleteIdea(button.closest("tr"));
});

tbody.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    insertBelow(event.target.closest?.("tr") ?? tbody.lastElementChild);
    return;
  }
  if (event.key === "Enter" && event.target.closest?.('td[data-editable="true"]')) {
    event.preventDefault();
  }
});

tbody.addEventListener("paste", (event) => {
  const td = event.target.closest?.('td[data-editable="true"]');
  if (!td) return;
  event.preventDefault();
  const text = (event.clipboardData ?? window.clipboardData)?.getData("text") ?? "";
  document.execCommand("insertText", false, text.replace(/\s*\n\s*/g, " "));
});

function exportIdeas() {
  const blob = new Blob([`${JSON.stringify({ version: 2, ideas }, null, 2)}\n`], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "ideas.json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus(`Exported ${ideas.length} ideas.`);
}

async function importIdeas(file) {
  try {
    const incoming = normalizeList(JSON.parse(await file.text()));
    const message = `Replace the current ${ideas.length} ideas with ${incoming.length} from ${file.name}?`;
    if (!window.confirm(message)) return;

    if (mode === "api") {
      ideas = normalizeList(await request(API, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: 2, ideas: incoming }),
      }));
    } else {
      ideas = incoming;
      saveLocal();
    }
    render();
    setStatus(`Imported ${incoming.length} ideas.`);
  } catch (error) {
    setStatus(`Could not import: ${error.message}`, true);
  } finally {
    fileInput.value = "";
  }
}

async function clearIdeas() {
  if (!ideas.length) return;
  if (!window.confirm("Clear the whole list, keeping one empty row?")) return;
  try {
    if (mode === "api") {
      ideas = normalizeList(await request(API, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: 2,
          ideas: [{ content: "", tags: "", status: "Backlog", notes: "" }],
        }),
      }));
    } else {
      ideas = [{ id: 1, content: "", tags: "", status: "Backlog", notes: "" }];
      saveLocal();
    }
    render();
    setStatus("Cleared; one empty row kept.");
    tbody.querySelector('td[data-field="content"]')?.focus();
  } catch (error) {
    setStatus(`Could not clear: ${error.message}`, true);
  }
}

function loadLocal() {
  try {
    ideas = normalizeList(JSON.parse(localStorage.getItem(IDEAS_KEY) ?? "[]"));
  } catch {
    ideas = [];
  }
  render();
}

async function load() {
  let response = null;
  try {
    response = await fetch(API);
  } catch {
    // No server (e.g. a static host or a file path): use browser data.
  }

  if (response?.ok) {
    try {
      mode = "api";
      ideas = normalizeList(await response.json());
      render();
    } catch (error) {
      setStatus(`Could not load ideas: ${error.message}`, true);
    }
    return;
  }

  if (response && response.status !== 404) {
    setStatus(`Could not load ideas: HTTP ${response.status}`, true);
    return;
  }

  mode = "local";
  loadLocal();
}

export function refresh() {
  return load();
}

export function init() {
  for (const status of STATUSES) {
    const option = document.createElement("option");
    option.value = status;
    option.textContent = status;
    addForm.elements.status.append(option);
  }

  addForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const entry = Object.fromEntries(new FormData(addForm));
    const payload = {
      content: (entry.content ?? "").trim(),
      tags: (entry.tags ?? "").trim(),
      status: STATUSES.includes(entry.status) ? entry.status : "Backlog",
      notes: (entry.notes ?? "").trim(),
    };
    if (!payload.content) return;

    if (mode === "local") {
      ideas = [...ideas, { id: newId(), ...payload }];
      try {
        saveLocal();
      } catch (error) {
        setStatus(`Could not save in this browser: ${error.message}`, true);
        return;
      }
      render();
    } else {
      try {
        const data = await request(API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        ideas = normalizeList(data);
        render();
      } catch (error) {
        setStatus(`Could not add idea: ${error.message}`, true);
        return;
      }
    }

    addForm.reset();
    addForm.elements.content.focus();
  });

  exportButton.addEventListener("click", exportIdeas);
  clearButton.addEventListener("click", clearIdeas);
  importButton.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    if (fileInput.files?.[0]) importIdeas(fileInput.files[0]);
  });

  return load();
}
