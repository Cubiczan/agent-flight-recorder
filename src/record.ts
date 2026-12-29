import { hashValue } from "./hash.js";
import { appendEntry } from "./log.js";
import type { Decision, UnsignedEntry } from "./types.js";
import { LOG_VERSION } from "./types.js";

export interface RecordContext {
  logPath: string;
  sessionId: string | null;
  model: string | null;
  source: string;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function recordEvent(
  ctx: RecordContext,
  partial: Partial<UnsignedEntry> & { event: string },
): void {
  const unsigned: UnsignedEntry = {
    v: LOG_VERSION,
    ts: partial.ts ?? nowIso(),
    event: partial.event,
    session_id: partial.session_id ?? ctx.sessionId,
    tool_call_id: partial.tool_call_id ?? null,
    tool_name: partial.tool_name ?? null,
    model: partial.model ?? ctx.model,
    input_hash: partial.input_hash ?? null,
    output_hash: partial.output_hash ?? null,
    decision: partial.decision ?? null,
    rule: partial.rule ?? null,
    reason: partial.reason ?? null,
    blocked_by: partial.blocked_by ?? null,
    source: partial.source ?? ctx.source,
  };
  appendEntry(ctx.logPath, unsigned);
}

export function hashesForCall(input: unknown, output: unknown): {
  input_hash: string;
  output_hash: string | null;
} {
  return {
    input_hash: hashValue(input ?? null),
    output_hash: output === undefined ? null : hashValue(output),
  };
}

export function asDecision(value: unknown): Decision | null {
  return value === "allow" || value === "deny" ? value : null;
}
