import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let child;
let base;
let dataDir;

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const api = (path, options) =>
  fetch(`${base}${path}`, options).then(async (response) => ({
    status: response.status,
    body: await response.json(),
  }));

const send = (path, method, payload) =>
  api(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "hub-api-"));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [join(root, "server.mjs")], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir },
    stdio: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(`${base}/api/task/lists`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("server did not start");
});

after(async () => {
  child?.kill();
  if (dataDir) await rm(dataDir, { recursive: true, force: true });
});

test("static files are served with proper JS module MIME", async () => {
  const html = await fetch(`${base}/`);
  assert.equal(html.status, 200);
  assert.match(html.headers.get("content-type"), /text\/html/);

  const mod = await fetch(`${base}/core/list-page.mjs`);
  assert.equal(mod.status, 200);
  assert.match(mod.headers.get("content-type"), /text\/javascript/);

  assert.equal((await fetch(`${base}/%2e%2e/package.json`)).status, 404);
});

test("unknown API routes and oversized bodies are rejected", async () => {
  assert.equal((await api("/api/unknown")).status, 404);
  const big = await send("/api/task/lists/demo", "PUT", {
    title: "x".repeat(9 * 1024 * 1024),
    steps: [],
  });
  assert.equal(big.status, 413);
});

test("task API supports put, add and patch with link validation", async () => {
  assert.equal(
    (
      await send("/api/task/lists/demo", "PUT", {
        title: "Demo",
        steps: [{ id: "s1", step: "First", finished: false }],
      })
    ).status,
    200,
  );
  const added = await send("/api/task/lists/demo/steps", "POST", {
    step: "Second",
  });
  assert.equal(added.status, 201);
  const second = added.body.lists[0].steps[1];

  const patched = await send(
    `/api/task/lists/demo/steps/${encodeURIComponent(second.id)}`,
    "PATCH",
    { finished: true, link: "https://example.com" },
  );
  assert.equal(patched.status, 200);
  assert.equal(patched.body.lists[0].steps[1].finished, true);
  assert.equal(patched.body.lists[0].steps[1].link, "https://example.com");

  const badLink = await send(
    `/api/task/lists/demo/steps/${encodeURIComponent(second.id)}`,
    "PATCH",
    { link: "javascript:alert(1)" },
  );
  assert.equal(badLink.status, 400);
});

test("task API keeps file links and the task slug across a write-back", async () => {
  const fileLink = "file:///D:/notes/01-math-and-numbers.md";
  const stepOf = (body, listId) =>
    body.lists.find((list) => list.id === listId)?.steps?.[0];

  const put = await send("/api/task/lists/js-words", "PUT", {
    title: "JS Words",
    steps: [
      {
        id: "s1",
        step: "数字与数学",
        link: fileLink,
        task: "math-and-numbers",
        finished: false,
      },
    ],
  });
  assert.equal(put.status, 200);
  assert.equal(stepOf(put.body, "js-words").link, fileLink);
  assert.equal(stepOf(put.body, "js-words").task, "math-and-numbers");

  // A whole-list write-back is what the UI does when the current step moves.
  const again = await send("/api/task/lists/js-words", "PUT", {
    title: "JS Words",
    steps: put.body.lists.find((list) => list.id === "js-words").steps,
  });
  assert.equal(again.status, 200);
  assert.equal(stepOf(again.body, "js-words").link, fileLink);
  assert.equal(stepOf(again.body, "js-words").task, "math-and-numbers");

  const patched = await send(
    "/api/task/lists/js-words/steps/s1",
    "PATCH",
    { link: "file:///D:/notes/02-strings.md" },
  );
  assert.equal(patched.status, 200);
  assert.equal(
    stepOf(patched.body, "js-words").link,
    "file:///D:/notes/02-strings.md",
  );
  assert.equal(stepOf(patched.body, "js-words").task, "math-and-numbers");

  const badLink = await send(
    "/api/task/lists/js-words/steps/s1",
    "PATCH",
    { link: "D:/notes/plain-path.md" },
  );
  assert.equal(badLink.status, 400);
});

test("vocabulary API supports put, add and patch", async () => {
  await send("/api/vocab/lists/demo", "PUT", {
    title: "Demo",
    words: [{ id: "w1", word: "alpha", remembered: false }],
  });
  const added = await send("/api/vocab/lists/demo/words", "POST", {
    word: "beta",
  });
  assert.equal(added.status, 201);
  const patched = await send("/api/vocab/lists/demo/words/w1", "PATCH", {
    remembered: true,
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.lists[0].words[0].remembered, true);
});

test("log API preserves imported times, stamps additions and supports patch", async () => {
  await send("/api/log/lists/demo", "PUT", {
    title: "Demo",
    entries: [
      {
        id: "e1",
        time: "14:23 2026/12/12",
        content: "Imported entry",
        archived: false,
      },
      { id: "e2", time: "bad", content: "   " },
    ],
  });
  const initial = await api("/api/log/lists");
  assert.equal(initial.status, 200);
  assert.equal(initial.body.lists[0].id, "demo");
  assert.equal(initial.body.lists[0].entries.length, 1);
  assert.equal(initial.body.lists[0].entries[0].time, "14:23 2026/12/12");

  const added = await send("/api/log/lists/demo/entries", "POST", {
    content: "Added entry",
    time: "1999/01/01 00:00",
  });
  assert.equal(added.status, 201);
  const entry = added.body.lists[0].entries[1];
  assert.match(entry.time, /^\d{2}:\d{2} \d{4}\/\d{2}\/\d{2}$/);
  assert.notEqual(entry.time, "1999/01/01 00:00");
  assert.equal(entry.content, "Added entry");
  assert.equal(entry.archived, false);

  const patched = await send(
    `/api/log/lists/demo/entries/${encodeURIComponent(entry.id)}`,
    "PATCH",
    { content: "Edited entry", archived: true },
  );
  assert.equal(patched.status, 200);
  assert.equal(patched.body.lists[0].entries[1].content, "Edited entry");
  assert.equal(patched.body.lists[0].entries[1].archived, true);
});

test("ideas API supports get, post, patch and delete", async () => {
  const initial = await api("/api/ideas");
  assert.equal(initial.status, 200);
  assert.equal(initial.body.version, 2);
  assert.ok(Array.isArray(initial.body.ideas));

  const created = await send("/api/ideas", "POST", {
    content: "Temporary idea",
    status: "Todo",
  });
  assert.equal(created.status, 201);
  const id = created.body.ideas.at(-1).id;

  const patched = await send(`/api/ideas/${id}`, "PATCH", { status: "Done" });
  assert.equal(patched.status, 200);
  assert.equal(
    patched.body.ideas.find((item) => item.id === id).status,
    "Done",
  );

  const deleted = await fetch(`${base}/api/ideas/${id}`, {
    method: "DELETE",
  });
  assert.equal(deleted.status, 200);
  assert.equal((await deleted.json()).ideas.some((item) => item.id === id), false);
});
