/**
 * Universal live Model & Reasoning-Effort catalog discovery across all Agent CLIs via ACP v1
 * (`initialize` -> `session/new` -> `configOptions` & `models.availableModels`), with graceful
 * CLI fallbacks for backends without an installed ACP adapter (e.g. `pi --list-models`, `agy models`).
 */
import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

import { discoverBackends } from "../../skills/agy-orch/scripts/runtime/config.ts";
import { AcpRpcClient, buildAcpEnv, resolveAcpLaunch, resolveExecutableInCommonPaths } from "./acp-client.mjs";
import { getAgyModelCatalog, getCachedAgyModelCatalog } from "./agy-models.mjs";

const execFileAsync = promisify(execFile);
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const CACHE_TTL_MS = 10 * 60_000;

const KNOWN_EFFORT_ORDER = ["off", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];

function sortEfforts(list) {
  const unique = [];
  const seen = new Set();
  for (const raw of list || []) {
    const val = String(raw || "").trim();
    if (!val || val === "default" || seen.has(val)) continue;
    seen.add(val);
    unique.push(val);
  }
  return unique.sort((a, b) => {
    const ia = KNOWN_EFFORT_ORDER.indexOf(a.toLowerCase());
    const ib = KNOWN_EFFORT_ORDER.indexOf(b.toLowerCase());
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });
}

function flattenConfigOptions(opt) {
  if (!opt || typeof opt !== "object") return [];
  const raw = Array.isArray(opt.options) ? opt.options : [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    if (Array.isArray(item.options)) {
      for (const sub of item.options) {
        if (sub && typeof sub.value === "string") out.push(sub);
      }
    } else if (typeof item.value === "string") {
      out.push(item);
    }
  }
  return out;
}

/**
 * Parse an ACP `session/new` response + `initialize` response into a normalized catalog object.
 */
