import fs from "node:fs";
import { randomUUID } from "node:crypto";

import { writeJsonAtomic } from "../../scripts/install.mjs";
import { discoverBackends, loadMergedConfig } from "../../skills/agy-orch/scripts/runtime/config.ts";
import { acquireWriterLock, releaseWriterLock } from "../../skills/agy-orch/scripts/runtime/lock.ts";
import { getUserConfigPath } from "../../skills/agy-orch/scripts/runtime/paths.ts";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const positiveInt = (value) => Number.isSafeInteger(value) && value > 0;
const modelId = (value) => typeof value === "string" && value.length <= 256 &&
  value === value.trim() && !value.startsWith("-") && value.length > 0 && !/[\u0000-\u001f\u007f]/.test(value);

function invalid(message) {
  return Object.assign(new Error(message), { statusCode: 400, code: "INVALID_ROLE_SETTINGS" });
}

export function saveRoleSettings(body, models = [], codexDefaults = {}) {
  if (!isObject(body) || Object.keys(body).length !== 1 || !isObject(body.roles) || !Object.keys(body.roles).length) {
    throw invalid("请求必须包含至少一个要更新的角色。");
  }
  const userConfigPath = getUserConfigPath();
  const fileExists = fs.existsSync(userConfigPath);
  const file = fileExists ? fs.realpathSync(userConfigPath) : userConfigPath;
  const writer = randomUUID();
  if (!acquireWriterLock(file, writer, "role-settings", process.pid, null).acquired) {
    throw Object.assign(new Error("另一处正在保存角色配置，请重试。"),
      { statusCode: 409, code: "CONFIG_BUSY" });
  }
  try {
    updateRoles(file, body.roles, models, codexDefaults);
  } finally {
    releaseWriterLock(file, writer);
  }
}

function updateRoles(file, roles, models, codexDefaults) {
  const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  if (!isObject(config) || (config.roles !== undefined && !isObject(config.roles))) {
    throw new Error(`无法读取角色配置 ${file}`);
  }
  const knownRoles = loadMergedConfig().roles;
  const knownBackends = new Set(discoverBackends().map(({ name }) => name));
  const validators = {
    backend: (value) => knownBackends.has(value),
    model: (value) => value === null || modelId(value),
    effort: (value) => value === null || (typeof value === "string" && /^[a-z][a-z0-9_-]{0,39}$/i.test(value)),
    max_rounds: positiveInt,
    timeout_sec: (value) => positiveInt(value) && value <= 2_147_483,
  };

  config.roles ??= {};
  for (const [role, changes] of Object.entries(roles)) {
    if (!Object.hasOwn(knownRoles, role) || ["__proto__", "prototype", "constructor"].includes(role) ||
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
      if (!Object.hasOwn(validators, key) || !validators[key](value)) {
        throw invalid(`无效的配置项 ${role}.${key}`);
      }
      updated[key] = value;
    }
    if (changes.effort && (updated.backend ?? knownRoles[role].backend) === "codex") {
      const configuredModel = backendChanged ? undefined : knownRoles[role].model;
      const effectiveModel = Object.hasOwn(updated, "model") ? updated.model : configuredModel;
      const model = models.find(({ id }) => id === (effectiveModel || codexDefaults.model));
      if (model?.efforts?.length && !model.efforts.includes(changes.effort)) {
        throw invalid(`模型 ${model.id} 不支持推理强度 ${changes.effort}。`);
      }
    }
    config.roles[role] = updated;
  }
  writeJsonAtomic(file, config);
}
