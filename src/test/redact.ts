import assert from "node:assert/strict";

import { redact } from "../security/redact";

delete process.env.FORGE_REDACT;

assert.equal(redact("card 4111 1111 1111 1111 ok"), "card [REDACTED:credit-card] ok");
assert.equal(redact("order 1234567890123456"), "order 1234567890123456");
assert.equal(redact("ssn 123-45-6789"), "ssn [REDACTED:ssn]");
assert.equal(redact("key AKIAABCDEFGHIJKLMNOP"), "key [REDACTED:aws-key]");
assert.equal(
  redact('API_KEY = "supersecretvalue1"'),
  'API_KEY = "[REDACTED:secret]"'
);
assert.match(
  redact("-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----"),
  /^\[REDACTED:private-key\]$/
);
assert.equal(redact("mail a@b.com"), "mail a@b.com");

process.env.FORGE_REDACT = "strict";
assert.equal(redact("mail a@b.com"), "mail [REDACTED:email]");

process.env.FORGE_REDACT = "off";
assert.equal(redact("ssn 123-45-6789"), "ssn 123-45-6789");

console.log("redact tests passed");

import { isSensitivePath, safeEnv } from "../security/paths";

assert.ok(isSensitivePath(".env.local"));
assert.ok(isSensitivePath("config/server.pem"));
assert.ok(isSensitivePath("home/.ssh/config"));
assert.ok(isSensitivePath("a/id_rsa"));
assert.ok(!isSensitivePath("src/index.ts"));

process.env.MY_API_TOKEN = "x";
process.env.FORGE_ALLOW_ENV = "KEEP_SECRET";
process.env.KEEP_SECRET = "y";
const env = safeEnv({ CI: "1" });
assert.equal(env.MY_API_TOKEN, undefined);
assert.equal(env.KEEP_SECRET, "y");
assert.equal(env.CI, "1");
assert.ok(env.PATH);

console.log("path/env tests passed");
