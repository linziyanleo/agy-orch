import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { writeJsonAtomic } from "../../scripts/install.mjs";
import { discoverBackends, loadMergedConfig } from "../../skills/agy-orch/scripts/runtime/config.ts";
import { acquireWriterLock, releaseWriterLock } from "../../skills/agy-orch/scripts/runtime/lock.ts";
import { loadSkillRoles, readRolePrompt } from "../../skills/agy-orch/scripts/runtime/model-config.ts";
import { BUNDLED_SCHEMAS_DIR, getUserConfigPath } from "../../skills/agy-orch/scripts/runtime/paths.ts";
import { validateJsonSchemaDefinition } from "../../skills/agy-orch/scripts/runtime/schema-validate.ts";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const positiveInt = (value) => Number.isSafeInteger(value) && value > 0;
const modelId = (value) => typeof value === "string" && value.length <= 256 &&
  value === value.trim() && !value.startsWith("-") && value.length > 0 && !/[\u0000-\u001f\u007f]/.test(value);
const ROLE_NAME_RE = /^[a-z][a-z0-9_-]{0,47}$/i;
const FORBIDDEN_ROLE_NAMES = new Set(["__proto__", "prototype", "constructor"]);
const MAX_PROMPT_CHARS = 65_536;
const MAX_DESCRIPTION_CHARS = 200;

const BASIC_SCHEMA_TEMPLATE = {
  $schema: "http://json-schema.org/draft-07/schema#",
  title: "CustomRoleOutput",
  type: "object",
  additionalProperties: false,
  required: ["summary"],
  properties: {
    summary: { type: "string" },
  },
};

function invalid(message, statusCode = 400, code = "INVALID_ROLE_SETTINGS") {
  return Object.assign(new Error(message), { statusCode, code });
}

function readBundledSchema(fileName) {
  try {
    return JSON.parse(fs.readFileSync(path.join(BUNDLED_SCHEMAS_DIR, fileName), "utf8"));
  } catch {
    return null;
  }
}

export function getSchemaTemplates() {
  return {
    review: readBundledSchema("review-output.schema.json"),
    delegate: readBundledSchema("delegate-output.schema.json"),
    basic: BASIC_SCHEMA_TEMPLATE,
  };
}

export function buildRolesView() {
  const skillRoles = loadSkillRoles();
  const { roles } = loadMergedConfig();
  const templates = getSchemaTemplates();

  const result = {};
  for (const [role, settings] of Object.entries(roles)) {
    const builtin = Object.hasOwn(skillRoles, role);
    let defaultPromptText = null;
    if (builtin && skillRoles[role].prompt !== null) {
      try {
        defaultPromptText = readRolePrompt(role, skillRoles[role].prompt).text;
      } catch {
        defaultPromptText = null;
      }
    }
    const hasCustomPrompt = Object.hasOwn(settings, "prompt_text") && settings.prompt_text !== undefined;
    const promptText = hasCustomPrompt ? settings.prompt_text : defaultPromptText;
    const promptSource = hasCustomPrompt
      ? (settings.prompt_text === null ? "none" : "user")
      : (defaultPromptText !== null ? "skill" : "none");

    const defaultOutputSchema =
      role === "reviewer" ? templates.review : role === "implementer" ? templates.delegate : null;
    const hasCustomOutputSchema = isObject(settings.output_schema);
    const outputSchema = hasCustomOutputSchema ? settings.output_schema : null;
    const outputSchemaSource = hasCustomOutputSchema
      ? "user"
      : defaultOutputSchema
        ? "skill"
        : "none";

    result[role] = {
      backend: settings.backend,
      model: settings.model ?? null,
      effort: settings.effort ?? null,
      max_rounds: settings.max_rounds > 0 ? settings.max_rounds : null,
      timeout_sec: settings.timeout_sec,
      builtin,
      icon: typeof settings.icon === "string" ? settings.icon : "",
      description: typeof settings.description === "string" ? settings.description : "",
      prompt_source: promptSource,
      prompt_text: promptText,
      default_prompt_text: defaultPromptText,
      has_custom_prompt: hasCustomPrompt,
      output_schema_source: outputSchemaSource,
      output_schema: outputSchema,
      default_output_schema: defaultOutputSchema,
      has_custom_output_schema: hasCustomOutputSchema,
    };
  }
  return { roles: result, schemaTemplates: templates };
}

