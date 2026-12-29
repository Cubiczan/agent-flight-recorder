export const LOG_VERSION = "0.1";
export const GENESIS_HASH = "0".repeat(64);

export type Decision = "allow" | "deny";

export interface LogEntry {
  v: string;
  index: number;
  ts: string;
  event: string;
  session_id: string | null;
  tool_call_id: string | null;
  tool_name: string | null;
  model: string | null;
  input_hash: string | null;
  output_hash: string | null;
  decision: Decision | null;
  rule: string | null;
  reason: string | null;
  blocked_by: string | null;
  source: string;
  prev_hash: string;
  hash: string;
}

export type UnsignedEntry = Omit<LogEntry, "index" | "prev_hash" | "hash">;

export interface PolicyRule {
  id: string;
  action: Decision;
  tools?: string[];
  tool_pattern?: string;
  input_pattern?: string;
  reason?: string;
}

export interface PolicyFile {
  version?: number;
  default?: Decision;
  rules: PolicyRule[];
}

export interface PolicyDecision {
  decision: Decision;
  rule: string;
  reason: string;
}

export interface VerifySuccess {
  ok: true;
  entries: number;
  head: string;
}

export interface VerifyFailure {
  ok: false;
  entries: number;
  index: number | null;
  line: number | null;
  reason: string;
}

export type VerifyResult = VerifySuccess | VerifyFailure;
