// Vocabulary page configuration for the shared list collection controller.

import { createListPage } from "../core/list-page.mjs";

const { init, activate, refresh, focusList } = createListPage({
  pageSelector: "#page-vocabulary",
  prefix: "vocab",
  hashPage: "vocabulary",
  api: "/api/vocab/lists",
  version: 3,
  kindLabel: "vocabulary",
  filterKey: "vocabulary.showRemembered",
  listsKey: "vocabulary.lists",
  legacyKey: "vocabulary.words",
  itemKey: "words",
  itemLabel: "word",
  itemPlural: "words",
  flagKey: "remembered",
  flagOff: "Remember",
  flagOn: "Forget",
  flagWord: "remembered",
  pendingVerb: "to learn",
  fields: [
    { name: "word", label: "Word", limit: 120, required: true },
    { name: "sentence", label: "Sentence", limit: 800 },
    { name: "meaning", label: "Meaning", limit: 800 },
  ],
  addFields: ["word", "sentence", "meaning"],
  downloadName: "vocabulary.json",
  parseError: "not a vocabulary file",
  parseEmpty: "no vocabulary lists found",
  lockTitles: {
    locked: "Unlock to edit vocabulary text",
    unlocked: "Lock to prevent editing",
  },
});

export { init, activate, refresh, focusList };
