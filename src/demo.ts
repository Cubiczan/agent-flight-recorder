import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeMessage, readMessages, type JsonRpc } from "./framing.js";
import { readLog } from "./log.js";
import { formatVerify, verifyLogFile } from "./verify.js";

const here = dirname(fileURLToPath(import.meta.url));

export async function runDemo(): Promise<number> {
  const work = mkdtempSync(join(tmpdir(), "afr-demo-"));
  const logPath = join(work, "demo.jsonl");
  const policyPath = join(here, "..", "examples", "demo-policy.yaml");
  const cliPath = join(here, "cli.js");
  const serverPath = join(here, "demo-server.js");

  process.stdout.write("Agent Flight Recorder demo\n");
  process.stdout.write(`workdir: ${work}\n\n`);

  const proxy = spawn(
    process.execPath,
    [cliPath, "record", "--policy", policyPath, "--log", logPath, "--", process.execPath, serverPath],
    { stdio: ["pipe", "pipe", "pipe"] },
  );

  const replies: JsonRpc[] = [];
  const reader = (async () => {
    for await (const message of readMessages(proxy.stdout!)) {
      replies.push(message);
    }
  })();

  proxy.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8");
    if (text.trim()) {
      process.stderr.write(text);
    }
  });

  const send = (message: unknown) => {
    proxy.stdin!.write(encodeMessage(message));
  };

  send({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "afr-demo-client", version: "0.1.0" },
    },
  });
  await waitFor(replies, 1);
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  await waitFor(replies, 2);

  process.stdout.write("1. Allowed tool call: echo\n");
  send({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "echo", arguments: { text: "hello from the flight recorder" } },
  });
  const echoReply = await waitFor(replies, 3);
  process.stdout.write(`   result: ${summarize(echoReply)}\n`);

  process.stdout.write("2. Denied tool call: delete_all\n");
  send({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "delete_all", arguments: {} },
  });
  const denyReply = await waitFor(replies, 4);
  process.stdout.write(`   result: ${summarize(denyReply)}\n\n`);

  proxy.stdin!.end();
  await reader;
  await onceExit(proxy);

  process.stdout.write("3. Recorded log\n");
  for (const entry of readLog(logPath)) {
    const bits = [
      `#${entry.index}`,
      entry.event,
      entry.tool_name ?? "-",
      entry.decision ?? "-",
      entry.rule ?? "-",
    ];
    process.stdout.write(`   ${bits.join("  ")}\n`);
  }
  process.stdout.write("\n");

  const denied = readLog(logPath).find(
    (entry) => entry.event === "tool_call" && entry.tool_name === "delete_all",
  );
  if (!denied || denied.decision !== "deny") {
    process.stderr.write("demo failed: denied tool call was not recorded\n");
    return 1;
  }
  process.stdout.write("   denied tool call is present in the log (decision=deny)\n\n");

  process.stdout.write("4. Verify untouched log\n");
  const pass = verifyLogFile(logPath);
  process.stdout.write(`   ${formatVerify(pass)}\n\n`);
  if (!pass.ok) {
    return 1;
  }

  const tamperedPath = join(work, "demo-tampered.jsonl");
  copyFileSync(logPath, tamperedPath);
  tamperOneEntry(tamperedPath);
  process.stdout.write("5. Tamper: edit one recorded decision from deny to allow\n");
  process.stdout.write("6. Verify tampered log\n");
  const fail = verifyLogFile(tamperedPath);
  process.stdout.write(`   ${formatVerify(fail)}\n`);
  if (fail.ok) {
    process.stderr.write("demo failed: verifier did not catch the edit\n");
    return 1;
  }

  process.stdout.write("\nDemo complete: PASS on the original log, FAIL after one edit.\n");
  return 0;
}

function tamperOneEntry(path: string): void {
  const lines = readFileSync(path, "utf8").split(/\n/);
  const idx = lines.findIndex(
    (line) =>
      line.includes('"event":"tool_call"') &&
      line.includes('"tool_name":"delete_all"') &&
      line.includes('"decision":"deny"'),
  );
  if (idx === -1) {
    throw new Error("could not find deny entry to tamper");
  }
  const entry = JSON.parse(lines[idx]) as { decision: string };
  entry.decision = "allow";
  lines[idx] = JSON.stringify(entry);
  writeFileSync(path, lines.join("\n"));
}

function summarize(message: JsonRpc | undefined): string {
  if (!message) {
    return "(no reply)";
  }
  const result = message.result as { content?: Array<{ text?: string }>; isError?: boolean } | undefined;
  const text = result?.content?.[0]?.text ?? JSON.stringify(message.error ?? message.result);
  return `${result?.isError ? "error: " : ""}${text}`;
}

async function waitFor(replies: JsonRpc[], id: number, timeoutMs = 5000): Promise<JsonRpc> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = replies.find((item) => item.id === id);
    if (found) {
      return found;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`timed out waiting for JSON-RPC id ${id}`);
}

function onceExit(child: ReturnType<typeof spawn>): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null) {
      resolve();
      return;
    }
    child.on("exit", () => resolve());
  });
}
