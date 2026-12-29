import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { readLog } from "../dist/log.js";
import { verifyLogFile } from "../dist/verify.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cli = join(root, "dist", "cli.js");
const server = join(root, "dist", "demo-server.js");
const policy = join(root, "examples", "demo-policy.yaml");

function encode(message) {
  return `${JSON.stringify(message)}\n`;
}

async function runSession(logPath) {
  const child = spawn(
    process.execPath,
    [cli, "record", "--policy", policy, "--log", logPath, "--model", "demo-model", "--", process.execPath, server],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  const replies = [];
  let buf = "";
  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) replies.push(JSON.parse(line));
    }
  });

  const waitFor = async (id) => {
    const start = Date.now();
    while (Date.now() - start < 5000) {
      const found = replies.find((item) => item.id === id);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 15));
    }
    throw new Error(`timeout waiting for id ${id}`);
  };

  child.stdin.write(
    encode({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test" } },
    }),
  );
  await waitFor(1);
  child.stdin.write(encode({ jsonrpc: "2.0", method: "notifications/initialized" }));
  child.stdin.write(
    encode({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "echo", arguments: { text: "hello" } },
    }),
  );
  const echo = await waitFor(2);
  child.stdin.write(
    encode({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "delete_all", arguments: {} },
    }),
  );
  const denied = await waitFor(3);
  child.stdin.end();
  await new Promise((resolve) => child.on("exit", resolve));
  return { echo, denied };
}

test("proxy records allow and deny, and the log verifies", async () => {
  const dir = mkdtempSync(join(tmpdir(), "afr-proxy-"));
  const logPath = join(dir, "session.jsonl");
  const { echo, denied } = await runSession(logPath);
  assert.equal(echo.result.isError, false);
  assert.equal(denied.result.isError, true);
  assert.match(denied.result.content[0].text, /Denied by Agent Flight Recorder/);

  const entries = readLog(logPath);
  const denyCall = entries.find((e) => e.event === "tool_call" && e.tool_name === "delete_all");
  assert.ok(denyCall);
  assert.equal(denyCall.decision, "deny");
  assert.equal(denyCall.model, "demo-model");
  const allowCall = entries.find((e) => e.event === "tool_call" && e.tool_name === "echo");
  assert.ok(allowCall);
  assert.equal(allowCall.decision, "allow");
  assert.match(allowCall.input_hash, /^sha256:/);
  assert.match(allowCall.output_hash, /^sha256:/);

  const verified = verifyLogFile(logPath);
  assert.equal(verified.ok, true);
});
