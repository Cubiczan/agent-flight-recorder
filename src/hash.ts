import { createHash } from "node:crypto";
import { canonicalize } from "./canonical.js";

export function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function hashValue(value: unknown): string {
  return `sha256:${sha256Hex(canonicalize(value ?? null))}`;
}

export function chainHash(prevHash: string, entryWithoutHash: unknown): string {
  return sha256Hex(`${prevHash}\n${canonicalize(entryWithoutHash)}`);
}
