import type { Readable } from "node:stream";

export type JsonRpc = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: unknown;
};

/**
 * Read MCP stdio messages. Current MCP stdio is newline-delimited JSON.
 * Older clients used Content-Length headers; both are accepted.
 */
export async function* readMessages(stream: Readable): AsyncGenerator<JsonRpc> {
  let buffer = Buffer.alloc(0);
  for await (const chunk of stream) {
    buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
    while (true) {
      const parsed = tryParse(buffer);
      if (!parsed) {
        break;
      }
      buffer = Buffer.from(parsed.rest);
      if (parsed.message) {
        yield parsed.message;
      }
    }
  }
  const leftover = buffer.toString("utf8").trim();
  if (leftover) {
    yield JSON.parse(leftover) as JsonRpc;
  }
}

function tryParse(buffer: Buffer): { message: JsonRpc | null; rest: Buffer } | null {
  const text = buffer.toString("utf8");
  if (text.startsWith("Content-Length:") || text.startsWith("content-length:")) {
    const headerEnd = text.indexOf("\r\n\r\n");
    if (headerEnd === -1) {
      return null;
    }
    const header = text.slice(0, headerEnd);
    const match = /Content-Length:\s*(\d+)/i.exec(header);
    if (!match) {
      throw new Error("Invalid Content-Length header");
    }
    const length = Number(match[1]);
    const bodyStart = headerEnd + 4;
    const bodyBuf = buffer.subarray(bodyStart);
    if (bodyBuf.length < length) {
      return null;
    }
    const body = bodyBuf.subarray(0, length).toString("utf8");
    return {
      message: JSON.parse(body) as JsonRpc,
      rest: bodyBuf.subarray(length),
    };
  }

  const nl = buffer.indexOf(0x0a);
  if (nl === -1) {
    return null;
  }
  const line = buffer.subarray(0, nl).toString("utf8").replace(/\r$/, "").trim();
  const rest = buffer.subarray(nl + 1);
  if (!line) {
    return { message: null, rest };
  }
  return { message: JSON.parse(line) as JsonRpc, rest };
}

export function encodeMessage(message: unknown): string {
  return `${JSON.stringify(message)}\n`;
}