export function parseAcpSessionCatalog(sessionRes, initRes = {}) {
  const configOptions = Array.isArray(sessionRes?.configOptions) ? sessionRes.configOptions : [];

  const modelOpt = configOptions.find(
    (c) => c?.category === "model" || String(c?.id || "").toLowerCase() === "model",
  );
  const effortOpt = configOptions.find(
    (c) =>
      c?.category === "thought_level" ||
      c?.category === "reasoning_effort" ||
      /^(thought_level|reasoning_effort|effort|thinking)$/i.test(String(c?.id || "")),
  );
  const modeOpt = configOptions.find(
    (c) => c?.category === "mode" || String(c?.id || "").toLowerCase() === "mode",
  );

  const effortOptionsRaw = flattenConfigOptions(effortOpt);
  const globalEfforts = sortEfforts(effortOptionsRaw.map((o) => o.value));
  const defaultEffortRaw =
    typeof effortOpt?.currentValue === "string" && effortOpt.currentValue !== "default"
      ? effortOpt.currentValue.trim()
      : "";

  const availableModels = Array.isArray(sessionRes?.models?.availableModels)
    ? sessionRes.models.availableModels
    : [];
  const modelConfigChoices = flattenConfigOptions(modelOpt);

  // Build per-model effort map when `models.availableModels` encodes `<baseId>-<effort>` variants
  // (e.g. Antigravity ACP: `gemini-4-neon-low/medium/high/xhigh`, `claude-opus-5-5-low/medium/high`).
  const variantEffortsByBase = new Map();
  let matchedVariantCount = 0;
  if (modelConfigChoices.length > 0 && availableModels.length > 0) {
    const baseIds = new Set(modelConfigChoices.map((o) => o.value));
    for (const am of availableModels) {
      const fullId = String(am?.modelId || am?.id || "").trim();
      if (!fullId || baseIds.has(fullId)) continue;
      for (const baseId of baseIds) {
        if (fullId.startsWith(`${baseId}-`)) {
          const suffix = fullId.slice(baseId.length + 1);
          if (KNOWN_EFFORT_ORDER.includes(suffix.toLowerCase())) {
            matchedVariantCount += 1;
            const set = variantEffortsByBase.get(baseId) || new Set();
            set.add(suffix);
            variantEffortsByBase.set(baseId, set);
            break;
          }
        }
      }
    }
  }

  const currentModelRaw =
    (typeof modelOpt?.currentValue === "string" && modelOpt.currentValue.trim()) ||
    (typeof sessionRes?.models?.currentModelId === "string" && sessionRes.models.currentModelId.trim()) ||
    "";

  const models = [];
  const seen = new Set();

  const sourceList =
    modelConfigChoices.length > 0
      ? modelConfigChoices.map((o) => ({
          id: o.value.trim(),
          label: String(o.name || o.value).trim(),
          description: typeof o.description === "string" ? o.description.trim() : "",
        }))
      : availableModels.map((m) => ({
          id: String(m?.modelId || m?.id || "").trim(),
          label: String(m?.name || m?.label || m?.modelId || m?.id || "").trim(),
          description: typeof m?.description === "string" ? m.description.trim() : "",
        }));

  for (const item of sourceList) {
    if (!item.id || seen.has(item.id)) continue;
    seen.add(item.id);

    let efforts;
    if (matchedVariantCount > 0) {
      // Server encodes exact per-model effort variants in availableModels
      const specific = variantEffortsByBase.get(item.id);
      efforts = specific ? sortEfforts([...specific]) : [];
    } else if (item.description && /\bVision\b/i.test(item.description) && !/\bReasoning\b/i.test(item.description) && globalEfforts.length > 0) {
      // Models explicitly tagged without Reasoning (e.g. Qoder Standard / Fast)
      efforts = [];
    } else {
      efforts = [...globalEfforts];
    }

    const isDefault =
      currentModelRaw === item.id ||
      (matchedVariantCount > 0 && currentModelRaw.startsWith(`${item.id}-`));
    const defaultEffort =
      efforts.length === 0
        ? ""
        : defaultEffortRaw && efforts.includes(defaultEffortRaw)
          ? defaultEffortRaw
          : efforts.includes("high")
            ? "high"
            : efforts[0];

    models.push({
      id: item.id,
      label: item.label || item.id,
      ...(item.description ? { description: item.description } : {}),
      efforts,
      ...(defaultEffort ? { defaultEffort } : {}),
      ...(isDefault ? { isDefault: true } : {}),
    });
  }

  if (models.length > 0 && !models.some((m) => m.isDefault)) {
    models[0].isDefault = true;
  }

  const modeChoices = flattenConfigOptions(modeOpt);
  const modes =
    modeChoices.length > 0
      ? modeChoices.map((m) => ({
          id: m.value,
          name: m.name || m.value,
          description: m.description || "",
        }))
      : Array.isArray(sessionRes?.modes?.availableModes)
        ? sessionRes.modes.availableModes.map((m) => ({
            id: m.id,
            name: m.name || m.id,
            description: m.description || "",
          }))
        : [];

  const currentMode =
    (typeof modeOpt?.currentValue === "string" && modeOpt.currentValue.trim()) ||
    (typeof sessionRes?.modes?.currentModeId === "string" && sessionRes.modes.currentModeId.trim()) ||
    "";

  const defaultModelObj = models.find((m) => m.isDefault) || models[0];

  return {
    available: true,
    protocol: "acp",
    acpAvailable: true,
    models,
    efforts: globalEfforts,
    defaults: {
      ...(defaultModelObj?.id ? { model: defaultModelObj.id } : {}),
      ...(defaultEffortRaw || defaultModelObj?.defaultEffort
        ? { effort: defaultEffortRaw || defaultModelObj.defaultEffort }
        : {}),
      ...(currentMode ? { mode: currentMode } : {}),
    },
    modes,
    configOptionIds: {
      model: modelOpt?.id || null,
      effort: effortOpt?.id || null,
      mode: modeOpt?.id || null,
    },
    agentInfo: initRes?.agentInfo || null,
    promptCapabilities: initRes?.agentCapabilities?.promptCapabilities || {},
    error: null,
  };
}

const activeProbeClients = new Set();
const activeCliControllers = new Set();
let catalogEpoch = 0;

export async function stopAllCatalogProbes() {
  catalogEpoch += 1;
  for (const ac of activeCliControllers) {
    try {
      ac.abort();
    } catch {
      // ignore
    }
  }
  activeCliControllers.clear();
  const list = [...activeProbeClients];
  activeProbeClients.clear();
  await Promise.all(list.map((c) => c.stop().catch(() => {})));
}

/**
 * Probe a single backend via live ACP (`initialize` -> `session/new`).
 */
