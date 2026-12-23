import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import {
  decodePart,
  readBody,
  serialize,
  slugify,
  text,
} from "../src/server/http.mjs";
import { createListStore } from "../src/server/list-store.mjs";

const mockResponse = () => ({
  status: null,
  body: null,
  writeHead(status) {
    this.status = status;
  },
  end(body) {
    this.body = JSON.parse(body);
  },
});

const json = (value) => Readable.from([Buffer.from(JSON.stringify(value))]);

function makeStore(dataDir) {
  const normalize = (source) =>
    source
      .filter((item) => item && typeof item.step === "string" && item.step.trim())
      .map((item) => ({
        id: typeof item.id === "string" && item.id ? item.id : "generated",
        step: text(item.step, 120),
        decision: text(item.decision, 800),
        note: text(item.note, 800),
        finished: item.finished === true,
      }));

  return createListStore({
    dataDir,
    itemKey: "steps",
    itemLabel: "step",
    primaryField: "step",
    flagKey: "finished",
    patchFields: { step: 120, decision: 800, note: 800 },
    version: 3,
    makeItem: (input) => ({ id: "generated", ...normalize([input])[0] }),
    normalizeItems: normalize,
  });
}

test("server text helpers trim, cap length and decode URL parts", () => {
  assert.equal(text("  hello  ", 3), "hel");
  assert.equal(text(null), "");
  assert.equal(slugify("My List"), "my-list");
  assert.equal(decodePart("a%20b"), "a b");
  assert.throws(() => decodePart("%E0%A4%A"), { status: 400 });
});

test("serialize runs tasks in order and survives a rejected task", async () => {
  const seen = [];
  const first = serialize(async () => {
    seen.push(1);
    throw new Error("boom");
  });
  const second = serialize(() => seen.push(2));
  await assert.rejects(first, /boom/);
  await second;
  assert.deepEqual(seen, [1, 2]);
});

test("readBody parses JSON, rejects invalid JSON and enforces size limit", async () => {
  const req = (chunks) => Readable.from(chunks.map((c) => Buffer.from(c)));
  assert.deepEqual(await readBody(req(['{"a":', "1}"])), { a: 1 });
  assert.deepEqual(await readBody(req([])), {});
  await assert.rejects(readBody(req(["{"])), { status: 400 });
  await assert.rejects(readBody(req([Buffer.alloc(8 * 1024 * 1024 + 1)])), {
    status: 413,
  });
});

test("createListStore supports put, add, patch and rejects bad input", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hub-store-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = makeStore(dir);

  const put = mockResponse();
  await store.putList(
    json({ title: "Demo", steps: [{ id: "s1", step: "First", finished: false }] }),
    put,
    "My List",
  );
  assert.equal(put.status, 200);
  assert.equal(put.body.lists[0].id, "my-list");
  assert.equal(put.body.lists[0].title, "Demo");

  const add = mockResponse();
  await store.addItem(json({ step: "Second" }), add, "my-list");
  assert.equal(add.status, 201);
  assert.equal(add.body.lists[0].steps.length, 2);
  assert.equal(add.body.lists[0].steps[1].finished, false);

  const patch = mockResponse();
  await store.updateItem(
    json({ finished: true, note: "done" }),
    patch,
    "my-list",
    "s1",
  );
  assert.equal(patch.status, 200);
  assert.deepEqual(
    [patch.body.lists[0].steps[0].finished, patch.body.lists[0].steps[0].note],
    [true, "done"],
  );

  const bad = mockResponse();
  await store.updateItem(json({ step: "" }), bad, "my-list", "s1");
  assert.equal(bad.status, 400);

  await assert.rejects(
    store.updateItem(json({ finished: true }), mockResponse(), "my-list", "nope"),
    { status: 404 },
  );

  const list = mockResponse();
  await store.listLists(list);
  assert.equal(list.body.lists.length, 1);
  assert.equal(list.body.lists[0].steps[0].finished, true);
});
