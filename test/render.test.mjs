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
  numberColumn: true,
  highlightCurrent: true,
  prefixFlag: true,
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
