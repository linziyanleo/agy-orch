import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  clearAcpCatalogCache,
  mergeCodexCatalog,
  parseAcpSessionCatalog,
  parsePiModelsOutput,
} from "../sidecars/agy_orch_panel/acp-catalog.mjs";
import { createPanelServer } from "../sidecars/agy_orch_panel/main.mjs";
import { buildBackendArgs } from "../skills/agy-orch/scripts/runtime/backend-runner.ts";
import { getBackend } from "../skills/agy-orch/scripts/runtime/config.ts";

function tempDir(t: test.TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-orch-acp-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeExecutable(filePath: string, content: string): string {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, { encoding: "utf8", mode: 0o755 });
  return filePath;
}

test("ACP catalog parser correlates per-model efforts, merges Codex app-server + ACP, and parses pi fallback", () => {
  // 1. Antigravity ACP session/new shape with per-model effort variants
  const agyParsed = parseAcpSessionCatalog(
    {
      sessionId: "s-agy-1",
      configOptions: [
        {
          id: "model",
          category: "model",
          currentValue: "gemini-4-neon",
          options: [
            { value: "gemini-4-neon", name: "Gemini 4 Neon" },
            { value: "claude-opus-5-5", name: "Claude Opus 5.5" },
            { value: "gemini-pro-orchestrator", name: "Orchestrator" },
          ],
        },
        {
          id: "thought_level",
          category: "thought_level",
          currentValue: "high",
          options: [
            { value: "low", name: "Low" },
            { value: "medium", name: "Medium" },
            { value: "high", name: "High" },
            { value: "xhigh", name: "Extra High" },
          ],
        },
        {
          id: "mode",
          category: "mode",
          currentValue: "default",
          options: [
            { value: "default", name: "Default" },
            { value: "auto", name: "Auto" },
          ],
        },
      ],
      models: {
        currentModelId: "gemini-4-neon-high",
        availableModels: [
          { modelId: "gemini-4-neon-low", name: "Gemini 4 Neon (Low)" },
          { modelId: "gemini-4-neon-medium", name: "Gemini 4 Neon (Medium)" },
          { modelId: "gemini-4-neon-high", name: "Gemini 4 Neon (High)" },
          { modelId: "gemini-4-neon-xhigh", name: "Gemini 4 Neon (Extra High)" },
          { modelId: "claude-opus-5-5-low", name: "Claude Opus 5.5 (Low)" },
          { modelId: "claude-opus-5-5-medium", name: "Claude Opus 5.5 (Medium)" },
          { modelId: "claude-opus-5-5-high", name: "Claude Opus 5.5 (High)" },
          { modelId: "gemini-pro-orchestrator", name: "Orchestrator" },
        ],
      },
    },
    { agentInfo: { name: "agy", version: "1.5.28" } },
  );

  assert.equal(agyParsed.available, true);
  assert.equal(agyParsed.protocol, "acp");
  const neon = agyParsed.models.find((m: { id: string }) => m.id === "gemini-4-neon");
  const opus = agyParsed.models.find((m: { id: string }) => m.id === "claude-opus-5-5");
  const orch = agyParsed.models.find((m: { id: string }) => m.id === "gemini-pro-orchestrator");
  assert.deepEqual(neon?.efforts, ["low", "medium", "high", "xhigh"]);
  assert.deepEqual(opus?.efforts, ["low", "medium", "high"]);
  assert.deepEqual(orch?.efforts, []);
  assert.equal(agyParsed.defaults.model, "gemini-4-neon");
  assert.equal(agyParsed.defaults.effort, "high");

  // 2. Codex app-server + codex-acp merge preserves live models and marks ACP available
  const merged = mergeCodexCatalog(
    [
      {
        id: "gpt-6.2-sol",
        label: "GPT-6.2-Sol",
        efforts: ["low", "medium", "high", "ultra"],
        defaultEffort: "high",
        isDefault: true,
      },
    ],
    { model: "gpt-6.2-sol", effort: "high" },
    {
      available: true,
      binaryPath: "/usr/local/bin/codex-acp",
      models: [
        { id: "group/default", label: "Default Group", efforts: [] },
        { id: "gpt-5.3-codex", label: "GPT-5.3-Codex", efforts: ["low", "high"] },
      ],
      efforts: ["low", "high"],
    },
  );
  assert.equal(merged.protocol, "acp+app-server");
  assert.equal(merged.acpAvailable, true);
  assert.equal(merged.models.some((m: { id: string }) => m.id === "gpt-6.2-sol"), true);
  assert.equal(merged.models.some((m: { id: string }) => m.id === "gpt-5.3-codex"), true);
  assert.equal(merged.models.some((m: { id: string }) => m.id === "group/default"), false);

  // 3. pi --list-models fallback parser
  const piParsed = parsePiModelsOutput(
    [
      "provider   model                  context  max-out  thinking  images",
      "anthropic  claude-sonnet-4-5      200K     64K      yes       yes",
      "openai     gpt-4o-mini            128K     16K      no        yes",
    ].join("\n"),
    "  --thinking <level>  Set thinking level: off, minimal, low, medium, high, xhigh",
  );
  assert.equal(piParsed.models.length, 2);
  assert.equal(piParsed.models[0].id, "anthropic/claude-sonnet-4-5");
  assert.deepEqual(piParsed.models[0].efforts, ["off", "minimal", "low", "medium", "high", "xhigh"]);
  assert.equal(piParsed.models[1].id, "openai/gpt-4o-mini");
  assert.deepEqual(piParsed.models[1].efforts, []);
});

