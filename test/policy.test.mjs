import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { evaluatePolicy, loadPolicy } from "../dist/policy.js";
import { redactSecrets } from "../dist/redact.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("demo policy denies delete_all and allows echo", () => {
  const policy = loadPolicy(join(root, "examples", "demo-policy.yaml"));
  const denied = evaluatePolicy(policy, "delete_all", {});
  assert.equal(denied.decision, "deny");
  assert.equal(denied.rule, "deny-delete-all");
  const allowed = evaluatePolicy(policy, "echo", { text: "hi" });
  assert.equal(allowed.decision, "allow");
});

test("rm -rf shell input is denied", () => {
  const policy = loadPolicy(join(root, "examples", "demo-policy.yaml"));
  const denied = evaluatePolicy(policy, "shell", { command: "rm -rf /tmp/demo" });
  assert.equal(denied.decision, "deny");
  assert.equal(denied.rule, "deny-rm-rf");
  const allowed = evaluatePolicy(policy, "shell", { command: "ls" });
  assert.equal(allowed.decision, "allow");
});

test("redactSecrets masks secret-like keys", () => {
  const redacted = redactSecrets({ user: "sam", api_key: "abcd", nested: { token: "xyz" } });
  assert.deepEqual(redacted, {
    user: "sam",
    api_key: "[REDACTED]",
    nested: { token: "[REDACTED]" },
  });
});
