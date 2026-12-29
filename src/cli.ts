#!/usr/bin/env node
import { defaultLogPath, readLog } from "./log.js";
import { loadPolicy } from "./policy.js";
import { runProxy } from "./proxy.js";
import { runDemo } from "./demo.js";
import { runHook } from "./hook.js";
import { formatVerify, verifyLogFile } from "./verify.js";

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const command = argv[0];

  if (!command || command === "-h" || command === "--help") {
    printHelp();
    return;
  }

  if (command === "verify") {
    const logPath = argv[1];
    if (!logPath) {
      fail("usage: afr verify <log>");
    }
    const result = verifyLogFile(logPath);
    process.stdout.write(`${formatVerify(result)}\n`);
    process.exit(result.ok ? 0 : 1);
  }

  if (command === "show") {
    const logPath = argv[1];
    if (!logPath) {
      fail("usage: afr show <log>");
    }
    for (const entry of readLog(logPath)) {
      process.stdout.write(
        [
          String(entry.index).padStart(3, " "),
          entry.ts,
          entry.event,
          entry.tool_name ?? "-",
          entry.decision ?? "-",
          entry.rule ?? "-",
          entry.reason ?? "",
        ].join("  ") + "\n",
      );
    }
    return;
  }

  if (command === "demo") {
    const code = await runDemo();
    process.exit(code);
  }

  if (command === "hook") {
    const mode = argv[1] === "policy" ? "policy" : "record";
    const code = await runHook(mode);
    process.exit(code);
  }

  if (command === "record" || command === "proxy") {
    const parsed = parseRecordArgs(argv.slice(1));
    const policy = parsed.policyPath ? loadPolicy(parsed.policyPath) : null;
    const code = await runProxy({
      command: parsed.command,
      args: parsed.args,
      policy,
      logPath: parsed.logPath,
      model: parsed.model,
    });
    process.exit(code);
  }

  fail(`unknown command: ${command}`);
}

function parseRecordArgs(argv: string[]): {
  policyPath: string | null;
  logPath: string;
  model: string | null;
  command: string;
  args: string[];
} {
  let policyPath: string | null = process.env.AFR_POLICY ?? null;
  let logPath = defaultLogPath();
  let model: string | null = process.env.AFR_MODEL ?? null;
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      rest.push(...argv.slice(i + 1));
      break;
    }
    if (arg === "--policy") {
      policyPath = argv[++i];
      continue;
    }
    if (arg === "--log") {
      logPath = argv[++i];
      continue;
    }
    if (arg === "--model") {
      model = argv[++i];
      continue;
    }
    rest.push(arg);
  }
  if (rest.length === 0) {
    fail("usage: afr record [--policy file] [--log file] [--model name] -- <mcp-server> [args...]");
  }
  return { policyPath, logPath, model, command: rest[0], args: rest.slice(1) };
}

function printHelp(): void {
  process.stdout.write(`Agent Flight Recorder (early prototype)

Usage:
  afr record [--policy file] [--log file] [--model name] -- <mcp-server> [args...]
  afr proxy  ...same as record...
  afr verify <log>
  afr show <log>
  afr demo
  afr hook [record|policy]

Environment:
  AFR_LOG      default log path
  AFR_POLICY   default policy file
  AFR_MODEL    model name to store on each entry (MCP does not carry the model)
`);
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

main().catch((err) => {
  process.stderr.write(`${(err as Error).stack ?? err}\n`);
  process.exit(1);
});
