import test from "node:test";
import assert from "node:assert/strict";
import { createListRenderer } from "../public/core/list-render.mjs";

const renderer = createListRenderer({
  prefix: "task",
  hashPage: "task",
  kindLabel: "task",
  itemKey: "steps",
  itemPlural: "steps",
  flagKey: "finished",
  flagWord: "finished",
  fields: [{ name: "step", label: "Step", limit: 120, required: true }],
  stepMode: "progress",
});

test("currentIndex is the first unfinished entry", () => {
  assert.equal(
    renderer.currentIndex([
      { finished: true },
      { finished: false },
      { finished: false },
    ]),
    1,
  );
  assert.equal(renderer.currentIndex([{ finished: true }, { finished: true }]), 2);
  assert.equal(renderer.currentIndex([{ finished: false }]), 0);
  assert.equal(renderer.currentIndex([]), 0);
});

test("sidebarEntries builds hash links with encoded ids", () => {
  assert.deepEqual(
    renderer.sidebarEntries([{ id: "my list", title: "**My List**", steps: [] }]),
    [
      {
        id: "my list",
        title: "My List",
        count: 0,
        href: "#task/my%20list",
      },
    ],
  );
});

function fakeDocument() {
  const node = (tag) => ({
    tagName: tag,
    children: [],
    dataset: {},
    attributes: {},
    className: "",
    textContent: "",
    append(...children) {
      this.children.push(...children);
    },
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
  });
  return {
    createElement: node,
    createTextNode: (textContent) => ({ nodeType: 3, textContent }),
  };
}

function withFakeDocument(run) {
  const previous = globalThis.document;
  globalThis.document = fakeDocument();
  try {
    return run();
  } finally {
    globalThis.document = previous;
  }
}

const taskRenderer = createListRenderer({
  prefix: "task",
  hashPage: "task",
  kindLabel: "task",
  itemKey: "steps",
  itemPlural: "steps",
  flagKey: "finished",
  flagWord: "finished",
  pendingVerb: "to do",
  fields: [
    { name: "step", label: "Step", limit: 120, required: true },
    { name: "link", label: "Link", limit: 2000, unlockedOnly: true },
  ],
  stepMode: "progress",
  linkField: "link",
});

const taskList = {
  id: "js-words",
  title: "JS Words",
  steps: [
    {
      id: "s1",
      step: "**数字与数学**",
      link: "file:///D:/notes/01.md",
      finished: false,
    },
    {
      id: "s2",
      step: "No link",
      link: "",
      finished: false,
    },
  ],
};

const stepCellOf = (section, rowIndex) =>
  section.children[1].children[1].children[rowIndex].children[1];

test("renderList links the locked step text to its link field", () => {
  withFakeDocument(() => {
    const section = taskRenderer.renderList(taskList, {
      locked: true,
      showFlagged: true,
    });
    const cell = stepCellOf(section, 0);
    const link = cell.children[0];
    assert.equal(link.tagName, "a");
    assert.equal(link.href, "file:///D:/notes/01.md");
    assert.equal(link.target, "_blank");
    assert.equal(link.rel, "noopener noreferrer");
    assert.equal(link.textContent, "数字与数学");

    const noLinkCell = stepCellOf(section, 1);
    assert.equal(noLinkCell.children.length, 0);
    assert.equal(noLinkCell.textContent, "No link");
  });
});

test("renderList keeps unlocked step text editable without an anchor", () => {
  withFakeDocument(() => {
    const section = taskRenderer.renderList(taskList, {
      locked: false,
      showFlagged: true,
    });
    const cell = stepCellOf(section, 0);
    assert.equal(cell.children.length, 0);
    assert.equal(cell.contentEditable, "plaintext-only");
    assert.equal(cell.textContent, "**数字与数学**");
  });
});

test("updateSummary counts lists and writes the status line", () => {
  const count = { textContent: "" };
  let status = "";
  const setStatus = (message) => {
    status = message;
  };
  taskRenderer.updateSummary(
    [
      { steps: [{ finished: true }, { finished: false }] },
      { steps: [{ finished: true }] },
    ],
    count,
    setStatus,
  );
  assert.equal(count.textContent, "2");
  assert.equal(status, "1 to do, 2 finished · 2 lists");

  taskRenderer.updateSummary([], count, setStatus);
  assert.equal(count.textContent, "0");
  assert.equal(
    status,
    "No lists yet. Import one or more task JSON files to start.",
  );
});
