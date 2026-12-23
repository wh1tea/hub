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
