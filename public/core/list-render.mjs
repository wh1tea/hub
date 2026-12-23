// DOM rendering for multi-list pages. State is passed in; nothing is captured.

import { plain, isLinkUrl } from "./text.mjs";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function createListRenderer(config) {
  const {
    prefix,
    hashPage,
    kindLabel,
    itemKey,
    itemPlural,
    flagKey,
    flagOff,
    flagOn,
    flagWord,
    pendingVerb,
    fields,
    stepMode = "toggle",
    linkField = null,
  } = config;

  // "progress" mode: numbered steps, current-step highlight, < > navigation,
  // and flags derived as a prefix of the ordered items.
  const progress = stepMode === "progress";
  const primary = fields.find((field) => field.required);

  /** With progress mode, all entries before the current position are flagged. */
  function currentIndex(entries) {
    const index = entries.findIndex((entry) => !entry[flagKey]);
    return index === -1 ? entries.length : index;
  }

  function itemCell(listId, entry, field, locked) {
    const node = document.createElement("td");
    node.dataset.field = field.name;
    const href =
      locked && linkField && field === primary ? entry[linkField] : "";
    if (href && isLinkUrl(href)) {
      const link = document.createElement("a");
      link.className = "item-link";
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.title = href;
      link.textContent = plain(entry[field.name]);
      node.append(link);
      return node;
    }
    node.textContent = locked ? plain(entry[field.name]) : entry[field.name];
    if (locked) return node;
    node.contentEditable = "plaintext-only";
    node.spellcheck = false;
    node.dataset.list = listId;
    node.dataset.id = entry.id;
    node.setAttribute("aria-label", `Edit ${field.name}`);
    return node;
  }

  function stepNav(list, entries, index) {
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

  function renderList(list, { locked, showFlagged }) {
    const entries = list[itemKey];
    const flagged = entries.filter((entry) => entry[flagKey]);
    const numbered = entries.map((entry, index) => ({
      entry,
      number: index + 1,
    }));
    const visible = showFlagged
      ? numbered
      : numbered.filter(({ entry }) => !entry[flagKey]);
    // The current entry is the first unfinished one, i.e. the top row shown
    // when the finished entries are hidden. It stays marked even when shown.
    const index = currentIndex(entries);
    const currentId = progress ? (entries[index]?.id ?? null) : null;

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
    if (progress) header.append(stepNav(list, entries, index));

    const table = document.createElement("table");
    const headRow = document.createElement("tr");
    if (progress) {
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
    if (!progress) headRow.append(document.createElement("th"));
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
        if (!progress) {
          const action = document.createElement("button");
          action.type = "button";
          action.dataset.id = entry.id;
          action.dataset.list = list.id;
          action.dataset[flagKey] = String(entry[flagKey]);
          action.textContent = entry[flagKey] ? flagOn : flagOff;

          actionCell = document.createElement("td");
          actionCell.append(action);
        }

        const numberCell = progress
          ? Object.assign(document.createElement("td"), {
              className: "row-number",
              textContent: String(number),
            })
          : null;

        row.append(
          ...(numberCell ? [numberCell] : []),
          ...visibleFields.map((field) =>
            itemCell(list.id, entry, field, locked),
          ),
          ...(actionCell ? [actionCell] : []),
        );
        return row;
      }),
    );

    table.append(head, body);
    section.append(header, table);
    return section;
  }

  function renderListOptions(lists, listSelect, addButton) {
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

  function updateSummary(lists, toggleCount, setStatus) {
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

  function sidebarEntries(lists) {
    return lists.map((list) => ({
      id: list.id,
      title: plain(list.title),
      count: list[itemKey].length,
      href: `#${hashPage}/${encodeURIComponent(list.id)}`,
    }));
  }

  return {
    currentIndex,
    renderList,
    renderListOptions,
    updateSummary,
    sidebarEntries,
  };
}
