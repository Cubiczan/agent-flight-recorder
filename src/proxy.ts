import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { evaluatePolicy } from "./policy.js";
import { hashesForCall, recordEvent, type RecordContext } from "./record.js";
import { encodeMessage, readMessages, type JsonRpc } from "./framing.js";
import type { PolicyFile } from "./types.js";

export interface ProxyOptions {
  command: string;
  args: string[];
  policy: PolicyFile | null;
  logPath: string;
  model: string | null;
  sessionId?: string;
}

interface PendingCall {
  toolName: string;
  toolInput: unknown;
  toolCallId: string;
  rule: string;
  reason: string;
}

export async function runProxy(options: ProxyOptions): Promise<number> {
  const sessionId = options.sessionId ?? randomUUID();
  const ctx: RecordContext = {
    logPath: options.logPath,
    sessionId,
    model: options.model,
    source: "mcp-proxy",
  };

  const child = spawn(options.command, options.args, {
    stdio: ["pipe", "pipe", "pipe"],
    env: process.env,
  });

  recordEvent(ctx, {
    event: "session_start",
    reason: `proxy ${options.command} ${options.args.join(" ")}`.trim(),
  });

  const pending = new Map<string, PendingCall>();
  let shuttingDown = false;

  child.stderr?.on("data", (chunk: Buffer) => {
    process.stderr.write(chunk);
  });

  const clientDone = pumpClient(child, options, ctx, pending);
  const serverDone = pumpServer(child, ctx, pending);

  const exitCode: number = await new Promise((resolve) => {
    child.on("exit", (code, signal) => {
      resolve(code ?? (signal ? 1 : 0));
    });
    child.on("error", (err) => {
      process.stderr.write(`afr: failed to start upstream server: ${err.message}\n`);
      resolve(1);
    });
    process.stdin.on("end", () => {
      child.stdin?.end();
    });
  });

  shuttingDown = true;
  await Promise.race([
    Promise.allSettled([clientDone, serverDone]),
    new Promise((r) => setTimeout(r, 250)),
  ]);
  void shuttingDown;

  recordEvent(ctx, { event: "session_end" });
  return exitCode;
}

async function pumpClient(
  child: ChildProcess,
  options: ProxyOptions,
  ctx: RecordContext,
  pending: Map<string, PendingCall>,
): Promise<void> {
  try {
    for await (const message of readMessages(process.stdin)) {
      if (message.method === "tools/call") {
        await handleToolCall(child, options, ctx, pending, message);
        continue;
      }
      if (message.method === "initialize") {
        const params = (message.params ?? {}) as Record<string, unknown>;
        const clientInfo = params.clientInfo as { name?: string } | undefined;
        recordEvent(ctx, {
          event: "initialize",
          reason: clientInfo?.name ? `client ${clientInfo.name}` : "initialize",
        });
      }
      child.stdin?.write(encodeMessage(message));
    }
  } catch (err) {
    process.stderr.write(`afr: client stream error: ${(err as Error).message}\n`);
  } finally {
    child.stdin?.end();
  }
}

async function handleToolCall(
  child: ChildProcess,
  options: ProxyOptions,
  ctx: RecordContext,
  pending: Map<string, PendingCall>,
  message: JsonRpc,
): Promise<void> {
  const params = (message.params ?? {}) as Record<string, unknown>;
  const toolName = String(params.name ?? "");
  const toolInput = params.arguments ?? {};
  const toolCallId =
    typeof params._meta === "object" &&
    params._meta &&
    typeof (params._meta as Record<string, unknown>).tool_call_id === "string"
      ? String((params._meta as Record<string, unknown>).tool_call_id)
      : message.id !== undefined && message.id !== null
        ? String(message.id)
        : randomUUID();

  const verdict = evaluatePolicy(options.policy, toolName, toolInput);
  recordEvent(ctx, {
    event: "policy_decision",
    tool_call_id: toolCallId,
    tool_name: toolName,
    input_hash: hashesForCall(toolInput, undefined).input_hash,
    decision: verdict.decision,
    rule: verdict.rule,
    reason: verdict.reason,
    blocked_by: verdict.decision === "deny" ? "agent-flight-recorder" : null,
  });

  if (verdict.decision === "deny") {
    const result = {
      content: [
        {
          type: "text",
          text: `Denied by Agent Flight Recorder policy (${verdict.rule}): ${verdict.reason}`,
        },
      ],
      isError: true,
    };
    recordEvent(ctx, {
      event: "tool_call",
      tool_call_id: toolCallId,
      tool_name: toolName,
      ...hashesForCall(toolInput, result),
      decision: "deny",
      rule: verdict.rule,
      reason: verdict.reason,
      blocked_by: "agent-flight-recorder",
    });
    if (message.id !== undefined) {
      process.stdout.write(
        encodeMessage({
          jsonrpc: "2.0",
          id: message.id,
          result,
        }),
      );
    }
    return;
  }

  if (message.id !== undefined && message.id !== null) {
    pending.set(String(message.id), {
      toolName,
      toolInput,
      toolCallId,
      rule: verdict.rule,
      reason: verdict.reason,
    });
  }
  child.stdin?.write(encodeMessage(message));
}

async function pumpServer(
  child: ChildProcess,
  ctx: RecordContext,
  pending: Map<string, PendingCall>,
): Promise<void> {
  if (!child.stdout) {
    return;
  }
  try {
    for await (const message of readMessages(child.stdout)) {
      if (message.id !== undefined && message.id !== null) {
        const key = String(message.id);
        const call = pending.get(key);
        if (call) {
          pending.delete(key);
          const output = message.result ?? message.error ?? null;
          recordEvent(ctx, {
            event: "tool_call",
            tool_call_id: call.toolCallId,
            tool_name: call.toolName,
            ...hashesForCall(call.toolInput, output),
            decision: "allow",
            rule: call.rule,
            reason: call.reason,
          });
        }
      }
      process.stdout.write(encodeMessage(message));
    }
  } catch (err) {
    process.stderr.write(`afr: server stream error: ${(err as Error).message}\n`);
  }
}
