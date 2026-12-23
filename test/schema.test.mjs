import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { createDualStore } from "../public/core/persistence.mjs";
import { createListSchema } from "../public/core/list-schema.mjs";

const taskConfig = {
  version: 3,
  kindLabel: "task",
  itemKey: "steps",
  flagKey: "finished",
  parseError: "not a task file",
  parseEmpty: "no task lists found",
  fields: [
    { name: "step", label: "Step", limit: 120, required: true },
    { name: "link", label: "Link", limit: 2000, unlockedOnly: true, url: true },
  ],
  preserveFields: [{ name: "task", limit: 120 }],
};

function mockBrowser({ storage = {}, status = 200, body = {} } = {}) {
  const saved = { fetch: globalThis.fetch, localStorage: globalThis.localStorage };
  globalThis.localStorage = {
    getItem: (key) => (key in storage ? storage[key] : null),
    setItem: (key, value) => {
      storage[key] = value;
    },
  };
  globalThis.fetch = async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  return {
    storage,
    restore() {
      globalThis.fetch = saved.fetch;
      globalThis.localStorage = saved.localStorage;
    },
  };
}

test("createListSchema normalizes items, drops invalid URLs and deduplicates ids", () => {
  const schema = createListSchema(taskConfig);
  const lists = schema.normalizeLists({
    lists: [
      {
        id: "My List",
        title: "My List",
        steps: [
          { id: "s1", step: "  First  ", link: "https://example.com", finished: true },
          { id: "s1", step: "Second", link: "javascript:alert(1)" },
          { id: "s3", step: "   " },
        ],
      },
    ],
  });

  assert.equal(lists.length, 1);
  assert.equal(lists[0].id, "my-list");
  assert.equal(lists[0].steps.length, 2);
  assert.equal(lists[0].steps[0].step, "First");
  assert.equal(lists[0].steps[0].finished, true);
  assert.equal(lists[0].steps[1].link, "");
  assert.notEqual(lists[0].steps[0].id, lists[0].steps[1].id);
  assert.throws(() => schema.normalizeLists({}), /not a task file/);
});

test("createListSchema keeps file URLs and the preserved task slug", () => {
  const schema = createListSchema(taskConfig);
  const lists = schema.normalizeLists({
    lists: [
      {
        id: "js-words",
        title: "JS Words",
        steps: [
          {
            id: "s1",
            step: "数字与数学",
            link: "file:///D:/notes/01-math-and-numbers.md",
            task: "math-and-numbers",
          },
        ],
      },
    ],
  });

  const step = lists[0].steps[0];
  assert.equal(step.link, "file:///D:/notes/01-math-and-numbers.md");
  assert.equal(step.task, "math-and-numbers");
});

test("createListSchema drops unsafe links but keeps the task slug", () => {
  const schema = createListSchema(taskConfig);
  const lists = schema.normalizeLists({
    lists: [
      {
        id: "demo",
        steps: [
          { id: "s1", step: "One", link: "javascript:alert(1)", task: "one" },
        ],
      },
    ],
  });

  assert.equal(lists[0].steps[0].link, "");
  assert.equal(lists[0].steps[0].task, "one");
});

test("createListSchema parses bundles and single-list documents", () => {
  const schema = createListSchema(taskConfig);
  const bundle = schema.parseFile(
    { lists: [{ steps: [{ step: "One" }] }, { steps: [{ step: "Two" }] }] },
    "import.json",
  );
  assert.deepEqual(bundle.map((list) => list.id), ["import-1", "import-2"]);

  const single = schema.parseFile({ steps: [{ step: "One" }] }, "my-task.json");
  assert.equal(single[0].id, "my-task");
  assert.equal(single[0].title, "my-task");
  assert.throws(() => schema.parseFile({ lists: [] }, "x.json"), /no task lists/);
  assert.throws(() => schema.parseFile({}, "x.json"), /not a task file/);
});

describe("createDualStore", { concurrency: false }, () => {
  test("loads from API and reports HTTP errors", async () => {
    const browser = mockBrowser({ body: { lists: [] } });
    try {
      const store = createDualStore({
        api: "/api/task/lists",
        storageKey: "task.lists",
        version: 3,
      });
      assert.deepEqual(await store.load(), { lists: [] });
      assert.equal(store.mode, "api");
    } finally {
      browser.restore();
    }

    const failing = mockBrowser({ status: 500 });
    try {
      const store = createDualStore({
        api: "/api/task/lists",
        storageKey: "task.lists",
        version: 3,
      });
      await assert.rejects(store.load(), /HTTP 500/);
    } finally {
      failing.restore();
    }
  });

  test("falls back to localStorage and legacy format", async () => {
    const browser = mockBrowser({ status: 404 });
    try {
      const store = createDualStore({
        api: "/api/task/lists",
        storageKey: "task.lists",
        version: 3,
        legacyKey: "task.steps",
        itemKey: "steps",
      });

      assert.equal(await store.load(), null);
      assert.equal(store.mode, "local");

      browser.storage["task.steps"] = JSON.stringify({
        steps: [{ step: "Legacy" }],
      });
      assert.deepEqual(await store.load(), {
        lists: [{ steps: [{ step: "Legacy" }] }],
      });

      store.saveLocal({ lists: [{ id: "demo" }] });
      assert.deepEqual(JSON.parse(browser.storage["task.lists"]), {
        version: 3,
        lists: [{ id: "demo" }],
      });
    } finally {
      browser.restore();
    }
  });
});
