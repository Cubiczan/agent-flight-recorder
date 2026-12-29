import { hashValue } from "./hash.js";
import { defaultLogPath } from "./log.js";
import { evaluatePolicy, loadPolicy } from "./policy.js";
import { asDecision, recordEvent, type RecordContext } from "./record.js";
import type { PolicyFile } from "./types.js";

interface HookPayload {
  event?: string;
  session_id?: string;
  tool_call_id?: string;
  tool_name?: string;
  tool_input?: unknown;
  tool_output?: unknown;
  decision?: string;
  blocked_by?: string;
  reason?: string;
  message?: string;
  error?: string;
}

export async function runHook(mode: "record" | "policy"): Promise<number> {
  const payload = await readStdinJson();
  const logPath = process.env.AFR_LOG || defaultLogPath();
  const policy = loadOptionalPolicy();
  const ctx: RecordContext = {
    logPath,
    sessionId: payload.session_id ?? null,
    model: process.env.AFR_MODEL ?? null,
    source: "goose-hook",
  };

  if (mode === "policy") {
    return applyPolicyHook(payload, policy, ctx);
  }
  recordHookEvent(payload, ctx);
  return 0;
}

function applyPolicyHook(
  payload: HookPayload,
  policy: PolicyFile | null,
  ctx: RecordContext,
): number {
  const toolName = payload.tool_name ?? "";
  const verdict = evaluatePolicy(policy, toolName, payload.tool_input ?? {});
  recordEvent(ctx, {
    event: "policy_decision",
    tool_call_id: payload.tool_call_id ?? null,
    tool_name: toolName || null,
    input_hash: hashValue(payload.tool_input ?? null),
    decision: verdict.decision,
    rule: verdict.rule,
    reason: verdict.reason,
    blocked_by: verdict.decision === "deny" ? "agent-flight-recorder" : null,
  });
  if (verdict.decision === "deny") {
    process.stdout.write(
      JSON.stringify({
        decision: "block",
        reason: verdict.reason,
      }),
    );
  }
  return 0;
}

function recordHookEvent(payload: HookPayload, ctx: RecordContext): void {
  const event = payload.event ?? "unknown";
  const decision =
    asDecision(payload.decision) ??
    (event === "PreToolUseResult" ? asDecision(payload.decision) : null);
  recordEvent(ctx, {
    event,
    session_id: payload.session_id ?? ctx.sessionId,
    tool_call_id: payload.tool_call_id ?? null,
    tool_name: payload.tool_name ?? null,
    input_hash: payload.tool_input === undefined ? null : hashValue(payload.tool_input),
    output_hash:
      payload.tool_output === undefined
        ? payload.message === undefined
          ? null
          : hashValue(payload.message)
        : hashValue(payload.tool_output),
    decision,
    reason: payload.reason ?? payload.error ?? null,
    blocked_by: payload.blocked_by ?? null,
  });
}

function loadOptionalPolicy(): PolicyFile | null {
  const path = process.env.AFR_POLICY;
  if (!path) {
    return null;
  }
  return loadPolicy(path);
}

async function readStdinJson(): Promise<HookPayload> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) {
    return {};
  }
  return JSON.parse(text) as HookPayload;
}