test("Codex createThread preserves explicit effort over server default, supports attachments + computerUse, and keeps empty reasoning non-expandable", async (t) => {
  const base = tempDir(t);
  const repoDir = path.join(base, "repo");
  const stateDir = path.join(base, "state");
  const configDir = path.join(base, "config");
  const recordPath = path.join(base, "rpc-log.jsonl");
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });

  const mockCodex = writeExecutable(
    path.join(base, "mock-codex"),
    `#!${process.execPath}
const fs = require("node:fs");
const readline = require("node:readline");
const logPath = ${JSON.stringify(recordPath)};
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");

if (process.argv.includes("--version")) {
  console.log("codex-cli 0.175.0");
  process.exit(0);
}

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  fs.appendFileSync(logPath, JSON.stringify(msg) + "\\n");
  if (msg.method === "initialize") {
    send({ id: msg.id, result: { userAgent: "mock-codex/0.175.0" } });
  } else if (msg.method === "model/list") {
    send({
      id: msg.id,
      result: {
        data: [
          {
            id: "gpt-6.2-sol",
            displayName: "GPT-6.2-Sol",
            isDefault: true,
            defaultReasoningEffort: "high",
            supportedReasoningEfforts: [
              { reasoningEffort: "low" },
              { reasoningEffort: "medium" },
              { reasoningEffort: "high" },
              { reasoningEffort: "ultra" },
            ],
          },
        ],
      },
    });
  } else if (msg.method === "config/read") {
    send({
      id: msg.id,
      result: { config: { model: "gpt-6.2-sol", model_reasoning_effort: "ultra" } },
    });
  } else if (msg.method === "thread/start") {
    // Deliberately return global default reasoningEffort: "ultra" to verify chosen effort ("low") is NEVER overwritten!
    send({
      id: msg.id,
      result: {
        thread: { id: "thr-effort-check" },
        model: msg.params.model || "gpt-6.2-sol",
        reasoningEffort: "ultra",
        sandbox: msg.params.sandbox || "read-only",
        approvalPolicy: msg.params.approvalPolicy || "on-request",
      },
    });
  } else if (msg.method === "turn/start") {
    const turnId = "turn-att-1";
    send({ id: msg.id, result: { turn: { id: turnId, status: "inProgress" } } });
    send({ method: "turn/started", params: { threadId: msg.params.threadId, turn: { id: turnId } } });
    // Emit an empty reasoning block (redacted / no body) AND a normal agent message
    send({
      method: "item/completed",
      params: {
        threadId: msg.params.threadId,
        turnId,
        item: { id: "rsn-empty", type: "reasoning", summary: [], content: [] },
      },
    });
    send({
      method: "item/completed",
      params: {
        threadId: msg.params.threadId,
        turnId,
        item: { id: "msg-1", type: "agentMessage", text: "Attachments received." },
      },
    });
    send({
      method: "turn/completed",
      params: { threadId: msg.params.threadId, turn: { id: turnId, status: "completed" } },
    });
  } else if (msg.method === "thread/list") {
    send({ id: msg.id, result: { data: [] } });
  } else if (msg.id !== undefined) {
    send({ id: msg.id, result: {} });
  }
});
`,
  );

  const prevEnv: Record<string, string | undefined> = {
    AGY_ORCH_STATE_DIR: process.env.AGY_ORCH_STATE_DIR,
    AGY_ORCH_CONFIG_DIR: process.env.AGY_ORCH_CONFIG_DIR,
    ANTIGRAVITY_EXECUTABLE_DATA_DIR: process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR,
  };
  process.env.AGY_ORCH_STATE_DIR = stateDir;
  process.env.AGY_ORCH_CONFIG_DIR = configDir;
  process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR = stateDir;
  t.after(() => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    clearAcpCatalogCache();
  });

  const panel = createPanelServer({
    token: "tok-test",
    isStandalone: true,
    codexBinaryPath: mockCodex,
  });
  const port = await panel.listen();
  t.after(() => panel.close());

  const headers = { "Content-Type": "application/json", "X-Sidecar-Token": "tok-test" };

  // 1. Create Codex thread with effort: "low" & computerUse: true
  const createRes = await fetch(`http://127.0.0.1:${port}/api/codex/threads`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      backend: "codex",
      cwd: repoDir,
      model: "gpt-6.2-sol",
      effort: "low",
      sandbox: "workspace-write",
      approvalPolicy: "on-request",
      computerUse: true,
    }),
  });
  assert.equal(createRes.status, 201);
  const { thread } = (await createRes.json()) as {
    thread: { threadId: string; effort: string; computerUse: boolean; model: string };
  };
  assert.equal(thread.effort, "low", "Chosen effort 'low' must NOT be overwritten by server reasoningEffort 'ultra'");
  assert.equal(thread.computerUse, true);
  assert.equal(thread.model, "gpt-6.2-sol");

  // 2. Upload PNG attachment via base64 + attach local file path
  const pngBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const upImgRes = await fetch(`http://127.0.0.1:${port}/api/attachments/upload`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: "screen.png",
      mimeType: "image/png",
      dataBase64: pngBytes.toString("base64"),
    }),
  });
  assert.equal(upImgRes.status, 201);
  const { attachment: imgAtt } = (await upImgRes.json()) as {
    attachment: { id: string; kind: string; path: string; url: string };
  };
  assert.equal(imgAtt.kind, "image");
  assert.ok(imgAtt.url.startsWith("/api/attachments/att-"));

  // Serve back uploaded image via GET /api/attachments/:id
  const serveRes = await fetch(`http://127.0.0.1:${port}${imgAtt.url}`);
  assert.equal(serveRes.status, 200);
  assert.equal(serveRes.headers.get("content-type"), "image/png");
  assert.equal((await serveRes.arrayBuffer()).byteLength, pngBytes.byteLength);

  // Local file path attachment
  const notePath = path.join(repoDir, "notes.txt");
  fs.writeFileSync(notePath, "hello attachment\n", "utf8");
  const upFileRes = await fetch(`http://127.0.0.1:${port}/api/attachments/upload`, {
    method: "POST",
    headers,
    body: JSON.stringify({ path: notePath, cwd: repoDir }),
  });
  assert.equal(upFileRes.status, 201);
  const { attachment: fileAtt } = (await upFileRes.json()) as {
    attachment: { kind: string; path: string; name: string };
  };
  assert.equal(fileAtt.kind, "file");
  assert.equal(fileAtt.name, "notes.txt");

  // 3. Start turn with attachments and verify RPC wire payloads + empty reasoning block
  const turnRes = await fetch(`http://127.0.0.1:${port}/api/codex/threads/${thread.threadId}/turns`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      text: "Check attached screenshot and notes",
      attachments: [imgAtt, fileAtt],
      computerUse: true,
    }),
  });
  assert.equal(turnRes.status, 200);

  // Give notification events a brief moment to land
  await new Promise((r) => setTimeout(r, 150));
  const detailRes = await fetch(`http://127.0.0.1:${port}/api/codex/threads/${thread.threadId}`);
  const { thread: detail } = (await detailRes.json()) as {
    thread: {
      effort: string;
      turns: Array<{
        role: string;
        attachments?: Array<{ kind: string }>;
        blocks?: Array<{ kind: string; fullText?: string; summary?: string }>;
      }>;
    };
  };
  assert.equal(detail.effort, "low");
  const userTurn = detail.turns.find((x) => x.role === "user");
  assert.equal(userTurn?.attachments?.length, 2);
  const assistantTurn = detail.turns.find((x) => x.role === "assistant");
  const reasoningBlock = assistantTurn?.blocks?.find((b) => b.kind === "reasoning");
  assert.ok(reasoningBlock, "Expected empty reasoning block to be present");
  assert.equal(reasoningBlock?.fullText, "", "Empty reasoning must have empty fullText so UI refuses expansion");

  // Verify RPC frames sent to mock Codex
  const rpcLines = fs
    .readFileSync(recordPath, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  const threadStart = rpcLines.find((r) => r.method === "thread/start");
  assert.equal(threadStart?.params?.config?.model_reasoning_effort, "low");
  assert.equal(threadStart?.params?.config?.features?.computer_use, true);
  const turnStart = rpcLines.find((r) => r.method === "turn/start");
  assert.equal(turnStart?.params?.effort, "low");
  assert.ok(turnStart?.params?.input?.some((i: { type: string }) => i.type === "localImage"));
  assert.ok(turnStart?.params?.input?.some((i: { type: string }) => i.type === "mention"));
});

