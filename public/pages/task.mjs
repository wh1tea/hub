// Task page configuration for the shared list collection controller.

import { createListPage } from "../core/list-page.mjs";

const { init, activate, refresh, focusList } = createListPage({
  pageSelector: "#page-task",
  prefix: "task",
  hashPage: "task",
  api: "/api/task/lists",
  version: 3,
  kindLabel: "task",
  filterKey: "task.showFinished",
  listsKey: "task.lists",
  legacyKey: "task.steps",
  itemKey: "steps",
  itemLabel: "step",
  itemPlural: "steps",
  flagKey: "finished",
  flagOff: "finish",
  flagOn: "unfinish",
  flagWord: "finished",
  pendingVerb: "to do",
  fields: [
    { name: "step", label: "Step", limit: 120, required: true },
    { name: "decision", label: "Decision", limit: 800 },
    { name: "note", label: "Note", limit: 800 },
    { name: "link", label: "Link", limit: 2000, unlockedOnly: true, url: true },
  ],
  // Machine-readable slug for each step. Kept in the data, not shown.
  preserveFields: [{ name: "task", limit: 120 }],
  addFields: ["step", "decision", "note"],
  downloadName: "task.json",
  parseError: "not a task file",
  parseEmpty: "no task lists found",
  lockTitles: {
    locked: "Unlock to edit task text",
    unlocked: "Lock to prevent editing",
  },
  stepMode: "progress",
  // While locked, clicking the primary Step text opens the Link field.
  linkField: "link",
});

export { init, activate, refresh, focusList };