function withUserConfigLock(run) {
  const userConfigPath = getUserConfigPath();
  const fileExists = fs.existsSync(userConfigPath);
  const file = fileExists ? fs.realpathSync(userConfigPath) : userConfigPath;
  const writer = randomUUID();
  if (!acquireWriterLock(file, writer, "role-settings", process.pid, null).acquired) {
    throw invalid("另一处正在保存角色配置，请重试。", 409, "CONFIG_BUSY");
  }
  try {
    return run(file);
  } finally {
    releaseWriterLock(file, writer);
  }
}

function readUserConfig(file) {
  const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  if (!isObject(config) || (config.roles !== undefined && !isObject(config.roles))) {
    throw new Error(`无法读取角色配置 ${file}`);
  }
  return config;
}

function buildFieldValidators(knownBackends) {
  return {
    backend: (value) => knownBackends.has(value),
    model: (value) => value === null || modelId(value),
    effort: (value) => value === null || (typeof value === "string" && /^[a-z][a-z0-9_-]{0,39}$/i.test(value)),
    max_rounds: (value) => value === null || positiveInt(value),
    timeout_sec: (value) => positiveInt(value) && value <= 2_147_483,
    icon: (value) => value === null || (typeof value === "string" && value.length <= 16 && !/[\u0000-\u001f\u007f]/.test(value)),
    description: (value) => value === null || (typeof value === "string" && value.length <= MAX_DESCRIPTION_CHARS && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)),
    prompt_text: (value) => value === null || (typeof value === "string" && value.length <= MAX_PROMPT_CHARS),
    output_schema: (value) => {
      if (value === null) return true;
      if (!isObject(value)) return false;
      return validateJsonSchemaDefinition(value).ok;
    },
  };
}

function applyRoleField(updated, role, key, value, validators) {
  if (!Object.hasOwn(validators, key)) {
    throw invalid(`无效的配置项 ${role}.${key}`);
  }
  if (key === "output_schema" && value !== null) {
    const check = validateJsonSchemaDefinition(value);
    if (!check.ok) {
      throw invalid(`无效的输出 Schema（${role}）：${check.errors[0]}`);
    }
  } else if (!validators[key](value)) {
    throw invalid(`无效的配置项 ${role}.${key}`);
  }

  if (key === "icon") {
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (!trimmed) delete updated.icon;
    else updated.icon = trimmed;
  } else if (key === "description") {
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (!trimmed) delete updated.description;
    else updated.description = trimmed;
  } else if (key === "prompt_text") {
    if (value === "") delete updated.prompt_text;
    else updated.prompt_text = value;
  } else if (key === "output_schema") {
    if (value === null) delete updated.output_schema;
    else updated.output_schema = value;
  } else {
    updated[key] = value;
  }
}

function checkCodexEffort(updated, changes, knownRole, backendChanged, models, codexDefaults) {
  const effectiveBackend = updated.backend ?? knownRole?.backend;
  if (changes.effort && effectiveBackend === "codex") {
    const configuredModel = backendChanged ? undefined : knownRole?.model;
    const effectiveModel = Object.hasOwn(updated, "model") ? updated.model : configuredModel;
    const model = models.find(({ id }) => id === (effectiveModel || codexDefaults.model));
    if (model?.efforts?.length && !model.efforts.includes(changes.effort)) {
      throw invalid(`模型 ${model.id} 不支持推理强度 ${changes.effort}。`);
    }
  }
}

