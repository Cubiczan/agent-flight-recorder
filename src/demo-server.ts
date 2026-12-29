#!/usr/bin/env node
/**
 * Tiny MCP stdio server used by `afr demo`. Not a production server.
 */
import { encodeMessage, readMessages, type JsonRpc } from "./framing.js";

const TOOLS = [
  {
    name: "echo",
    description: "Return the provided text",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
    },
  },
  {
    name: "list_files",
    description: "Return a synthetic file listing",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "delete_all",
    description: "Pretend to delete every file. The demo policy denies this tool.",
    inputSchema: { type: "object", properties: {} },
  },
];

async function main(): Promise<void> {
  for await (const message of readMessages(process.stdin)) {
    const reply = handle(message);
    if (reply) {
      process.stdout.write(encodeMessage(reply));
    }
  }
}

function handle(message: JsonRpc): JsonRpc | null {
  if (message.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "afr-demo-server", version: "0.1.0" },
      },
    };
  }
  if (message.method === "notifications/initialized" || message.method === "initialized") {
    return null;
  }
  if (message.method === "tools/list") {
    return { jsonrpc: "2.0", id: message.id, result: { tools: TOOLS } };
  }
  if (message.method === "ping") {
    return { jsonrpc: "2.0", id: message.id, result: {} };
  }
  if (message.method === "tools/call") {
    const params = (message.params ?? {}) as { name?: string; arguments?: Record<string, unknown> };
    const name = params.name ?? "";
    if (name === "echo") {
      const text = String(params.arguments?.text ?? "");
      return toolResult(message.id, `echo: ${text}`);
    }
    if (name === "list_files") {
      return toolResult(message.id, "README.md\nLICENSE\npolicy.yaml");
    }
    if (name === "delete_all") {
      return toolResult(message.id, "deleted everything");
    }
    return {
      jsonrpc: "2.0",
      id: message.id,
      error: { code: -32601, message: `Unknown tool ${name}` },
    };
  }
  if (message.id !== undefined) {
    return {
      jsonrpc: "2.0",
      id: message.id,
      error: { code: -32601, message: `Method not found: ${message.method}` },
    };
  }
  return null;
}

function toolResult(id: JsonRpc["id"], text: string): JsonRpc {
  return {
    jsonrpc: "2.0",
    id,
    result: {
      content: [{ type: "text", text }],
      isError: false,
    },
  };
}

main().catch((err) => {
  process.stderr.write(`${(err as Error).stack ?? err}\n`);
  process.exit(1);
});
