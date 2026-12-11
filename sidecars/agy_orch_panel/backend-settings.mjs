import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { writeJsonAtomic } from "../../scripts/install.mjs";
import { discoverBackends } from "../../skills/agy-orch/scripts/runtime/config.ts";
import { acquireWriterLock, releaseWriterLock } from "../../skills/agy-orch/scripts/runtime/lock.ts";
import { ensureDir, getUserBackendsDir } from "../../skills/agy-orch/scripts/runtime/paths.ts";
import { resolveAcpLaunch } from "./acp-client.mjs";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const BACKEND_NAME_RE = /^[a-z][a-z0-9_-]{0,47}$/i;
const FORBIDDEN_NAMES = new Set(["__proto__", "prototype", "constructor", "all"]);
const VALID_PROTOCOLS = new Set(["codex-jsonl", "jsonl-generic", "plain-text"]);
const VALID_PROMPT_MODES = new Set(["arg", "stdin"]);

function invalid(message, statusCode = 400, code = "INVALID_BACKEND_CONFIG") {
  return Object.assign(new Error(message), { statusCode, code });
}

function safeStr(v, maxLen = 256) {
  return typeof v === "string" && v.length <= maxLen && !/[\u0000-\u001f\u007f]/.test(v);
}

function safeArgList(list) {
  return Array.isArray(list) && list.length <= 32 && list.every((item) => safeStr(item, 256) && item.trim().length > 0);
}

export function buildBackendsView() {
  const userBackendsDir = getUserBackendsDir();
  const backends = discoverBackends().map((b) => {
    const acpLaunch = resolveAcpLaunch(b);
    return {
      name: b.name,
      display_name: b.display_name,
      active: b.active,
      binary: b.binary,
      resolved_binary: b.resolved_binary,
      available: b.available,
      source: b.source,
      profile_path: b.profile_path,
      capabilities: { ...(b.capabilities || {}), acp: Boolean(b.capabilities?.acp || b.profile?.acp) },
      defaults: b.profile?.defaults ?? {},
      output_protocol: b.profile?.output_protocol || "jsonl-generic",
      exec: b.profile?.exec || {},
      resume: b.profile?.resume || { supported: false },
      acp: b.profile?.acp || null,
      acp_available: Boolean(acpLaunch),
      acp_binary: acpLaunch?.binaryPath || null,
    };
  });
  return { backends, userBackendsDir };
}

function withBackendsLock(run) {
  const dir = getUserBackendsDir();
  ensureDir(dir);
  const lockTarget = path.join(dir, ".backends-config");
  const writer = randomUUID();
  if (!acquireWriterLock(lockTarget, writer, "backend-settings", process.pid, null).acquired) {
    throw invalid("另一处正在保存 Agent 配置，请重试。", 409, "CONFIG_BUSY");
  }
  try {
    return run(dir);
  } finally {
    releaseWriterLock(lockTarget, writer);
  }
}