export async function probeAcpBackendCatalog(backend, { binaryOverride = "", cwd = "", timeoutMs = 15_000 } = {}) {
  const launch = resolveAcpLaunch(backend, { binaryOverride });
  if (!launch) {
    return null;
  }

  const client = new AcpRpcClient({
    binaryPath: launch.binaryPath,
    args: launch.args,
    env: launch.env,
    cwd: cwd || os.homedir(),
  });
  activeProbeClients.add(client);

  try {
    const initRes = await client.start({ timeoutMs: Math.min(timeoutMs, 10_000) });
    const sessionRes = await client.request(
      "session/new",
      {
        cwd: cwd || process.cwd(),
        mcpServers: [],
      },
      timeoutMs,
    );
    let catalog = parseAcpSessionCatalog(sessionRes, initRes);

    // Some ACP agents (e.g. codex-acp when default is a virtual group) only expose `thought_level`
    // after selecting a concrete model via `session/set_config_option`.
    if (
      sessionRes?.sessionId &&
      catalog.efforts.length === 0 &&
      catalog.configOptionIds.model &&
      catalog.models.length > 1
    ) {
      const concrete = catalog.models.find((m) => !m.id.startsWith("group/") && m.id !== catalog.defaults.model);
      if (concrete) {
        try {
          const updated = await client.request(
            "session/set_config_option",
            {
              sessionId: sessionRes.sessionId,
              configId: catalog.configOptionIds.model,
              value: concrete.id,
            },
            4000,
          );
          if (Array.isArray(updated?.configOptions)) {
            const refreshed = parseAcpSessionCatalog(
              { ...sessionRes, configOptions: updated.configOptions },
              initRes,
            );
            if (refreshed.efforts.length > 0) {
              catalog = {
                ...catalog,
                efforts: refreshed.efforts,
                configOptionIds: {
                  ...catalog.configOptionIds,
                  effort: refreshed.configOptionIds.effort || catalog.configOptionIds.effort,
                },
                models: catalog.models.map((m) => ({
                  ...m,
                  efforts: m.efforts.length > 0 ? m.efforts : [...refreshed.efforts],
                })),
              };
            }
          }
        } catch {
          // ignore if agent rejects model switch during probe
        }
      }
    }

    return {
      ...catalog,
      binaryPath: launch.binaryPath,
      acpArgs: launch.args,
    };
  } catch (err) {
    return {
      available: false,
      protocol: "acp",
      binaryPath: launch.binaryPath,
      models: [],
      efforts: [],
      defaults: {},
      modes: [],
      configOptionIds: { model: null, effort: null, mode: null },
      error: err?.message || String(err),
    };
  } finally {
    activeProbeClients.delete(client);
    await client.stop().catch(() => {});
  }
}

/**
 * Parse `pi --list-models` + `pi --help` as a clean fallback when `pi-acp` is not installed.
 */
