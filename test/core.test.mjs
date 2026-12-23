import test from "node:test";
import assert from "node:assert/strict";
import {
  plain,
  newId,
  slugify,
  normalizeFieldText,
  isHttpUrl,
  isLinkUrl,
} from "../public/core/text.mjs";

test("plain strips markdown emphasis markers", () => {
  assert.equal(plain("**bold** and `code`"), "bold and code");
  assert.equal(plain(null), "");
});

test("newId produces unique non-empty ids", () => {
  const ids = new Set(Array.from({ length: 50 }, newId));
  assert.equal(ids.size, 50);
  for (const id of ids) assert.ok(id.length > 0);
});

test("slugify keeps safe ASCII list ids", () => {
  assert.equal(slugify("Café / Frontend 01!"), "cafe-frontend-01");
  assert.equal(slugify("  ---  "), "");
  assert.ok(slugify("x".repeat(200)).length <= 64);
});

test("normalizeFieldText normalizes CRLF and trims", () => {
  assert.equal(normalizeFieldText("  a\r\nb\r  "), "a\nb");
  assert.equal(normalizeFieldText(undefined), "");
});

test("isHttpUrl accepts only http(s) URLs", () => {
  assert.equal(isHttpUrl("https://example.com/path"), true);
  assert.equal(isHttpUrl("http://127.0.0.1:2027/"), true);
  assert.equal(isHttpUrl("javascript:alert(1)"), false);
  assert.equal(isHttpUrl("example.com"), false);
  assert.equal(isHttpUrl(""), false);
});

test("isLinkUrl also accepts local file URLs", () => {
  assert.equal(isLinkUrl("https://example.com/path"), true);
  assert.equal(isLinkUrl("http://127.0.0.1:2027/"), true);
  assert.equal(isLinkUrl("file:///D:/notes/a.md"), true);
  assert.equal(isLinkUrl("javascript:alert(1)"), false);
  assert.equal(isLinkUrl("data:text/html,<b>x</b>"), false);
  assert.equal(isLinkUrl("D:/notes/a.md"), false);
  assert.equal(isLinkUrl(""), false);
});
