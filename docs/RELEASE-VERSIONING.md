# agy-orch 版本号迭代与发布规范（Release & Versioning Specification）

本文档定义 `agy-orch` 的语义化版本号（SemVer）规则、版本号单一真相同步清单、标准发版流程、GitHub Release 清单（`latest.json`）兼容性声明以及线上热更新与回滚策略。

---

## 1. SemVer 版本号规则

`agy-orch` 严格遵循 [Semantic Versioning 2.0.0](https://semver.org/)，版本号格式为：

```text
MAJOR.MINOR.PATCH[-PRERELEASE]
```

### 1.1 正式版递增规则

| 变更位 | 适用场景 | 示例 |
| --- | --- | --- |
| `MAJOR` | 不兼容的架构/协议/配置格式破坏性变更（如 CLI 命令契约或 `config.json` Schema 破坏性升级） | `1.0.0` → `2.0.0` |
| `MINOR` | 向下兼容的新功能、新内置后端、Orch 控制台显著交互/面板能力增强 | `0.1.0` → `0.2.0` |
| `PATCH` | 向下兼容的 Bug 修复、热更新/安全加固、文档或 UI 细节修正 | `0.2.0` → `0.2.1` |

> **0.y.z 阶段约定**：在 `1.0.0` 正式版之前，`MINOR` 用于常规功能里程碑发布，`PATCH` 用于缺陷修复与小幅改进；如引入影响用户手工配置的变更，必须在 `CHANGELOG.md` 中显式标注迁移说明。

### 1.2 预发布版本约定（Prerelease）

用于灰度验证、大版本重构或新协议尝鲜，格式如下：

- **Alpha**：`X.Y.Z-alpha.N`（内部早期验证，如 `0.3.0-alpha.1`）
- **Beta**：`X.Y.Z-beta.N`（公开测试，如 `0.3.0-beta.1`）
- **Release Candidate**：`X.Y.Z-rc.N`（发版候选，如 `0.3.0-rc.1`）

**通道隔离说明**：
- Git 标签含 `-` 后缀（如 `v0.3.0-rc.1`）时，`.github/workflows/release.yml` 会自动将 GitHub Release 标记为 **Pre-release**，并在 `latest.json` 中写入对应 `channel`（`alpha` / `beta` / `rc` / `prerelease`）。
- GitHub 官方端点 `/releases/latest/download/latest.json` **仅指向最新稳定版（Non-prerelease）**，因此预发布版本不会误推给稳定通道用户的自动检测与一键热更新。
- SemVer 优先级顺序：`0.3.0-alpha.1 < 0.3.0-beta.1 < 0.3.0-rc.1 < 0.3.0`。

---

## 2. 版本号单一真相与同步清单

每次发布前，以下 4 处版本号必须严格一致（不能存在部分更新）：

| 位置 | 格式要求 | 校验机制 |
| --- | --- | --- |
| `package.json` → `version` | `X.Y.Z[-prerelease]`（无 `v` 前缀） | `scripts/release-pack.mjs`、`ci.yml`、`tests/promo-packaging.test.ts` |
| `plugin.json` → `version` | 与 `package.json` 完全一致 | `scripts/release-pack.mjs`、`ci.yml`、`tests/promo-packaging.test.ts` |
| `CHANGELOG.md` → `## X.Y.Z - YYYY-MM-DD` | 对应版本变更条目（`- ...`） | `scripts/release-pack.mjs` 自动摘取写入 `latest.json` 与 Release 正文 |
| Git Tag → `vX.Y.Z[-prerelease]` | `v` + `package.json` 版本号 | `.github/workflows/release.yml` 与 `--expect-tag` 强校验 |

> **禁止**仅修改 `plugin.json` 或仅打 Git Tag 而不更新 `package.json` 与 `CHANGELOG.md`；任何不一致都会在 `release-pack.mjs` 和 `release.yml` 中直接阻断发布。

---

## 3. 标准发版流程

按以下顺序执行发版（以发布 `0.2.0` 为例）：

1. **同步版本号**
   - 更新 `package.json` 的 `"version": "0.2.0"`。
   - 更新 `plugin.json` 的 `"version": "0.2.0"`。
2. **编写变更日志**
   - 在 `CHANGELOG.md` 顶部新增 `## 0.2.0 - YYYY-MM-DD` 章节，使用清晰的 `- ` 条目列出核心变更（这些条目将自动写入 `latest.json` 的 `changelog` 字段并展示在 Orch 控制台设置面板与 GitHub Release 正文中）。
3. **构建前端并校验一致性**
   ```bash
   npm --prefix web-src ci
   npm --prefix web-src run typecheck
   npm run build:web
   ```
4. **运行全量测试**
   ```bash
   npm test
   ```
5. **本地打包预检与校验**
   ```bash
   npm run release:pack
   # 验证 SHA-256 与 latest.json 内容
   (cd dist/release && sha256sum -c SHA256SUMS.txt)
   cat dist/release/latest.json
   # 预检通过后清理临时产物（dist/ 已在 .gitignore 中忽略）
   rm -rf dist/
   ```
6. **提交发版变更并打 Tag 推送**
   ```bash
   git add package.json plugin.json CHANGELOG.md sidecars/agy_orch_panel/web/
   git commit -m "chore(release): v0.2.0"
   git push origin main
   git tag -a v0.2.0 -m "Release v0.2.0"
   git push origin v0.2.0
   ```
7. **触发 CI/CD 并验收 GitHub Release**
   - 推送 `v*.*.*` Tag 会自动触发 `.github/workflows/release.yml`（也支持在 GitHub Actions 页面通过 `workflow_dispatch` 手动补发）。
   - 工作流依次完成：版本号与 Tag 强校验 → `web-src` 类型检查与构建 → `npm test` → `release-pack.mjs` 打包 → 创建/更新 GitHub Release 并上传以下三个资产：
     - `agy-orch-v0.2.0.tar.gz`
     - `latest.json`
     - `SHA256SUMS.txt`
   - 发版完成后，在本机执行验证：
     ```bash
     node ~/.gemini/antigravity/agy-orch-repo/scripts/install.mjs upgrade --check
     ```
     或在 Antigravity 的 Orch 控制台点击「检查更新」确认显示 `v0.1.0 → v0.2.0`、变更摘要及一键热更新链路正常。

---

## 4. `latest.json` 清单与兼容性声明字段

每次发布生成的 `latest.json` 结构如下（`schemaVersion: 1`）：

```json
{
  "schemaVersion": 1,
  "name": "agy-orch",
  "channel": "stable",
  "version": "0.2.0",
  "tag": "v0.2.0",
  "releasedAt": "2026-12-11T00:00:00.000Z",
  "minNodeVersion": "22.18.0",
  "minAntigravityVersion": "2.34.0",
  "minInsidersBuild": "20261101000000",
  "changelog": ["..."],
  "releaseBundle": {
    "filename": "agy-orch-v0.2.0.tar.gz",
    "bytes": 123456,
    "sha256": "<64-hex>",
    "url": "https://github.com/linziyanleo/agy-orch/releases/download/v0.2.0/agy-orch-v0.2.0.tar.gz"
  },
  "releaseUrl": "https://github.com/linziyanleo/agy-orch/releases/tag/v0.2.0"
}
```

### 兼容性字段说明

| 字段 | 来源与作用 |
| --- | --- |
| `minNodeVersion` | 默认从 `package.json` 的 `engines.node` 解析（当前为 `22.18.0`，推荐 Node 24 LTS）。客户端检测更新和热更新时**强制校验**本机 `process.version >= minNodeVersion`；若不满足，`compatible` 置为 `false` 并返回明确提示，直接阻断升级（`INCOMPATIBLE_RUNTIME`）。 |
| `minAntigravityVersion` | 声明建议的最低 Antigravity 客户端版本（可通过 `package.json` 的 `agyOrch.minAntigravityVersion` 或 `--min-antigravity` 覆盖）。 |
| `minInsidersBuild` | 声明兼容的 Antigravity Insiders 最低构建号（可通过 `package.json` 的 `agyOrch.minInsidersBuild` 或 `--min-insiders-build` 覆盖）。 |

---

## 5. 线上热更新安全边界与回滚策略

### 5.1 安全校验链路

1. **来源白名单**：
   - 清单请求与归档下载均采用手动重定向检查（`redirect: "manual"`），每一跳仅允许访问 `https://github.com/linziyanleo/agy-orch/releases/...`、`https://api.github.com/repos/linziyanleo/agy-orch/releases/...`（仅清单回退）、以及 GitHub Release 资产重定向域 `https://objects.githubusercontent.com/...` / `https://release-assets.githubusercontent.com/...`。
   - 仅当显式配置环境变量 `AGY_ORCH_UPDATE_MANIFEST_URL` 或 `AGY_ORCH_LOOPBACK_UPDATE_ORIGIN` 时，才允许访问对应的 `http://127.0.0.1:<port>` 本地测试回环源。
2. **完整性与路径校验**：
   - 归档下载完成后，先校验字节数及 **SHA-256 摘要**（常量时间比对 `timingSafeEqual`）；任何不匹配均直接拒绝（`CHECKSUM_MISMATCH`），绝不解压。
   - 解压前扫描 `tar -tzf` 条目，拒绝绝对路径、`..` 路径穿越与符号链接；解压到临时目录后校验 `pluginAt(temp)` 与包内版本号一致性。
3. **用户数据零改动**：
   - 热更新仅覆盖插件安装目录内的发布文件，并自动同步全局已安装的 `skills/agy-orch`（`syncInstalledSkills`）。
   - 用户配置目录 `~/.config/agy-orch/` 与运行态目录 `~/.local/state/agy-orch/` 全程零改动。

### 5.2 原子备份与失败自动回滚

- **自动回滚**：热更新开始写入前，先将所有将被覆盖或移除的现有文件以及旧 `.agy-orch-release.json` 完整备份至临时目录；每个目标文件通过临时文件 + `renameSync` 原子替换；写入后再次校验 `pluginAt(root)` 与目标版本号。若任意步骤异常，立即从备份目录恢复全部旧文件并清理新创建的残留文件。
- **零重启 Blue-Green 热替换**：文件替换完成后，`sidecars/agy_orch_panel/main.mjs` 在保持公网回环端口不变的前提下启动全新的 `worker.mjs` 子进程，待新 worker 就绪并刷新 `bootId` 后优雅关闭旧 worker；前端轮询检测到新 `bootId` 后无缝重载界面，全程无需重启 Antigravity 客户端。
- **Git 仓库与非 Git 安装双形态兼容**：
  - 非 Git 拷贝安装（如 `agy plugin install`）：直接走 Release 归档包原子覆盖，并在插件根目录写入 `.agy-orch-release.json`（记录 `version`、`tag`、`sha256`、`releaseUrl`、`files`）。
  - Git 软链安装（如 `~/.gemini/antigravity/agy-orch-repo`）：检查工作区是否存在未提交改动（默认拦截脏工作区防止覆盖本地开发修改）；工作区干净时优先校验 Release 包并快进对应 Tag 或原子覆盖更新，确保两种形态都能跑通自动检测与一键热更新。
- **手工回退指引**：若新版本在运行期发现业务回归，可使用以下任一方式回退：
  - Git 仓库安装：`git -C ~/.gemini/antigravity/agy-orch-repo checkout v<旧版本>` 后在 Orch 控制台点击「热重载面板」；
  - Release 归档回退：从 GitHub Releases 下载旧版 `agy-orch-v<旧版本>.tar.gz`，核对 `SHA256SUMS.txt` 后解压覆盖插件目录并触发热重载。
