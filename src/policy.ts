import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { parse as parseYaml } from "yaml";
import type { PolicyDecision, PolicyFile, PolicyRule } from "./types.js";

export function loadPolicy(path: string): PolicyFile {
  const raw = readFileSync(path, "utf8");
  const parsed = extname(path).toLowerCase() === ".json" ? JSON.parse(raw) : parseYaml(raw);
  return normalizePolicy(parsed);
}

export function normalizePolicy(value: unknown): PolicyFile {
  if (!value || typeof value !== "object") {
    throw new Error("Policy file must be an object");
  }
  const obj = value as Record<string, unknown>;
  const rulesIn = Array.isArray(obj.rules) ? obj.rules : [];
  const rules: PolicyRule[] = rulesIn.map((rule, i) => {
    if (!rule || typeof rule !== "object") {
      throw new Error(`Policy rule ${i} must be an object`);
    }
    const r = rule as Record<string, unknown>;
    const action = r.action === "deny" ? "deny" : r.action === "allow" ? "allow" : null;
    if (!action) {
      throw new Error(`Policy rule ${i} needs action allow or deny`);
    }
    return {
      id: typeof r.id === "string" && r.id ? r.id : `rule-${i}`,
      action,
      tools: Array.isArray(r.tools) ? r.tools.map(String) : undefined,
      tool_pattern: typeof r.tool_pattern === "string" ? r.tool_pattern : undefined,
      input_pattern: typeof r.input_pattern === "string" ? r.input_pattern : undefined,
      reason: typeof r.reason === "string" ? r.reason : undefined,
    };
  });
  const fallback = obj.default === "deny" ? "deny" : "allow";
  return { version: typeof obj.version === "number" ? obj.version : 1, default: fallback, rules };
}

export function evaluatePolicy(
  policy: PolicyFile | null,
  toolName: string,
  toolInput: unknown,
): PolicyDecision {
  if (!policy) {
    return { decision: "allow", rule: "default-allow", reason: "No policy file loaded" };
  }
  const inputText = safeInputText(toolInput);
  for (const rule of policy.rules) {
    if (!ruleMatches(rule, toolName, inputText)) {
      continue;
    }
    return {
      decision: rule.action,
      rule: rule.id,
      reason: rule.reason ?? `${rule.action} by rule ${rule.id}`,
    };
  }
  const decision = policy.default ?? "allow";
  return {
    decision,
    rule: "default",
    reason: `No rule matched; default ${decision}`,
  };
}

function ruleMatches(rule: PolicyRule, toolName: string, inputText: string): boolean {
  const toolOk = toolMatches(rule, toolName);
  if (!toolOk) {
    return false;
  }
  if (rule.input_pattern) {
    return new RegExp(rule.input_pattern, "i").test(inputText);
  }
  return Boolean(rule.tools?.length || rule.tool_pattern);
}

function toolMatches(rule: PolicyRule, toolName: string): boolean {
  if (rule.tools?.some((name) => name === toolName || globMatch(name, toolName))) {
    return true;
  }
  if (rule.tool_pattern) {
    return new RegExp(rule.tool_pattern).test(toolName);
  }
  return !rule.tools?.length && !rule.tool_pattern;
}

function globMatch(pattern: string, value: string): boolean {
  if (!pattern.includes("*")) {
    return false;
  }
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`).test(value);
}

function safeInputText(toolInput: unknown): string {
  try {
    return JSON.stringify(toolInput ?? {});
  } catch {
    return String(toolInput);
  }
}