function validateAndNormalizeProfile(payload) {
  if (!isObject(payload)) {
    throw invalid("saveBackend 必须是一个对象。");
  }
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  if (!BACKEND_NAME_RE.test(name) || FORBIDDEN_NAMES.has(name.toLowerCase())) {
    throw invalid("Agent ID 需以字母开头，仅含字母、数字、下划线或短横线（最多 48 字符）。");
  }
  const displayName = typeof payload.display_name === "string" && payload.display_name.trim()
    ? payload.display_name.trim()
    : name;
  if (!safeStr(displayName, 80)) {
    throw invalid("显示名称过长或包含非法字符。");
  }
  const binary = typeof payload.binary === "string" ? payload.binary.trim() : "";
  if (!binary || !safeStr(binary, 256)) {
    throw invalid("必须填写有效的 CLI 命令名或可执行路径（binary）。");
  }
  const outputProtocol = typeof payload.output_protocol === "string" && payload.output_protocol.trim()
    ? payload.output_protocol.trim()
    : "jsonl-generic";
  if (!VALID_PROTOCOLS.has(outputProtocol)) {
    throw invalid(`不支持的输出协议 '${outputProtocol}'。`);
  }

  const execIn = isObject(payload.exec) ? payload.exec : {};
  const baseArgs = execIn.base_args === undefined ? [] : execIn.base_args;
  if (!safeArgList(baseArgs)) {
    throw invalid("exec.base_args 必须是非空字符串数组（最多 32 项）。");
  }
  const promptMode = typeof execIn.prompt_mode === "string" ? execIn.prompt_mode : "arg";
  if (!VALID_PROMPT_MODES.has(promptMode)) {
    throw invalid("exec.prompt_mode 仅支持 'arg' 或 'stdin'。");
  }
  const exec = {
    base_args: baseArgs.map((s) => s.trim()),
    prompt_mode: promptMode,
  };
  for (const flagKey of ["model_flag", "effort_flag", "sandbox_flag", "output_schema_flag", "image_flag", "cwd_flag"]) {
    if (typeof execIn[flagKey] === "string" && execIn[flagKey].trim()) {
      const val = execIn[flagKey].trim();
      if (!safeStr(val, 64)) throw invalid(`无效的 exec.${flagKey}`);
      exec[flagKey] = val;
    }
  }
  if (exec.effort_flag) {
    exec.effort_mode = typeof execIn.effort_mode === "string" && execIn.effort_mode.trim() ? execIn.effort_mode.trim() : "flag";
  }
  if (isObject(execIn.sandbox_map)) {
    const cleanMap = {};
    for (const [k, v] of Object.entries(execIn.sandbox_map)) {
      if (safeStr(k, 40) && safeStr(v, 80) && v.trim()) cleanMap[k] = v.trim();
    }
    if (Object.keys(cleanMap).length > 0) exec.sandbox_map = cleanMap;
  }

  const defaultsIn = isObject(payload.defaults) ? payload.defaults : {};
  const defaults = {};
  if (typeof defaultsIn.model === "string" && defaultsIn.model.trim()) {
    if (!safeStr(defaultsIn.model.trim(), 128)) throw invalid("默认模型名无效。");
    defaults.model = defaultsIn.model.trim();
  }
  if (typeof defaultsIn.effort === "string" && defaultsIn.effort.trim()) {
    if (!/^[a-z][a-z0-9_-]{0,39}$/i.test(defaultsIn.effort.trim())) throw invalid("默认推理强度无效。");
    defaults.effort = defaultsIn.effort.trim();
  }
  const timeoutSec = defaultsIn.timeout_sec === undefined || defaultsIn.timeout_sec === null || defaultsIn.timeout_sec === ""
    ? 1800
    : Number(defaultsIn.timeout_sec);
  if (!Number.isSafeInteger(timeoutSec) || timeoutSec < 1 || timeoutSec > 2_147_483) {
    throw invalid("默认超时时间必须是正整数（秒）。");
  }
  defaults.timeout_sec = timeoutSec;

  const acpIn = isObject(payload.acp) ? payload.acp : null;
  let acp = undefined;
  if (acpIn) {
    const acpBinary = typeof acpIn.binary === "string" && acpIn.binary.trim() ? acpIn.binary.trim() : undefined;
    if (acpBinary && !safeStr(acpBinary, 256)) {
      throw invalid("无效的 acp.binary。");
    }
    const acpArgsRaw = acpIn.args === undefined ? [] : acpIn.args;
    if (!safeArgList(acpArgsRaw)) {
      throw invalid("acp.args 必须是非空字符串数组（最多 32 项）。");
    }
    if (acpBinary || acpArgsRaw.length > 0 || acpIn.enabled === true) {
      acp = {
        ...(acpBinary ? { binary: acpBinary } : {}),
        args: acpArgsRaw.map((s) => s.trim()),
      };
    }
  }

  const capsIn = isObject(payload.capabilities) ? payload.capabilities : {};
  const capabilities = {
    model: capsIn.model !== undefined ? Boolean(capsIn.model) : Boolean(exec.model_flag),
    effort: capsIn.effort !== undefined ? Boolean(capsIn.effort) : Boolean(exec.effort_flag),
    sandbox: capsIn.sandbox !== undefined ? Boolean(capsIn.sandbox) : Boolean(exec.sandbox_flag),
    resume: Boolean(capsIn.resume),
    output_schema: capsIn.output_schema !== undefined ? Boolean(capsIn.output_schema) : Boolean(exec.output_schema_flag),
    worktree: Boolean(capsIn.worktree),
    image: capsIn.image !== undefined ? Boolean(capsIn.image) : Boolean(exec.image_flag),
    acp: capsIn.acp !== undefined ? Boolean(capsIn.acp) : Boolean(acp),
    ...(capsIn.computer_use ? { computer_use: true } : {}),
  };

  const resumeIn = isObject(payload.resume) ? payload.resume : {};
  const resume = resumeIn.supported
    ? {
        supported: true,
        session_mode: typeof resumeIn.session_mode === "string" ? resumeIn.session_mode : "flag",
        ...(typeof resumeIn.session_flag === "string" && resumeIn.session_flag.trim()
          ? { session_flag: resumeIn.session_flag.trim() }
          : {}),
        never_use_last: true,
      }
    : { supported: false };

  return {
    name,
    display_name: displayName,
    active: Boolean(payload.active),
    binary,
    output_protocol: outputProtocol,
    capabilities,
    defaults,
    exec,
    resume,
    ...(acp ? { acp } : {}),
  };
}

export function saveBackendSettings(body) {
  if (!isObject(body) || Object.keys(body).length !== 1) {
    throw invalid("请求必须包含 saveBackend 或 deleteBackend 之一。");
  }
  if (Object.hasOwn(body, "saveBackend")) {
    const profile = validateAndNormalizeProfile(body.saveBackend);
    return withBackendsLock((dir) => {
      const target = path.join(dir, `${profile.name}.json`);
      writeJsonAtomic(target, profile);
      return { saved: profile.name, path: target };
    });
  }
  if (Object.hasOwn(body, "deleteBackend")) {
    const rawName = typeof body.deleteBackend === "string" ? body.deleteBackend.trim() : "";
    if (!BACKEND_NAME_RE.test(rawName) || FORBIDDEN_NAMES.has(rawName.toLowerCase())) {
      throw invalid(`无效的 Agent ID：${String(body.deleteBackend)}`);
    }
    return withBackendsLock((dir) => {
      const target = path.join(dir, `${rawName}.json`);
      if (!fs.existsSync(target)) {
        throw invalid(`未找到用户自定义 Agent 配置 '${rawName}'（内置 Agent 不可删除）。`, 404, "BACKEND_NOT_FOUND");
      }
      fs.rmSync(target, { force: true });
      return { deleted: rawName };
    });
  }
  throw invalid("不支持的 Agent 配置操作。");
}