export function saveRoleSettings(body, models = [], codexDefaults = {}) {
  if (!isObject(body) || Object.keys(body).length !== 1) {
    throw invalid("请求必须包含 roles、createRole 或 deleteRole 之一。");
  }
  if (Object.hasOwn(body, "createRole")) {
    return withUserConfigLock((file) => createCustomRole(file, body.createRole, models, codexDefaults));
  }
  if (Object.hasOwn(body, "deleteRole")) {
    return withUserConfigLock((file) => deleteCustomRole(file, body.deleteRole));
  }
  if (!isObject(body.roles) || !Object.keys(body.roles).length) {
    throw invalid("请求必须包含至少一个要更新的角色。");
  }
  return withUserConfigLock((file) => updateRoles(file, body.roles, models, codexDefaults));
}

function createCustomRole(file, payload, models, codexDefaults) {
  if (!isObject(payload)) {
    throw invalid("createRole 必须是一个对象。");
  }
  const rawName = typeof payload.name === "string" ? payload.name.trim() : "";
  if (!ROLE_NAME_RE.test(rawName) || FORBIDDEN_ROLE_NAMES.has(rawName)) {
    throw invalid("角色 ID 需以字母开头，仅含字母、数字、下划线或短横线（最多 48 字符）。");
  }
  const config = readUserConfig(file);
  const knownRoles = loadMergedConfig().roles;
  if (Object.hasOwn(knownRoles, rawName)) {
    throw invalid(`角色 '${rawName}' 已存在。`, 409, "ROLE_ALREADY_EXISTS");
  }
  const knownBackends = new Set(discoverBackends().map(({ name }) => name));
  const validators = buildFieldValidators(knownBackends);

  const { name: _ignoredName, ...fields } = payload;
  if (!Object.hasOwn(fields, "backend") || !knownBackends.has(fields.backend)) {
    throw invalid(`新建角色 '${rawName}' 必须指定有效的 backend。`);
  }
  const created = {};
  for (const [key, value] of Object.entries(fields)) {
    applyRoleField(created, rawName, key, value, validators);
  }
  checkCodexEffort(created, fields, null, true, models, codexDefaults);

  config.roles ??= {};
  config.roles[rawName] = created;
  writeJsonAtomic(file, config);
}

function deleteCustomRole(file, roleName) {
  if (typeof roleName !== "string" || !ROLE_NAME_RE.test(roleName) || FORBIDDEN_ROLE_NAMES.has(roleName)) {
    throw invalid(`无效的角色名 ${String(roleName)}`);
  }
  const skillRoles = loadSkillRoles();
  if (Object.hasOwn(skillRoles, roleName)) {
    throw invalid(`内置角色 '${roleName}' 不可删除。`, 400, "CANNOT_DELETE_BUILTIN_ROLE");
  }
  const config = readUserConfig(file);
  if (!config.roles || !Object.hasOwn(config.roles, roleName)) {
    throw invalid(`未找到自定义角色 '${roleName}'。`, 404, "ROLE_NOT_FOUND");
  }
  delete config.roles[roleName];
  writeJsonAtomic(file, config);
}

function updateRoles(file, roles, models, codexDefaults) {
  const config = readUserConfig(file);
  const knownRoles = loadMergedConfig().roles;
  const knownBackends = new Set(discoverBackends().map(({ name }) => name));
  const validators = buildFieldValidators(knownBackends);

  config.roles ??= {};
  for (const [role, changes] of Object.entries(roles)) {
    if (!Object.hasOwn(knownRoles, role) || FORBIDDEN_ROLE_NAMES.has(role) ||
        !isObject(changes) || !Object.keys(changes).length) {
      throw invalid(`无效的角色更新 ${role}`);
    }
    const old = config.roles[role] ?? {};
    if (!isObject(old)) throw new Error(`无法读取角色 ${role}`);
    const updated = { ...old };
    const backendChanged = Object.hasOwn(changes, "backend") && changes.backend !== knownRoles[role].backend;
    if (backendChanged) {
      delete updated.model;
      delete updated.effort;
    }
    for (const [key, value] of Object.entries(changes)) {
      applyRoleField(updated, role, key, value, validators);
    }
    checkCodexEffort(updated, changes, knownRoles[role], backendChanged, models, codexDefaults);
    config.roles[role] = updated;
  }
  writeJsonAtomic(file, config);
}
