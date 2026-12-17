import { test } from "node:test";
import assert from "node:assert/strict";

import { checkNewPassword, hashPassword, isPasswordHash, verifyPassword } from "./password.ts";

test("a hashed password verifies, a wrong one doesn't", () => {
  const h = hashPassword("correct horse battery");
  assert.ok(isPasswordHash(h));
  assert.equal(verifyPassword("correct horse battery", h), true);
  assert.equal(verifyPassword("correct horse batterY", h), false);
  assert.notEqual(h, hashPassword("correct horse battery"), "salted");
});

test("a plain ADMIN_PASSWORD is compared as is", () => {
  assert.equal(verifyPassword("plain-secret-1", "plain-secret-1"), true);
  assert.equal(verifyPassword("plain-secret-2", "plain-secret-1"), false);
});

test("nothing stored or nothing typed never verifies", () => {
  assert.equal(verifyPassword("anything", undefined), false);
  assert.equal(verifyPassword("", "x"), false);
  assert.equal(verifyPassword("abc", "scrypt$1$1$1$!!$!!"), false);
});

test("new password rules", () => {
  assert.equal(checkNewPassword("short", "short"), "passwordShort");
  assert.equal(checkNewPassword("x".repeat(300), "x".repeat(300)), "passwordLong");
  assert.equal(checkNewPassword("long enough pw", "long enough pW"), "passwordMismatch");
  assert.equal(checkNewPassword("long enough pw", "long enough pw"), null);
});