test("Universal ACP v1 supervisor discovers custom ACP agent models/efforts, streams turns, and handles approvals", async (t) => {
  const base = tempDir(t);
  const repoDir = path.join(base, "repo");
  const stateDir = path.join(base, "state");
  const configDir = path.join(base, "config");
  const backendsDir = path.join(configDir, "backends");
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(backendsDir, { recursive: true });

  const mockAcpBin = writeExecutable(
    path.join(base, "mock-acp-agent"),
    `#!${process.execPath}
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...obj }) + "\\n");

let pendingPromptId = null;
let pendingSessionId = null;

rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    send({
      id: msg.id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: "mock-acp", version: "1.0.0" },
        agentCapabilities: { promptCapabilities: { image: true } },
      },
    });
  } else if (msg.method === "session/new") {
    send({
      id: msg.id,
      result: {
        sessionId: "acp-sess-42",
        configOptions: [
          {
            id: "model",
            category: "model",
            currentValue: "mock-pro",
            options: [
              { value: "mock-pro", name: "Mock Pro" },
              { value: "mock-lite", name: "Mock Lite" },
            ],
          },
          {
            id: "thought_level",
            category: "thought_level",
            currentValue: "medium",
            options: [
              { value: "low", name: "Low" },
              { value: "medium", name: "Medium" },
              { value: "high", name: "High" },
            ],
          },
        ],
      },
    });
  } else if (msg.method === "session/set_config_option") {
    send({ id: msg.id, result: {} });
  } else if (msg.method === "session/prompt") {
    pendingPromptId = msg.id;
    pendingSessionId = msg.params.sessionId;
    const hasImage = Array.isArray(msg.params.prompt) && msg.params.prompt.some((b) => b.type === "image");
    send({
      method: "session/update",
      params: {
        sessionId: pendingSessionId,
        update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Inspecting request..." } },
      },
    });
    // Ask client permission before finishing
    send({
      id: 9001,
      method: "session/request_permission",
      params: {
        sessionId: pendingSessionId,
        toolCall: { title: "echo ok", kind: "execute" },
        options: [
          { optionId: "opt-allow", name: "Allow", kind: "allow_once" },
          { optionId: "opt-deny", name: "Deny", kind: "reject_once" },
        ],
      },
    });
    global.__hasImage = hasImage;
  } else if (msg.id === 9001 && msg.result) {
    send({
      method: "session/update",
      params: {
        sessionId: pendingSessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "ACP done (image=" + String(Boolean(global.__hasImage)) + ")" },
        },
      },
    });
    send({ id: pendingPromptId, result: { stopReason: "end_turn" } });
  }
});
`,
  );

  fs.writeFileSync(
    path.join(backendsDir, "mock_acp.json"),
    JSON.stringify({
      name: "mock_acp",
      display_name: "Mock ACP Agent",
      active: false,
      binary: mockAcpBin,
      output_protocol: "jsonl-generic",
      capabilities: { model: true, effort: true, acp: true },
      acp: { args: ["--acp"] },
      defaults: { timeout_sec: 300 },
      exec: { base_args: [], prompt_mode: "arg" },
      resume: { supported: false },
    }),
  );

  const prevEnv: Record<string, string | undefined> = {
    AGY_ORCH_STATE_DIR: process.env.AGY_ORCH_STATE_DIR,
    AGY_ORCH_CONFIG_DIR: process.env.AGY_ORCH_CONFIG_DIR,
    ANTIGRAVITY_EXECUTABLE_DATA_DIR: process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR,
  };
  process.env.AGY_ORCH_STATE_DIR = stateDir;
  process.env.AGY_ORCH_CONFIG_DIR = configDir;
  process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR = stateDir;
  clearAcpCatalogCache();
  t.after(() => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    clearAcpCatalogCache();
  });

  const panel = createPanelServer({ token: "tok-acp", isStandalone: true });
  const port = await panel.listen();
  t.after(() => panel.close());
  const headers = { "Content-Type": "application/json", "X-Sidecar-Token": "tok-acp" };

  // 1. Live ACP catalog discovery via /api/codex/models?backend=mock_acp&refresh=1
  const catRes = await fetch(`http://127.0.0.1:${port}/api/codex/models?backend=mock_acp&refresh=1`, { headers });
  assert.equal(catRes.status, 200);
  const catData = (await catRes.json()) as {
    catalog: { protocol: string; models: Array<{ id: string; efforts: string[] }> };
  };
  assert.equal(catData.catalog.protocol, "acp");
  assert.deepEqual(
    catData.catalog.models.map((m) => m.id),
    ["mock-pro", "mock-lite"],
  );
  assert.deepEqual(catData.catalog.models[0].efforts, ["low", "medium", "high"]);

  // 2. Create interactive ACP thread
  const createRes = await fetch(`http://127.0.0.1:${port}/api/codex/threads`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      backend: "mock_acp",
      cwd: repoDir,
      model: "mock-pro",
      effort: "high",
      sandbox: "workspace-write",
    }),
  });
  assert.equal(createRes.status, 201);
  const { thread } = (await createRes.json()) as {
    thread: { threadId: string; backend: string; protocol: string; model: string; effort: string };
  };
  assert.equal(thread.backend, "mock_acp");
  assert.equal(thread.protocol, "acp");
  assert.equal(thread.model, "mock-pro");
  assert.equal(thread.effort, "high");

  // 3. Upload image & start turn -> triggers ACP permission -> approve -> receives final answer
  const pngB64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const upRes = await fetch(`http://127.0.0.1:${port}/api/attachments/upload`, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "img.png", mimeType: "image/png", dataBase64: pngB64 }),
  });
  const { attachment } = (await upRes.json()) as { attachment: { path: string; kind: string; name: string; mimeType: string } };

  const turnRes = await fetch(`http://127.0.0.1:${port}/api/codex/threads/${thread.threadId}/turns`, {
    method: "POST",
    headers,
    body: JSON.stringify({ text: "Analyze image", attachments: [attachment] }),
  });
  assert.equal(turnRes.status, 200);

  // Wait for permission request to arrive
  let detail: {
    status: string;
    pendingApprovals: Array<{ approvalId: string }>;
    turns: Array<{ role: string; blocks?: Array<{ kind: string; text?: string; fullText?: string }> }>;
  } | null = null;
  for (let i = 0; i < 30; i++) {
    const r = await fetch(`http://127.0.0.1:${port}/api/codex/threads/${thread.threadId}`);
    detail = ((await r.json()) as { thread: typeof detail }).thread;
    if (detail && detail.pendingApprovals.length > 0) break;
    await new Promise((res) => setTimeout(res, 50));
  }
  assert.ok(detail && detail.pendingApprovals.length === 1, "Expected ACP session/request_permission approval");

  // Approve permission
  const apprRes = await fetch(
    `http://127.0.0.1:${port}/api/codex/threads/${thread.threadId}/approvals/${detail.pendingApprovals[0].approvalId}`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ decision: "allow" }),
    },
  );
  assert.equal(apprRes.status, 200);

  // Wait for turn completion
  for (let i = 0; i < 30; i++) {
    const r = await fetch(`http://127.0.0.1:${port}/api/codex/threads/${thread.threadId}`);
    detail = ((await r.json()) as { thread: typeof detail }).thread;
    if (detail && detail.status === "idle") break;
    await new Promise((res) => setTimeout(res, 50));
  }
  assert.equal(detail?.status, "idle");
  const assistantTurn = detail?.turns.find((x) => x.role === "assistant");
  const mdBlock = assistantTurn?.blocks?.find((b) => b.kind === "markdown");
  assert.equal(mdBlock?.text, "ACP done (image=true)");
});

