import { existsSync, readFileSync } from "node:fs";
import { chainHash } from "./hash.js";
import { genesisPrevHash } from "./chain.js";
import { checkpointPath } from "./log.js";
import type { LogEntry, VerifyResult } from "./types.js";

export function verifyLogFile(path: string): VerifyResult {
  const text = readFileSync(path, "utf8");
  const chain = verifyLogText(text);
  if (!chain.ok) {
    return chain;
  }
  const headFile = checkpointPath(path);
  if (!existsSync(headFile)) {
    return chain;
  }
  try {
    const checkpoint = JSON.parse(readFileSync(headFile, "utf8")) as {
      entries?: number;
      head?: string;
    };
    if (checkpoint.entries !== chain.entries || checkpoint.head !== chain.head) {
      return {
        ok: false,
        entries: chain.entries,
        index: chain.entries > 0 ? chain.entries - 1 : 0,
        line: null,
        reason: `checkpoint mismatch: log has ${chain.entries} entries ending at ${chain.head}, checkpoint records ${String(checkpoint.entries)} entries ending at ${String(checkpoint.head)}`,
      };
    }
  } catch {
    return {
      ok: false,
      entries: chain.entries,
      index: null,
      line: null,
      reason: "checkpoint file is unreadable",
    };
  }
  return chain;
}

export function verifyLogText(text: string): VerifyResult {
  const rawLines = text.split(/\n/);
  let expectedPrev = genesisPrevHash();
  let expectedIndex = 0;
  let seen = 0;
  let lastHash = expectedPrev;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const lineNo = i + 1;
    if (!line.trim()) {
      continue;
    }
    let entry: LogEntry;
    try {
      entry = JSON.parse(line) as LogEntry;
    } catch {
      return fail(seen, expectedIndex, lineNo, "entry is not valid JSON");
    }
    if (typeof entry !== "object" || entry === null) {
      return fail(seen, expectedIndex, lineNo, "entry is not an object");
    }
    if (entry.index !== expectedIndex) {
      return fail(
        seen,
        typeof entry.index === "number" ? entry.index : expectedIndex,
        lineNo,
        `expected index ${expectedIndex}, found ${String(entry.index)}`,
      );
    }
    if (entry.prev_hash !== expectedPrev) {
      return fail(seen, entry.index, lineNo, "prev_hash does not match the previous entry hash");
    }
    if (typeof entry.hash !== "string" || !/^[0-9a-f]{64}$/.test(entry.hash)) {
      return fail(seen, entry.index, lineNo, "hash is missing or not a SHA-256 hex digest");
    }
    const { hash, ...body } = entry;
    const recomputed = chainHash(entry.prev_hash, body);
    if (recomputed !== hash) {
      return fail(seen, entry.index, lineNo, "hash does not match the entry contents");
    }
    expectedPrev = hash;
    lastHash = hash;
    expectedIndex += 1;
    seen += 1;
  }

  return { ok: true, entries: seen, head: lastHash };
}

function fail(
  entries: number,
  index: number | null,
  line: number | null,
  reason: string,
): VerifyResult {
  return { ok: false, entries, index, line, reason };
}

export function formatVerify(result: VerifyResult): string {
  if (result.ok) {
    return `PASS ${result.entries} entries, head ${result.head}`;
  }
  const where =
    result.index !== null
      ? `entry ${result.index}`
      : result.line !== null
        ? `line ${result.line}`
        : "log";
  return `FAIL ${where}: ${result.reason}`;
}
