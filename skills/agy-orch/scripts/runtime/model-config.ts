import fs from "node:fs";
import path from "node:path";
import { MODEL_CONFIG_PATH, SKILL_ROOT } from "./paths.ts";
import type { CommandKind, RoleConfig } from "./types.ts";

type SkillRole = RoleConfig & { backend: string; prompt: string | null };

export const COMMAND_ROLES = {
  "review-plan": "reviewer",
  "review-changes": "reviewer",
  delegate: "implementer",
  dispatch: "dispatcher",
} as const satisfies Record<CommandKind, string>;

export class ModelConfigError extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function parseRole(name: string, input: unknown): SkillRole {
  const location = `${MODEL_CONFIG_PATH} roles.${name}`;
  if (!isObject(input) || !isText(input.harness)) {
    throw new ModelConfigError(`${location}.harness must name a backend profile`);
  }
  const { harness, prompt, model, effort, agent, timeout_sec, max_rounds, ...unknown } = input;
  const [unknownKey] = Object.keys(unknown);
  if (unknownKey !== undefined) {
    throw new ModelConfigError(`${location} has unknown field '${unknownKey}'`);
  }
  if (prompt !== null && !(isText(prompt) && !path.isAbsolute(prompt) && prompt.endsWith(".md"))) {
    throw new ModelConfigError(`${location}.prompt must be a relative Markdown path or null`);
  }
  if (model !== undefined && model !== null && !isText(model)) {
    throw new ModelConfigError(`${location}.model must be a model name or null`);
  }
  if (effort !== undefined && !isText(effort)) throw new ModelConfigError(`${location}.effort must be a string`);
  if (agent !== undefined && !isText(agent)) throw new ModelConfigError(`${location}.agent must be a string`);
  const role: SkillRole = { backend: harness, prompt, model: model ?? null, effort, agent };
  for (const [key, value] of [["timeout_sec", timeout_sec], ["max_rounds", max_rounds]] as const) {
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
      throw new ModelConfigError(`${location}.${key} must be a positive integer`);
    }
    role[key] = value;
  }
  return role;
}

export function loadSkillRoles(): Record<string, SkillRole> {
  let manifest: unknown;
  try {
    manifest = JSON.parse(fs.readFileSync(MODEL_CONFIG_PATH, "utf8"));
  } catch (err) {
    throw new ModelConfigError(`Cannot load ${MODEL_CONFIG_PATH}: ${(err as Error).message}`);
  }
  if (!isObject(manifest) || !isObject(manifest.roles)) {
    throw new ModelConfigError(`${MODEL_CONFIG_PATH} must contain a roles object`);
  }
  const roles: Record<string, SkillRole> = Object.create(null);
  for (const [name, input] of Object.entries(manifest.roles)) {
    if (!name.trim()) throw new ModelConfigError(`${MODEL_CONFIG_PATH} contains an empty role name`);
    roles[name] = parseRole(name, input);
  }
  for (const name of new Set(["lead", ...Object.values(COMMAND_ROLES)])) {
    if (!roles[name]) throw new ModelConfigError(`${MODEL_CONFIG_PATH} is missing roles.${name}`);
  }
  return roles;
}

export function readRolePrompt(role: string, ref: string): { path: string; text: string } {
  try {
    const file = fs.realpathSync(path.resolve(path.dirname(MODEL_CONFIG_PATH), ref));
    const relative = path.relative(fs.realpathSync(SKILL_ROOT), file);
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error("prompt resolves outside the installed skill");
    }
    const text = fs.readFileSync(file, "utf8");
    if (!text.trim()) throw new Error("empty prompt (use null to omit role instructions)");
    return { path: file, text };
  } catch (err) {
    throw new ModelConfigError(`${MODEL_CONFIG_PATH} roles.${role}.prompt (${ref}): ${(err as Error).message}`);
  }
}
