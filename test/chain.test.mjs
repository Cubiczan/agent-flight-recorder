import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { canonicalize } from "../dist/canonical.js";
import { appendEntry, readLog } from "../dist/log.js";
import { formatVerify, verifyLogFile, verifyLogText } from "../dist/verify.js";
import { LOG_VERSION } from "../dist/types.js";

function unsigned(event, extra = {}) {
  return {
    v: LOG_VERSION,
    ts: "2026-12-29T00:00:00.000Z",
    event,
    session_id: "sess-1",
    tool_call_id: extra.tool_call_id ?? null,
    tool_name: extra.tool_name ?? null,
    model: extra.model ?? "demo-model",
    input_hash: extra.input_hash ?? null,
    output_hash: extra.output_hash ?? null,
    decision: extra.decision ?? null,
    rule: extra.rule ?? null,
    reason: extra.reason ?? null,
    blocked_by: extra.blocked_by ?? null,
    source: "test",
  };
}

function writeSampleLog() {
  const dir = mkdtempSync(join(tmpdir(), "afr-test-"));
  const path = join(dir, "log.jsonl");
  appendEntry(path, unsigned("session_start"));
  appendEntry(
    path,
    unsigned("policy_decision", {
      tool_call_id: "c1",
      tool_name: "echo",
      decision: "allow",
      rule: "default",
    }),
  );
  appendEntry(
    path,
    unsigned("tool_call", {
      tool_call_id: "c1",
      tool_name: "echo",
      decision: "allow",
      rule: "default",
      input_hash: "sha256:aaa",
      output_hash: "sha256:bbb",
    }),
  );
  appendEntry(
    path,
    unsigned("tool_call", {
      tool_call_id: "c2",
      tool_name: "delete_all",
      decision: "deny",
      rule: "deny-delete-all",
      reason: "blocked",
    }),
  );
  return path;
}

test("canonicalize sorts object keys", () => {
  assert.equal(canonicalize({ b: 1, a: 2 }), '{"a":2,"b":1}');
});

test("untouched log verifies", () => {
  const path = writeSampleLog();
  const result = verifyLogFile(path);
  assert.equal(result.ok, true);
  assert.equal(result.entries, 4);
  assert.match(formatVerify(result), /^PASS /);
});

test("editing one entry fails and names the broken entry", () => {
  const path = writeSampleLog();
  const lines = readFileSync(path, "utf8").trim().split("\n");
  const entry = JSON.parse(lines[3]);
  entry.decision = "allow";
  lines[3] = JSON.stringify(entry);
  writeFileSync(path, `${lines.join("\n")}\n`);
  const result = verifyLogFile(path);
  assert.equal(result.ok, false);
  assert.equal(result.index, 3);
  assert.match(formatVerify(result), /FAIL entry 3/);
});

test("deleting an entry fails", () => {
  const path = writeSampleLog();
  const lines = readFileSync(path, "utf8").trim().split("\n");
  lines.splice(1, 1);
  writeFileSync(path, `${lines.join("\n")}\n`);
  const result = verifyLogFile(path);
  assert.equal(result.ok, false);
});

test("reordering entries fails", () => {
  const path = writeSampleLog();
  const lines = readFileSync(path, "utf8").trim().split("\n");
  [lines[1], lines[2]] = [lines[2], lines[1]];
  writeFileSync(path, `${lines.join("\n")}\n`);
  const result = verifyLogFile(path);
  assert.equal(result.ok, false);
});

test("truncating the log fails when the checkpoint is left in place", () => {
  const path = writeSampleLog();
  const lines = readFileSync(path, "utf8").trim().split("\n");
  writeFileSync(path, `${lines.slice(0, 2).join("\n")}\n`);
  const result = verifyLogFile(path);
  assert.equal(result.ok, false);
  assert.match(result.reason, /checkpoint mismatch/);
});

test("invalid JSON fails", () => {
  const result = verifyLogText("{not json\n");
  assert.equal(result.ok, false);
  assert.match(result.reason, /not valid JSON/);
});

test("readLog returns sealed entries with hashes", () => {
  const path = writeSampleLog();
  const entries = readLog(path);
  assert.equal(entries[0].prev_hash, "0".repeat(64));
  assert.equal(entries[1].prev_hash, entries[0].hash);
  assert.equal(entries[0].hash.length, 64);
});
