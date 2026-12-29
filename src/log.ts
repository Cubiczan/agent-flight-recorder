import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { sealEntry, genesisPrevHash } from "./chain.js";
import type { LogEntry, UnsignedEntry } from "./types.js";

const LOCK_RETRIES = 50;
const LOCK_WAIT_MS = 20;

export function defaultLogPath(): string {
  if (process.env.AFR_LOG) {
    return process.env.AFR_LOG;
  }
  const home = process.env.HOME || process.env.USERPROFILE || ".";
  return `${home}/.local/share/agent-flight-recorder/session.jsonl`;
}

export function readLog(path: string): LogEntry[] {
  if (!existsSync(path)) {
    return [];
  }
  const text = readFileSync(path, "utf8");
  const entries: LogEntry[] = [];
  for (const line of text.split(/\n/)) {
    if (!line.trim()) {
      continue;
    }
    entries.push(JSON.parse(line) as LogEntry);
  }
  return entries;
}

export function appendEntry(path: string, unsigned: UnsignedEntry): LogEntry {
  mkdirSync(dirname(path), { recursive: true });
  return withLock(path, () => {
    const existing = existsSync(path) ? readFileSync(path, "utf8") : "";
    const lines = existing.split(/\n/).filter((line) => line.trim());
    let prevHash = genesisPrevHash();
    let index = 0;
    if (lines.length > 0) {
      const last = JSON.parse(lines[lines.length - 1]) as LogEntry;
      prevHash = last.hash;
      index = last.index + 1;
    }
    const sealed = sealEntry(unsigned, index, prevHash);
    const fd = openSync(path, "a");
    try {
      writeSync(fd, `${JSON.stringify(sealed)}\n`);
    } finally {
      closeSync(fd);
    }
    writeCheckpoint(path, sealed.index + 1, sealed.hash);
    return sealed;
  });
}

export function checkpointPath(logPath: string): string {
  return `${logPath}.head`;
}

export function writeCheckpoint(logPath: string, entries: number, head: string): void {
  writeFileSync(checkpointPath(logPath), `${JSON.stringify({ entries, head })}\n`);
}

function withLock<T>(logPath: string, fn: () => T): T {
  const lockPath = `${logPath}.lock`;
  let fd: number | undefined;
  for (let i = 0; i < LOCK_RETRIES; i++) {
    try {
      fd = openSync(lockPath, "wx");
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") {
        throw err;
      }
      sleep(LOCK_WAIT_MS);
    }
  }
  if (fd === undefined) {
    throw new Error(`Could not acquire log lock ${lockPath}`);
  }
  try {
    return fn();
  } finally {
    closeSync(fd);
    try {
      unlinkSync(lockPath);
    } catch {
      // Best-effort unlock.
    }
  }
}

function sleep(ms: number): void {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // Busy wait keeps the prototype free of extra async lock machinery.
  }
}