test("buildBackendArgs appends --enable computer_use only for Codex when requested, and POST /api/runs/start dispatches task", async (t) => {
  const codex = getBackend("codex");
  const agy = getBackend("agy");
  assert.ok(codex && agy);

  const withCu = buildBackendArgs({
    backend: codex,
    model: "gpt-6.2-sol",
    effort: "low",
    sandbox: "workspace-write",
    effectiveCwd: process.cwd(),
    prompt: "hello",
    computerUse: true,
    schemaPath: "",
    lastMessagePath: "/tmp/last.txt",
    resumeSessionId: null,
  });
  const idx = withCu.indexOf("--enable");
  assert.ok(idx >= 0 && withCu[idx + 1] === "computer_use", `Expected --enable computer_use in ${JSON.stringify(withCu)}`);

  const withoutCu = buildBackendArgs({
    backend: codex,
    model: "gpt-6.2-sol",
    effort: "low",
    sandbox: "workspace-write",
    effectiveCwd: process.cwd(),
    prompt: "hello",
    computerUse: false,
    schemaPath: "",
    lastMessagePath: "/tmp/last.txt",
    resumeSessionId: null,
  });
  assert.equal(withoutCu.includes("computer_use"), false);

  const nonCodexCu = buildBackendArgs({
    backend: agy,
    model: "gemini-4-neon",
    effort: "high",
    sandbox: "read-only",
    effectiveCwd: process.cwd(),
    prompt: "hello",
    computerUse: true,
    schemaPath: "",
    lastMessagePath: "",
    resumeSessionId: null,
  });
  assert.equal(nonCodexCu.includes("computer_use"), false);

  // End-to-end POST /api/runs/start with a mock CLI backend
  const base = tempDir(t);
  const repoDir = path.join(base, "repo");
  const stateDir = path.join(base, "state");
  const configDir = path.join(base, "config");
  const backendsDir = path.join(configDir, "backends");
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(backendsDir, { recursive: true });
  const noteFile = path.join(repoDir, "input.txt");
  fs.writeFileSync(noteFile, "payload", "utf8");

  fs.writeFileSync(
    path.join(backendsDir, "mock_task_cli.json"),
    JSON.stringify({
      name: "mock_task_cli",
      display_name: "Mock Task CLI",
      active: false,
      binary: process.execPath,
      output_protocol: "plain-text",
      capabilities: { model: false, effort: false, sandbox: false, resume: false, output_schema: false, worktree: false, image: false },
      defaults: { timeout_sec: 60 },
      exec: { base_args: ["-e", "console.log('TASK_OK')"], prompt_mode: "arg" },
      resume: { supported: false },
    }),
  );

  const prevEnv: Record<string, string | undefined> = {
    AGY_ORCH_STATE_DIR: process.env.AGY_ORCH_STATE_DIR,
    AGY_ORCH_CONFIG_DIR: process.env.AGY_ORCH_CONFIG_DIR,
    ANTIGRAVITY_EXECUTABLE_DATA_DIR: process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR,
  };
  process.env.AGY_ORCH_STATE_DIR = stateDir;
  process.env.AGY_ORCH_CONFIG_DIR = configDir;
  process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR = stateDir;
  t.after(() => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const panel = createPanelServer({ token: "tok-run", isStandalone: true });
  const port = await panel.listen();
  t.after(() => panel.close());

  const startRes = await fetch(`http://127.0.0.1:${port}/api/runs/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Sidecar-Token": "tok-run" },
    body: JSON.stringify({
      command: "dispatch",
      cwd: repoDir,
      backend: "mock_task_cli",
      prompt: "Run verification",
      attachments: [{ id: "f1", name: "input.txt", path: noteFile, kind: "file" }],
    }),
  });
  assert.equal(startRes.status, 201);
  const startData = (await startRes.json()) as { ok: boolean; runId: string; run: { runId: string } };
  assert.equal(startData.ok, true);
  assert.ok(startData.runId.startsWith("run-"));
});

test("DSH ACP restores its persisted session and rejects unsupported read-only access", async (t) => {
  const { AcpSupervisor } = await import("../sidecars/agy_orch_panel/acp-supervisor.mjs");
  const root = tempDir(t);
  const log = path.join(root, "requests");
  const binary = writeExecutable(path.join(root, "dsh"), `#!${process.execPath}
const fs = require("node:fs");
const rl = require("node:readline").createInterface({ input: process.stdin });
rl.on("line", line => {
  const {id, method, params} = JSON.parse(line);
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({method, params, args:process.argv.slice(2)}) + "\\n");
  const result = method === "initialize" ? {protocolVersion:1, agentCapabilities:{sessionCapabilities:{resume:{}}}}
    : method === "session/new" ? {sessionId:"dsh-1"}
    : method === "session/prompt" ? {stopReason:"end_turn"} : {};
  console.log(JSON.stringify({jsonrpc:"2.0", id, result}));
});
`);
  const env = { AGY_ORCH_CONFIG_DIR: root, AGY_ORCH_STATE_DIR: root, ANTIGRAVITY_EXECUTABLE_DATA_DIR: root };
  for (const [key, value] of Object.entries(env)) {
    const saved = process.env[key];
    process.env[key] = value;
    t.after(() => { if (saved === undefined) delete process.env[key]; else process.env[key] = saved; });
  }
  const profile = getBackend("dsh")!.profile;
  fs.mkdirSync(path.join(root, "backends"));
  fs.writeFileSync(path.join(root, "backends/dsh.json"), JSON.stringify({ ...profile, binary }));
  const first = new AcpSupervisor();
  const opts = { backend: "dsh", cwd: root };
  await assert.rejects(first.createThread({ ...opts, sandbox: "read-only" }), /cannot enforce read-only/);
  const thread = await first.createThread(opts);
  await first.shutdown();
  const second = new AcpSupervisor();
  try {
    await assert.rejects(second.startTurn(thread.threadId, { text: "test", sandbox: "read-only" }), /read-only/);
    await second.startTurn(thread.threadId, { text: "test" });
    const calls = fs.readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line));
    assert.deepEqual(calls[0].args, ["--profile", "acp"]);
    assert.equal(calls.filter(c => c.method === "session/new").length, 1);
    assert.equal(calls.find(c => c.method === "session/resume").params.sessionId, "dsh-1");
  } finally {
    await second.shutdown();
  }
});
