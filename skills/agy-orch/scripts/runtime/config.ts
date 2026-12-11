import fs from "node:fs";
import path from "node:path";
import {
  BUNDLED_BACKENDS_DIR,
  BUNDLED_SCHEMAS_DIR,
  MODEL_CONFIG_PATH,
  ensureDir,
  getUserBackendsDir,
  getUserConfigPath,
} from "./paths.ts";
import { COMMAND_ROLES, ModelConfigError, loadSkillRoles, readRolePrompt } from "./model-config.ts";
import { validateJsonSchemaDefinition } from "./schema-validate.ts";
import type {
  BackendProfile,
  CommandKind,
  ConfiguredRole,
  DiscoveredBackend,
  ProjectConfig,
  ResolvedConfig,
  RoleConfig,
  RoleField,
  RoleLayer,
  UserConfig,
} from "./types.ts";

const DEFAULT_LIMITS = { timeout_sec: 1800, max_rounds: 2 };

const ALLOWED_PROJECT_ROLE_KEYS = new Set([
  "agent",
  "backend",
  "model",
  "effort",
  "max_rounds",
  "timeout_sec",
]);

function readJsonFile(filePath: string): unknown {
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRunnableFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (process.platform !== "win32") {
      fs.accessSync(filePath, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function getWindowsExecutableExts(): string[] {
  const raw = (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
    .split(";")
    .map((ext) => ext.trim())
    .filter(Boolean)
    .map((ext) => (ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`));
  const unique = [...new Set(raw)];
  const preferred = [".exe", ".cmd", ".bat", ".com"].filter((ext) => unique.includes(ext));
  const rest = unique.filter((ext) => !preferred.includes(ext));
  return [...preferred, ...rest];
}

export function resolveBinary(binary: string): string | null {
  if (!binary) return null;
  const isWin = process.platform === "win32";
  const winExts = isWin ? getWindowsExecutableExts() : [];
  if (path.isAbsolute(binary) || binary.includes("/") || (isWin && binary.includes("\\"))) {
    if (isRunnableFile(binary)) return binary;
    if (isWin && !path.extname(binary)) {
      for (const ext of winExts) {
        if (isRunnableFile(`${binary}${ext}`)) return `${binary}${ext}`;
      }
    }
    return null;
  }
  const hasExt = isWin && Boolean(path.extname(binary));
  const pathEnv = process.env.PATH ?? "";
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    if (isWin) {
      if (hasExt) {
        const candidate = path.join(dir, binary);
        if (isRunnableFile(candidate)) return candidate;
      } else {
        for (const ext of winExts) {
          const candidate = path.join(dir, `${binary}${ext}`);
          if (isRunnableFile(candidate)) return candidate;
        }
      }
    } else {
      const candidate = path.join(dir, binary);
      if (isRunnableFile(candidate)) return candidate;
    }
  }
  return null;
}

function loadBackendProfilesFromDir(
  dirPath: string,
  source: "bundled" | "user",
  map: Map<string, DiscoveredBackend>
): void {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const filePath = path.join(dirPath, entry.name);
    const parsed = readJsonFile(filePath) as BackendProfile;
    if (!parsed || typeof parsed.name !== "string" || typeof parsed.binary !== "string") {
      continue;
    }
    const resolvedBinary = resolveBinary(parsed.binary);
    map.set(parsed.name, {
      name: parsed.name,
      display_name: parsed.display_name || parsed.name,
      active: Boolean(parsed.active),
      binary: parsed.binary,
      resolved_binary: resolvedBinary,
      available: resolvedBinary !== null,
      source,
      profile_path: filePath,
      capabilities: parsed.capabilities,
      profile: parsed,
    });
  }
}

export function discoverBackends(): DiscoveredBackend[] {
  const map = new Map<string, DiscoveredBackend>();
  loadBackendProfilesFromDir(BUNDLED_BACKENDS_DIR, "bundled", map);
  loadBackendProfilesFromDir(getUserBackendsDir(), "user", map);
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function getBackend(name: string): DiscoveredBackend | null {
  return discoverBackends().find((b) => b.name === name) ?? null;
}

export function initUserConfig(): {
  path: string;
  created: boolean;
  status: "created" | "already_exists";
} {
  const configPath = getUserConfigPath();
  ensureDir(path.dirname(configPath));
  try {
    fs.writeFileSync(configPath, "{}\n", { flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    return { path: configPath, created: false, status: "already_exists" };
  }
  return { path: configPath, created: true, status: "created" };
}

function sanitizeProjectConfig(
  raw: unknown
): { sanitized: ProjectConfig; ignoredKeys: string[] } {
  const ignoredKeys: string[] = [];
  if (!isPlainObject(raw)) {
    return { sanitized: {}, ignoredKeys };
  }
  const sanitized: ProjectConfig = {};
  for (const key of Object.keys(raw)) {
    if (key === "roles" && isPlainObject(raw.roles)) {
      const roles: Record<string, Partial<RoleConfig>> = Object.create(null);
      for (const [roleName, roleVal] of Object.entries(raw.roles)) {
        if (!isPlainObject(roleVal)) continue;
        const cleanRole: Record<string, unknown> = {};
        for (const [rk, rv] of Object.entries(roleVal)) {
          if (ALLOWED_PROJECT_ROLE_KEYS.has(rk)) {
            cleanRole[rk] = rv;
          } else {
            ignoredKeys.push(`roles.${roleName}.${rk}`);
          }
        }
        roles[roleName] = cleanRole as Partial<RoleConfig>;
      }
      sanitized.roles = roles;
    } else if (key === "defaults" && isPlainObject(raw.defaults)) {
      const defs: ProjectConfig["defaults"] = {};
      for (const [dk, dv] of Object.entries(raw.defaults)) {
        if (dk === "timeout_sec" && typeof dv === "number") {
          defs.timeout_sec = dv;
        } else if (dk === "max_rounds" && (typeof dv === "number" || dv === null)) {
          defs.max_rounds = dv;
        } else if (dk === "scope" && isPlainObject(dv)) {
          defs.scope = dv as ProjectConfig["defaults"] extends infer D
            ? D extends { scope?: infer S }
              ? S
              : never
            : never;
        } else {
          ignoredKeys.push(`defaults.${dk}`);
        }
      }
      sanitized.defaults = defs;
    } else {
      // Untrusted keys such as `backends`, `binary`, `commands`, etc. are never honored from project config.
      ignoredKeys.push(key);
    }
  }
  return { sanitized, ignoredKeys };
}

function mergeRole(
  skill: RoleConfig & { backend: string; prompt?: string | null },
  user: RoleConfig = {},
  project: RoleConfig = {}
): ConfiguredRole {
  let role = { ...skill };
  const fieldSources: ConfiguredRole["field_sources"] = { backend: "skill" };
  for (const [source, layer] of [["skill", skill], ["user", user], ["project", project]] as const) {
    if (layer.backend && layer.backend !== role.backend) {
      delete role.model;
      delete role.effort;
      delete fieldSources.model;
      delete fieldSources.effort;
    }
    role = { ...role, ...layer, backend: layer.backend ?? role.backend };
    for (const key of ["backend", "model", "effort"] as const) {
      if (layer[key] != null) fieldSources[key] = source;
      else if (key !== "backend" && layer[key] === null) delete fieldSources[key];
    }
  }
  const userPromptText = Object.hasOwn(user, "prompt_text") ? user.prompt_text : undefined;
  const userOutputSchema = Object.hasOwn(user, "output_schema") ? user.output_schema : undefined;
  const userDescription = typeof user.description === "string" ? user.description : undefined;
  const userIcon = typeof (user as Record<string, unknown>).icon === "string" ? String((user as Record<string, unknown>).icon) : undefined;
  return {
    ...role,
    prompt: skill.prompt,
    ...(userIcon !== undefined ? { icon: userIcon } : {}),
    ...(userDescription !== undefined ? { description: userDescription } : {}),
    ...(userPromptText !== undefined ? { prompt_text: userPromptText } : {}),
    ...(userOutputSchema !== undefined ? { output_schema: userOutputSchema } : {}),
    field_sources: fieldSources,
  };
}

export function loadMergedConfig(cwd?: string, skillRoles = loadSkillRoles()): ResolvedConfig {
  const userConfigPath = getUserConfigPath();
  const userExists = fs.existsSync(userConfigPath);
  const userCfg: UserConfig = userExists ? (readJsonFile(userConfigPath) as UserConfig) : {};

  const projectConfigPath = cwd ? path.join(cwd, ".agy-orch", "config.json") : null;
  const projectExists = Boolean(projectConfigPath && fs.existsSync(projectConfigPath));
  const rawProject = projectExists && projectConfigPath ? readJsonFile(projectConfigPath) : null;
  const { sanitized: projectCfg, ignoredKeys } = sanitizeProjectConfig(rawProject);

  const roles: Record<string, ConfiguredRole> = Object.create(null);
  const allRoleNames = new Set([
    ...Object.keys(skillRoles),
    ...Object.keys(userCfg.roles ?? {}),
    ...Object.keys(projectCfg.roles ?? {}),
  ]);

  for (const roleName of allRoleNames) {
    const base = skillRoles[roleName] ?? { backend: skillRoles.reviewer.backend };
    roles[roleName] = mergeRole(base, userCfg.roles?.[roleName], projectCfg.roles?.[roleName]);
  }

  const defaults = {
    timeout_sec:
      projectCfg.defaults?.timeout_sec ??
      userCfg.defaults?.timeout_sec ??
      DEFAULT_LIMITS.timeout_sec,
    max_rounds:
      projectCfg.defaults?.max_rounds === null
        ? 0
        : projectCfg.defaults?.max_rounds !== undefined
          ? projectCfg.defaults.max_rounds
          : userCfg.defaults?.max_rounds === null
            ? 0
            : userCfg.defaults?.max_rounds !== undefined
              ? userCfg.defaults.max_rounds
              : DEFAULT_LIMITS.max_rounds,
  };

  return {
    roles,
    defaults,
    sources: {
      skill_config_path: MODEL_CONFIG_PATH,
      user_config_path: userConfigPath,
      user_config_exists: userExists,
      project_config_path: projectConfigPath,
      project_config_exists: projectExists,
      ignored_untrusted_project_keys: ignoredKeys,
    },
  };
}

export interface ResolveRunInput {
  cwd?: string;
  role?: string;
  command?: CommandKind;
  backend?: string;
  model?: string;
  effort?: string;
  timeout_sec?: number;
  max_rounds?: number;
}

export interface ResolvedRunSettings {
  role: string;
  backend: string;
  model: string | null;
  effort: string | null;
  timeout_sec: number;
  max_rounds: number;
  backend_profile: DiscoveredBackend | null;
  role_prompt: ReturnType<typeof readRolePrompt> | null;
  output_schema:
    | { source: "user"; schema: Record<string, unknown> }
    | { source: "skill"; path: string }
    | null;
  config_sources: ResolvedConfig["sources"] & {
    fields: Record<RoleField | "prompt", RoleLayer | "cli" | "env" | "backend_profile" | "harness_default" | "dispatch">;
  };
}

export function resolveRunSettings(input: ResolveRunInput): ResolvedRunSettings {
  const skillRoles = loadSkillRoles();
  const merged = loadMergedConfig(input.cwd, skillRoles);
  const defaultRole = COMMAND_ROLES[input.command ?? "review-changes"];
  const role = input.role ?? defaultRole;
  const roleCfg = merged.roles[role] ?? mergeRole(skillRoles.reviewer);

  const envBackend = process.env.AGY_ORCH_BACKEND?.trim() || undefined;
  const envModel = process.env.AGY_ORCH_MODEL?.trim() || undefined;
  const envEffort = process.env.AGY_ORCH_EFFORT?.trim() || undefined;
  const envTimeoutRaw = process.env.AGY_ORCH_TIMEOUT_SEC?.trim();
  const envTimeout =
    envTimeoutRaw && Number.isFinite(Number(envTimeoutRaw)) && Number(envTimeoutRaw) > 0
      ? Number(envTimeoutRaw)
      : undefined;

  const roleBackend = roleCfg.backend;
  const backendName = input.backend ?? envBackend ?? roleBackend;
  const backendRole = backendName === roleBackend ? roleCfg : undefined;
  const backendDiscovered = getBackend(backendName);
  const backendDefaults = backendDiscovered?.profile.defaults;

  function select(key: "model" | "effort", envValue: string | undefined) {
    if (input[key] != null) return { value: input[key], source: "cli" } as const;
    if (envValue != null) return { value: envValue, source: "env" } as const;
    if (backendRole?.[key] != null) return { value: backendRole[key], source: backendRole.field_sources[key]! } as const;
    if (backendDefaults?.[key] != null) return { value: backendDefaults[key], source: "backend_profile" } as const;
    return { value: null, source: "harness_default" } as const;
  }
  const model = select("model", envModel);
  const effort = select("effort", envEffort);
  const promptRole = Object.hasOwn(skillRoles, role) ? role : defaultRole;
  const promptRef = skillRoles[promptRole].prompt;
  let rolePrompt: ReturnType<typeof readRolePrompt> | null = null;
  let promptSource: RoleLayer | "dispatch" = "skill";
  if (input.command === "dispatch") {
    rolePrompt = null;
    promptSource = "dispatch";
  } else if (Object.hasOwn(roleCfg, "prompt_text") && roleCfg.prompt_text !== undefined) {
    if (roleCfg.prompt_text === null) {
      rolePrompt = null;
      promptSource = "user";
    } else if (typeof roleCfg.prompt_text === "string" && roleCfg.prompt_text.trim().length > 0) {
      rolePrompt = {
        path: `${merged.sources.user_config_path}#roles.${role}.prompt_text`,
        text: roleCfg.prompt_text,
      };
      promptSource = "user";
    } else {
      rolePrompt = promptRef !== null ? readRolePrompt(promptRole, promptRef) : null;
      promptSource = "skill";
    }
  } else {
    rolePrompt = promptRef !== null ? readRolePrompt(promptRole, promptRef) : null;
    promptSource = "skill";
  }

  let outputSchema: ResolvedRunSettings["output_schema"] = null;
  if (input.command !== "dispatch") {
    if (roleCfg.output_schema !== undefined && roleCfg.output_schema !== null) {
      const check = validateJsonSchemaDefinition(roleCfg.output_schema);
      if (!check.ok) {
        throw new ModelConfigError(`Invalid output_schema for role '${role}': ${check.errors.join("; ")}`);
      }
      outputSchema = { source: "user", schema: roleCfg.output_schema };
    } else {
      outputSchema = {
        source: "skill",
        path: path.join(
          BUNDLED_SCHEMAS_DIR,
          input.command === "delegate" ? "delegate-output.schema.json" : "review-output.schema.json"
        ),
      };
    }
  }

  const timeout_sec =
    input.timeout_sec ??
    envTimeout ??
    roleCfg.timeout_sec ??
    backendDefaults?.timeout_sec ??
    merged.defaults.timeout_sec;
  const max_rounds =
    input.max_rounds !== undefined
      ? input.max_rounds
      : roleCfg.max_rounds === null
        ? 0
        : roleCfg.max_rounds !== undefined
          ? roleCfg.max_rounds
          : merged.defaults.max_rounds;

  return {
    role,
    backend: backendName,
    model: model.value,
    effort: effort.value,
    timeout_sec,
    max_rounds,
    backend_profile: backendDiscovered,
    role_prompt: rolePrompt,
    output_schema: outputSchema,
    config_sources: {
      ...merged.sources,
      fields: {
        backend: input.backend != null ? "cli" : envBackend ? "env" : roleCfg.field_sources.backend,
        model: model.source,
        effort: effort.source,
        prompt: promptSource,
      },
    },
  };
}
