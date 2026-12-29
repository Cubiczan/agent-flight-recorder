# Agent Flight Recorder

Local, tamper-evident flight recorder for [goose](https://github.com/aaif-goose/goose) and other MCP agents.

**Status: early prototype (v0.1.0).** This is a working grant prototype, not a production auditor. It records tool calls and policy decisions on the local machine, then lets you check whether that log was edited afterwards.

Author: Sam Desigan  
License: Apache-2.0

## What it does

- Sits between an MCP client and an MCP server (`afr record` / `afr proxy`).
- Appends every policy decision and tool call to a hash-chained JSONL log: tool name, input/output hashes, model (when supplied), timestamp, allow/deny, and the matching rule.
- Enforces a small YAML or JSON policy file (deny a tool by name or pattern).
- Verifies the chain with `afr verify`. An untouched log prints `PASS`. Editing one entry prints `FAIL` and names the broken entry.
- Optionally records goose lifecycle hooks through an Open Plugins plugin, so built-in goose tools can be logged as well as proxied MCP tools.

By default the log stores SHA-256 hashes of inputs and outputs, not the raw payloads.

## What a hash chain proves

A hash chain shows that a stored log was changed after it was written: edits, middle deletions, and reordering break the chain. Each log also writes a `.head` checkpoint with the entry count and final hash, so truncating the file fails verification while that checkpoint remains.

A hash chain does **not** stop someone who controls the machine from rewriting the whole log and its checkpoint. Signed, externally anchored checkpoints are the stronger guarantee and are on the roadmap.

## Quick start

Requires Node.js 20 or newer.

```bash
git clone https://github.com/Cubiczan/agent-flight-recorder.git
cd agent-flight-recorder
npm install
npm run build
npm test
npm run demo
```

`npm run demo` starts a tiny MCP server behind the recorder, allows `echo`, denies `delete_all`, verifies the log (`PASS`), edits one entry, and verifies again (`FAIL`).

Equivalent Make targets: `make test`, `make demo`.

## CLI

```text
afr record [--policy file] [--log file] [--model name] -- <mcp-server> [args...]
afr proxy   ...same as record...
afr verify <log>
afr show <log>
afr demo
afr hook [record|policy]
```

Environment variables:

| Variable | Purpose |
| --- | --- |
| `AFR_LOG` | Default log path. Otherwise `~/.local/share/agent-flight-recorder/session.jsonl`. |
| `AFR_POLICY` | Default policy file. |
| `AFR_MODEL` | Model name stored on each entry. MCP tool calls do not carry the model name. |

Example policy: [`examples/policy.yaml`](examples/policy.yaml).

## Use with goose as an MCP extension

goose extensions are MCP servers. Documented configuration lives in the [goose extensions guide](https://goose-docs.ai/docs/getting-started/using-extensions/) and [config file guide](https://goose-docs.ai/docs/guides/config-files/). These instructions were checked against goose **v1.64.0** (latest release as of 17 Dec 2026) and the current goose docs.

The recorder is a stdio MCP proxy. Point goose at `afr record`, and put the real MCP server after `--`.

Build this repo first so `afr` is on `PATH` (`npm install && npm run build && npm link`), or call `node /absolute/path/to/agent-flight-recorder/dist/cli.js`.

### One session

```bash
goose session --with-extension "filesystem:node /absolute/path/to/agent-flight-recorder/dist/cli.js record --policy /absolute/path/to/agent-flight-recorder/examples/policy.yaml --log $HOME/.local/share/agent-flight-recorder/goose.jsonl -- npx -y @modelcontextprotocol/server-filesystem /tmp"
```

`--with-extension` accepts `[name:]command args...`. The optional `filesystem:` prefix is the extension name goose documents for stdio servers.

### Persistent config

Edit `~/.config/goose/config.yaml` (Windows: `%APPDATA%\Block\goose\config\config.yaml`). goose documents these stdio keys: `type`, `name`, `cmd`, `args`, `enabled`, `envs`, `env_keys`, `timeout`.

```yaml
extensions:
  filesystem-recorded:
    type: stdio
    name: filesystem-recorded
    enabled: true
    cmd: node
    args:
      - /absolute/path/to/agent-flight-recorder/dist/cli.js
      - record
      - --policy
      - /absolute/path/to/agent-flight-recorder/examples/policy.yaml
      - --log
      - /home/you/.local/share/agent-flight-recorder/goose.jsonl
      - --
      - npx
      - -y
      - "@modelcontextprotocol/server-filesystem"
      - /tmp
    timeout: 300
```

You can also add a command-line extension with `goose configure` → Add Extension → Command-Line Extension, using the same `node ... record ... -- npx ...` command.

Then:

```bash
afr verify ~/.local/share/agent-flight-recorder/goose.jsonl
afr show ~/.local/share/agent-flight-recorder/goose.jsonl
```

### Honest limits of the MCP proxy

- The proxy only sees tools on the MCP server it wraps. goose built-in tools such as `developer` shell are not MCP traffic to that wrapper.
- MCP does not send the model name. Pass `--model` or set `AFR_MODEL` if you want that field filled in.
- This prototype has been exercised with the included demo MCP server and automated tests. It has not been certified against every third-party MCP server.

## Optional goose plugin (hooks)

goose also supports Open Plugins with lifecycle hooks. Docs: [Plugins](https://goose-docs.ai/docs/guides/context-engineering/plugins/) and [Hooks](https://goose-docs.ai/docs/guides/context-engineering/hooks/).

This repository is itself an Open Plugin (`plugin.json`, `hooks/hooks.json`). After `afr` is on `PATH`:

```bash
goose plugin install https://github.com/Cubiczan/agent-flight-recorder.git
```

Or copy the plugin files into `~/.agents/plugins/agent-flight-recorder/`.

Set `AFR_POLICY` to a policy file before starting goose if you want the `PreToolUse` hook to deny tools. The policy hook prints `{"decision":"block","reason":"..."}` on stdout when it denies a call, which is the goose blocking signal. It sets `on_failure: block` so a broken policy hook fails closed.

The plugin records `SessionStart`, `UserPromptSubmit`, `PreToolUse` policy decisions, `PreToolUseResult`, `PostToolUse`, `PostToolUseFailure`, and `SessionEnd`. goose documents `tool_call_id`, and on `PreToolUseResult` the fields `decision`, `blocked_by`, and `reason`.

The plugin and the MCP proxy write the same log format. Use one log path if you want a single timeline.

This prototype has **not** been run end-to-end against a live goose binary in the environment that built it. The hook payloads and config keys above are taken from goose's published docs, not invented.

## Architecture

```text
MCP client (goose or other)
        │ stdio JSON-RPC
        ▼
afr record / proxy ── policy.yaml ── deny or forward
        │
        ├── hash-chained JSONL log + .head checkpoint
        └── afr verify / afr show

goose hooks (optional plugin)
        │ JSON on stdin
        ▼
afr hook ── same log format
```

Log format v0.1, one JSON object per line:

`v`, `index`, `ts`, `event`, `session_id`, `tool_call_id`, `tool_name`, `model`, `input_hash`, `output_hash`, `decision`, `rule`, `reason`, `blocked_by`, `source`, `prev_hash`, `hash`

`hash = SHA-256(prev_hash + "\\n" + canonical_json(entry without hash))`. The first `prev_hash` is 64 zero hex digits. Canonical JSON sorts object keys.

## Roadmap

- Ed25519-signed checkpoints, optional DSSE / in-toto envelopes
- OpenTelemetry export (OTLP). The local JSONL file stays the source of truth
- Sandbox replay of a recorded session
- Stronger truncate / rewrite detection through external anchoring
- Interoperability tests with goose and other MCP clients

## Development

```bash
npm install
npm test
npm run demo
```

CI runs the same tests and demo on GitHub Actions.

## License

Apache-2.0. See [LICENSE](LICENSE).