export function parsePiModelsOutput(rawOutput, helpText = "") {
  const cleanHelp = String(helpText || "").replace(ANSI_RE, "");
  const thinkMatch = /--thinking\b[^\n]*:\s*([a-z0-9, _-]+)/i.exec(cleanHelp);
  const thinkingLevels = thinkMatch
    ? sortEfforts(thinkMatch[1].split(/[,|]/))
    : ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

  const clean = String(rawOutput || "").replace(ANSI_RE, "");
  const models = [];
  const seen = new Set();
  for (const rawLine of clean.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^provider\s+model\b/i.test(line)) continue;
    const cols = line.split(/\s{2,}/);
    if (cols.length < 2) continue;
    const provider = cols[0].trim();
    const model = cols[1].trim();
    if (!provider || !model) continue;
    const id = `${provider}/${model}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const thinkingCol = (cols[4] || "").trim().toLowerCase();
    const supportsThinking = thinkingCol ? thinkingCol === "yes" || thinkingCol === "true" : true;
    models.push({
      id,
      label: `${model} (${provider})`,
      efforts: supportsThinking ? [...thinkingLevels] : [],
      ...(supportsThinking ? { defaultEffort: "high" } : {}),
    });
  }
  if (models.length > 0) models[0].isDefault = true;
  return { models, efforts: thinkingLevels };
}

/**
 * Parse `qodercli --list-models` as a fallback if `qodercli --acp` fails.
 */
export function parseQoderCliModelsOutput(rawOutput) {
  const clean = String(rawOutput || "").replace(ANSI_RE, "");
  const models = [];
  const seen = new Set();
  for (const rawLine of clean.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^MODEL$/i.test(line)) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    models.push({
      id: line,
      label: line,
      efforts: ["none", "low", "high", "max"],
      defaultEffort: "high",
    });
  }
  if (models.length > 0) models[0].isDefault = true;
  return { models, efforts: ["none", "low", "high", "max"] };
}

async function execCliQuiet(binary, args, timeout = 6000) {
  const ac = new AbortController();
  activeCliControllers.add(ac);
  try {
    const env = buildAcpEnv(binary);
    const { stdout, stderr } = await execFileAsync(binary, args, {
      encoding: "utf8",
      env,
      timeout,
      signal: ac.signal,
      maxBuffer: 2 * 1024 * 1024,
    });
    return { ok: true, stdout: stdout || "", stderr: stderr || "" };
  } catch (err) {
    return {
      ok: false,
      stdout: err?.stdout || "",
      stderr: err?.stderr || err?.message || "",
    };
  } finally {
    activeCliControllers.delete(ac);
  }
}

async function probeCliFallback(backend) {
  const name = backend.name;
  const bin = backend.resolved_binary || resolveExecutableInCommonPaths(backend.binary);
  if (!bin) {
    return {
      available: false,
      protocol: "cli",
      models: [],
      efforts: [],
      defaults: backend.profile?.defaults || {},
      modes: [],
      error: `${backend.binary} not found`,
    };
  }

  if (name === "agy") {
    const agyCat = await getAgyModelCatalog({ binaryPath: bin, forceRefresh: false });
    return {
      ...agyCat,
      protocol: "cli",
      modes: [],
    };
  }

  if (name === "pi") {
    const [listRes, helpRes] = await Promise.all([
      execCliQuiet(bin, ["--list-models"], 6000),
      execCliQuiet(bin, ["--help"], 4000),
    ]);
    const parsed = parsePiModelsOutput(listRes.stdout, `${helpRes.stdout}\n${helpRes.stderr}`);
    return {
      available: true,
      protocol: "cli",
      binaryPath: bin,
      models: parsed.models,
      efforts: parsed.efforts,
      defaults: { ...(backend.profile?.defaults || {}), ...(parsed.models[0]?.id ? { model: parsed.models[0].id } : {}) },
      modes: [],
      error: parsed.models.length === 0 && !listRes.ok ? listRes.stderr.trim() : null,
    };
  }

  if (name === "qodercli") {
    const listRes = await execCliQuiet(bin, ["--list-models"], 6000);
    const parsed = parseQoderCliModelsOutput(listRes.stdout);
    return {
      available: true,
      protocol: "cli",
      binaryPath: bin,
      models: parsed.models,
      efforts: parsed.efforts,
      defaults: { ...(backend.profile?.defaults || {}), ...(parsed.models[0]?.id ? { model: parsed.models[0].id } : {}) },
      modes: [],
      error: parsed.models.length === 0 && !listRes.ok ? listRes.stderr.trim() : null,
    };
  }

  if (name === "claude-code") {
    const helpRes = await execCliQuiet(bin, ["--help"], 4000);
    const help = `${helpRes.stdout}\n${helpRes.stderr}`.replace(ANSI_RE, "");
    const effMatch = /--effort\b[^\n]*\(([a-z0-9_|, -]+)\)/i.exec(help);
    const efforts = effMatch ? sortEfforts(effMatch[1].split(/[|,]/)) : ["low", "medium", "high", "max"];
    const fallbackModels = [
      { id: "sonnet", label: "Claude Sonnet", efforts, defaultEffort: "high", isDefault: true },
      { id: "opus", label: "Claude Opus", efforts, defaultEffort: "high" },
      { id: "haiku", label: "Claude Haiku", efforts: efforts.filter((e) => e !== "max"), defaultEffort: "medium" },
    ];
    return {
      available: true,
      protocol: "cli",
      binaryPath: bin,
      models: fallbackModels,
      efforts,
      defaults: { model: "sonnet", effort: "high", ...(backend.profile?.defaults || {}) },
      modes: [],
      error: null,
    };
  }

  return {
    available: Boolean(backend.available),
    protocol: "cli",
    binaryPath: bin,
    models: backend.profile?.defaults?.model
      ? [{ id: backend.profile.defaults.model, label: backend.profile.defaults.model, efforts: [] }]
      : [],
    efforts: [],
    defaults: backend.profile?.defaults || {},
    modes: [],
    error: null,
  };
}

/**
 * Merge Codex `app-server` live catalog with `codex-acp` ACP catalog.
 * Preserves live Codex models (`gpt-6.2-sol`, exact per-model efforts, serviceTiers) while
 * marking ACP availability and falling back to `codex-acp` models when app-server is offline.
 */
export function mergeCodexCatalog(appServerModels, appServerDefaults, acpCatalog) {
  const liveModels = Array.isArray(appServerModels) ? appServerModels : [];
  const acpModels = Array.isArray(acpCatalog?.models) ? acpCatalog.models : [];

  if (liveModels.length > 0) {
    const merged = [...liveModels];
    const seen = new Set(merged.map((m) => m.id));
    for (const am of acpModels) {
      if (!am?.id || seen.has(am.id) || am.id.startsWith("group/")) continue;
      seen.add(am.id);
      merged.push(am);
    }
    const allEfforts = sortEfforts([
      ...merged.flatMap((m) => m.efforts || []),
      ...(acpCatalog?.efforts || []),
    ]);
    return {
      available: true,
      protocol: acpCatalog?.available ? "acp+app-server" : "app-server",
      acpAvailable: Boolean(acpCatalog?.available),
      acpBinaryPath: acpCatalog?.binaryPath || null,
      models: merged,
      efforts: allEfforts,
      defaults: { ...(acpCatalog?.defaults || {}), ...(appServerDefaults || {}) },
      modes: acpCatalog?.modes || [],
      error: null,
    };
  }

  if (acpCatalog?.available && acpModels.length > 0) {
    return {
      ...acpCatalog,
      acpAvailable: true,
      acpBinaryPath: acpCatalog.binaryPath || null,
    };
  }

  return {
    available: Boolean(acpCatalog?.available),
    protocol: acpCatalog?.available ? "acp" : "app-server",
    acpAvailable: Boolean(acpCatalog?.available),
    acpBinaryPath: acpCatalog?.binaryPath || null,
    models: [],
    efforts: acpCatalog?.efforts || [],
    defaults: appServerDefaults || {},
    modes: acpCatalog?.modes || [],
    error: acpCatalog?.error || null,
  };
}

const catalogCache = new Map(); // name -> { data, cachedAt }
const catalogInFlight = new Map(); // name -> Promise

export function getCachedBackendCatalog(name) {
  const entry = catalogCache.get(name);
  if (entry) return entry.data;
  if (name === "agy") {
    const agyOld = getCachedAgyModelCatalog();
    if (agyOld) return { ...agyOld, protocol: "cli", modes: [] };
  }
  return null;
}

export function clearAcpCatalogCache(name) {
  if (name) {
    catalogCache.delete(name);
    catalogInFlight.delete(name);
  } else {
    catalogCache.clear();
    catalogInFlight.clear();
  }
}

export async function getBackendCatalog(backend, { forceRefresh = false, agyBinaryPath = "", cwd = "" } = {}) {
  const name = backend.name;
  const isCustomOverride = Boolean(name === "agy" && agyBinaryPath);
  const now = Date.now();
  const cached = catalogCache.get(name);
  if (!forceRefresh && !isCustomOverride && cached && now - cached.cachedAt < CACHE_TTL_MS) {
    return cached.data;
  }
  if (!forceRefresh && !isCustomOverride && catalogInFlight.has(name)) {
    return catalogInFlight.get(name);
  }

  const run = (async () => {
    const startEpoch = catalogEpoch;
    // Explicit test override for agyBinaryPath: use agy-models CLI parser directly (preserves unit tests)
    if (isCustomOverride) {
      const agyCat = await getAgyModelCatalog({ binaryPath: agyBinaryPath, forceRefresh });
      return { ...agyCat, protocol: "cli", modes: [] };
    }

    // 1. Primary path: Live ACP handshake (`initialize` + `session/new`)
    const acpRes = await probeAcpBackendCatalog(backend, { cwd });
    if (startEpoch !== catalogEpoch) {
      return acpRes || { available: false, protocol: "acp", models: [], efforts: [], defaults: {}, modes: [], error: "aborted" };
    }
    if (acpRes?.available && acpRes.models.length > 0) {
      catalogCache.set(name, { data: acpRes, cachedAt: Date.now() });
      return acpRes;
    }

    // 2. Graceful CLI fallback if ACP adapter isn't installed or returned 0 models
    const cliRes = await probeCliFallback(backend);
    if (startEpoch !== catalogEpoch) {
      return cliRes;
    }
    const finalData =
      cliRes.models.length > 0
        ? {
            ...cliRes,
            acpAvailable: Boolean(acpRes?.available),
            acpBinaryPath: acpRes?.binaryPath || null,
          }
        : acpRes || cliRes;

    catalogCache.set(name, { data: finalData, cachedAt: Date.now() });
    return finalData;
  })();

  if (!isCustomOverride) {
    catalogInFlight.set(name, run);
    try {
      return await run;
    } finally {
      if (catalogInFlight.get(name) === run) catalogInFlight.delete(name);
    }
  }
  return run;
}

/**
 * Fetch (or instantly read from cache + warm asynchronously in `fast` mode) catalogs
 * for all discovered backends.
 */
export async function getAllBackendCatalogs({
  codexSupervisor,
  forceRefresh = false,
  fast = false,
  warm = true,
  agyBinaryPath = "",
  cwd = "",
} = {}) {
  const backends = discoverBackends();
  const catalogs = {};

  if (fast && !forceRefresh && !agyBinaryPath) {
    if (warm && codexSupervisor && !codexSupervisor.modelsLoaded && codexSupervisor.getCapabilities().available) {
      void codexSupervisor.ensureModelsLoaded({ forceRefresh: false }).catch(() => {});
    }
    for (const b of backends) {
      const cached = getCachedBackendCatalog(b.name);
      if (b.name === "codex") {
        catalogs.codex = mergeCodexCatalog(
          codexSupervisor?.getModels() || [],
          codexSupervisor?.getDefaults() || {},
          cached,
        );
        if (warm && !cached && resolveAcpLaunch(b)) {
          void getBackendCatalog(b, { forceRefresh: false, cwd }).catch(() => {});
        }
      } else if (cached) {
        catalogs[b.name] = cached;
      } else {
        const launch = resolveAcpLaunch(b);
        catalogs[b.name] = {
          available: Boolean(b.available || launch),
          protocol: launch ? "acp" : "cli",
          acpAvailable: Boolean(launch),
          acpBinaryPath: launch?.binaryPath || null,
          models: [],
          efforts: [],
          defaults: b.profile?.defaults || {},
          modes: [],
          error: null,
        };
        if (warm && (b.available || launch)) {
          void getBackendCatalog(b, { forceRefresh: false, cwd }).catch(() => {});
        }
      }
    }
    return { backends, catalogs };
  }

  // Live parallel discovery with safe per-backend timeout
  await Promise.all([
    codexSupervisor
      ? Promise.race([
          codexSupervisor.ensureModelsLoaded({ forceRefresh }),
          new Promise((r) => setTimeout(r, 3500).unref()),
        ]).catch(() => {})
      : Promise.resolve(),
    ...backends.map(async (b) => {
      if (b.name === "codex") {
        const acpCat = resolveAcpLaunch(b)
          ? await Promise.race([
              getBackendCatalog(b, { forceRefresh, cwd }).catch(() => null),
              new Promise((r) => setTimeout(() => r(null), 6000).unref()),
            ])
          : null;
        catalogs.codex = mergeCodexCatalog(
          codexSupervisor?.getModels() || [],
          codexSupervisor?.getDefaults() || {},
          acpCat,
        );
        return;
      }
      if (!b.available && !resolveAcpLaunch(b) && !(b.name === "agy" && agyBinaryPath)) {
        catalogs[b.name] = {
          available: false,
          protocol: b.profile?.acp ? "acp" : "cli",
          acpAvailable: false,
          models: [],
          efforts: [],
          defaults: b.profile?.defaults || {},
          modes: [],
          error: `${b.binary} not found`,
        };
        return;
      }
      const cat = await Promise.race([
        getBackendCatalog(b, { forceRefresh, agyBinaryPath: b.name === "agy" ? agyBinaryPath : "", cwd }).catch(() => null),
        new Promise((r) => setTimeout(() => r(null), 15_000).unref()),
      ]);
      catalogs[b.name] = cat || getCachedBackendCatalog(b.name) || {
        available: Boolean(b.available),
        protocol: resolveAcpLaunch(b) ? "acp" : "cli",
        models: [],
        efforts: [],
        defaults: b.profile?.defaults || {},
        modes: [],
        error: null,
      };
    }),
  ]);

  // Re-merge Codex after both Codex app-server and codex-acp finished
  if (codexSupervisor) {
    catalogs.codex = mergeCodexCatalog(
      codexSupervisor.getModels(),
      codexSupervisor.getDefaults(),
      getCachedBackendCatalog("codex"),
    );
  }

  return { backends, catalogs };
}
