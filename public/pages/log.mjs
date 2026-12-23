// Log page configuration for the shared list collection controller.

import { createListPage } from "../core/list-page.mjs";
import { formatTimestamp } from "../core/text.mjs";

const { init, activate, refresh, focusList } = createListPage({
  pageSelector: "#page-log",
  prefix: "log",
  hashPage: "log",
  api: "/api/log/lists",
  version: 3,
  kindLabel: "log",
  filterKey: "log.showArchived",
  listsKey: "log.lists",
  legacyKey: "log.entries",
  itemKey: "entries",
  itemLabel: "entry",
  itemPlural: "entries",
  flagKey: "archived",
  flagOff: "archive",
  flagOn: "restore",
  flagWord: "archived",
  pendingVerb: "active",
  fields: [
    { name: "time", label: "Time", limit: 40 },
    { name: "content", label: "Content", limit: 4000, required: true },
  ],
  addFields: ["content"],
  // The Log page's new feature: every added entry gets the current time.
  autoAddFields: () => ({ time: formatTimestamp() }),
  downloadName: "log.json",
  parseError: "not a log file",
  parseEmpty: "no log lists found",
  lockTitles: {
    locked: "Unlock to edit log entries",
    unlocked: "Lock to prevent editing",
  },
});

export { init, activate, refresh, focusList };
