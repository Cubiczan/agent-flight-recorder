import { chainHash } from "./hash.js";
import { GENESIS_HASH, LOG_VERSION, type LogEntry, type UnsignedEntry } from "./types.js";

export function sealEntry(
  unsigned: UnsignedEntry,
  index: number,
  prevHash: string,
): LogEntry {
  const body = {
    v: unsigned.v || LOG_VERSION,
    index,
    ts: unsigned.ts,
    event: unsigned.event,
    session_id: unsigned.session_id,
    tool_call_id: unsigned.tool_call_id,
    tool_name: unsigned.tool_name,
    model: unsigned.model,
    input_hash: unsigned.input_hash,
    output_hash: unsigned.output_hash,
    decision: unsigned.decision,
    rule: unsigned.rule,
    reason: unsigned.reason,
    blocked_by: unsigned.blocked_by,
    source: unsigned.source,
    prev_hash: prevHash,
  };
  const hash = chainHash(prevHash, body);
  return { ...body, hash };
}

export function entryBody(entry: LogEntry): Omit<LogEntry, "hash"> {
  const { hash: _hash, ...body } = entry;
  return body;
}

export function genesisPrevHash(): string {
  return GENESIS_HASH;
}
