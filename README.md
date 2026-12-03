# auheq 内容基线迁移与校验工具链

零依赖的 Node.js / TypeScript 工具链，用于把根目录下按年份归档的 Markdown 文档安全迁移到 `content/2026`，生成可验证的 `content-manifest.json` 清单，并提供文件名解析、分类、去重、索引与事务化回滚能力。

当前仓库状态：基线已迁移完成，`content/2026` 下共 **411** 个文件，总计 **1,573,123** 字节，`content-manifest.json` 记录全部 SHA-256 校验值，`node src/cli/index.ts verify` 返回 `OK`。

## 1. 安装与环境要求

本项目**无需安装依赖、无需构建步骤**：

- Node.js >= 22.6（使用原生 TypeScript 类型擦除运行 `.ts`；开发与验证环境为 v22.22.0）
- 无 `package.json`、无第三方 npm 包
- 仅使用 Node 内置模块：`fs`、`path`、`os`、`crypto`、`child_process`、`url`

从工作区根目录直接运行即可：

```bash
node src/cli/index.ts help
```

入口脚本（自动以项目根目录为 `cwd` 委托给 CLI）：

```bash
node scripts/migrate-content.mjs --help
node scripts/verify-content.mjs --help
```

## 2. 配置说明

默认配置文件为 `config/default.json`，可用 `--config <path>` 指定其它配置文件（相对 `--root` 解析，且不允许越出根目录）。

```json
{
  "name": "auheq-content-baseline",
  "version": "1.0.0",
  "content": {
    "sourceRoot": ".",
    "targetDir": "content/2026",
    "yearPrefix": "2026",
    "extension": ".md",
    "recursive": false
  },
  "manifest": {
    "path": "content-manifest.json",
    "version": 1,
    "algorithm": "sha256"
  }
}
```

| 字段 | 类型 | 必填 | 说明与校验规则 |
| --- | --- | --- | --- |
| `name` | string | 是 | 基线名称，非空字符串 |
| `version` | string | 是 | 基线版本，非空字符串 |
| `content.sourceRoot` | string | 是 | 待扫描源目录，相对根目录；`.` 表示根目录 |
| `content.targetDir` | string | 是 | 迁移目标目录，相对根目录 |
| `content.yearPrefix` | string | 是 | 基线文件名年份前缀，如 `2026`；文件名须以它开头且长度大于 `yearPrefix + extension` |
| `content.extension` | string | 是 | 文件扩展名，必须以 `.` 开头，如 `.md` |
| `content.recursive` | boolean | 是 | 必须为布尔值；当前发现器仅扫描 `sourceRoot` 根层文件，子目录一律跳过 |
| `manifest.path` | string | 是 | 清单文件路径，相对根目录 |
| `manifest.version` | number | 是 | 正整数，清单结构版本，当前为 `1` |
| `manifest.algorithm` | string | 是 | 仅支持 `sha256` |

配置错误统一抛出 `ConfigError`（缺少 `content`/`manifest` 段、字段类型错误、算法不支持、扩展名缺少点号、路径越界等），进程退出码为 `1`。完整配置示例见 `examples/config/custom-config.json`。

## 3. 命令与运行流程

```bash
node src/cli/index.ts <command> [options]
```

| 命令 | 作用 | 是否改动文件 |
| --- | --- | --- |
| `plan` | 扫描符合条件的基线文件，生成 `content-manifest.json`，但**不移动任何文件** | 仅写清单 |
| `migrate` | 基于当前扫描结果生成清单并移动文件至 `targetDir`，迁移成功后写清单 | 移动文件 + 写清单 |
| `verify` | 读取清单，逐个校验目标文件是否存在、字节数与 SHA-256 是否一致 | 只读 |
| `organize` | 归类/重命名/冲突检测的干跑规划命令（见下方说明） | CLI 当前按 `verify` 路径执行 |
| `index` | 索引构建与查询命令（见下方说明） | CLI 当前按 `verify` 路径执行 |
| `help` | 输出完整帮助文本 | 无 |

通用选项：

| 选项 | 说明 |
| --- | --- |
| `--root <dir>` | 工作区根目录，默认当前工作目录 |
| `--config <path>` | 配置文件路径，默认 `config/default.json` |
| `--manifest <path>` | 覆盖清单路径（相对 `--root`），用于校验或指定替代清单 |
| `--dry-run` | 仅预览 `migrate` 将要移动的文件，不移动、不写清单 |
| `--find <title>` | `index` 命令按标题/slug/路径查找（供程序化 API 使用） |
| `--category <name>` | `organize` 命令按分类筛选（供程序化 API 使用） |
| `--help` / `-h` | 显示帮助 |

> **CLI 范围说明**：当前 `runCli` 对 `plan`、`migrate`、`verify` 有完整实现；`index` 与 `organize` 虽已注册命令与参数，但调度上仍走清单校验分支。需要生成索引或整理规划时，请使用 `src/core/index.ts` 导出的 `buildIndex`、`queryIndex`、`findDocuments`、`buildOrganizePlan`、`formatOrganizePlan` 或事务化封装 `writeTransactionalIndex`、`writeTransactionalOrganizePlan`（示例见 `examples/inspect-baseline.mjs`）。

### 3.1 标准使用流程

```bash
# 1) 先生成清单并预览（不移动文件）
node src/cli/index.ts plan
node src/cli/index.ts migrate --dry-run

# 2) 校验清单在迁移前可通过原路径回退验证
node src/cli/index.ts verify

# 3) 执行迁移（幂等：已迁移且校验一致的文件会计入 already-migrated）
node src/cli/index.ts migrate

# 4) 迁移后再次校验
node src/cli/index.ts verify
```

典型输出：

```text
Planned 411 files (1573123 bytes) -> content/2026
Manifest written: content-manifest.json
Dry run: would move 411 files, already migrated 0
Target: content/2026
Moved 411 files, already migrated 0
Target: content/2026
Verified 411 files: OK
```

### 3.2 dry-run 行为

- `plan`：只写清单，不移动源文件；清单 `generatedAt` 为运行时的 ISO 时间戳。
- `migrate --dry-run`：对每个条目检查源文件存在性、目标未被占用、SHA-256 与清单一致；输出 `Dry run: would move N files, already migrated M`，不创建目标移动、不写清单、不写运行态文件。
- 程序化干跑规划：`buildOrganizePlan(sources, options)` 返回 `dryRun: true` 的 `OrganizePlan`，配合 `formatOrganizePlan(plan)` 输出可读 diff，不会触碰磁盘。
- 事务化流水线 `runTransactionalMigration` 没有 `dryRun` 选项；预览请使用 `migrate --dry-run` 或 `plan`。

## 4. content-manifest.json 结构

清单由 `buildManifest` 生成、`writeManifest` 原子写入（临时文件 + rename），`readManifest` / `validateManifest` 严格校验后读取。

```json
{
  "version": 1,
  "generatedAt": "2026-12-26T08:28:47.210Z",
  "algorithm": "sha256",
  "sourceRoot": ".",
  "targetDir": "content/2026",
  "count": 411,
  "totalBytes": 1573123,
  "entries": [
    {
      "originalPath": "2026 专项科普一览500官方彩票手机版app--哔哩投稿.md",
      "newPath": "content/2026/2026 专项科普一览500官方彩票手机版app--哔哩投稿.md",
      "checksum": "b602801f57b46a685c94a61fef095a6f4d6b67fbd65d03649b4061799ac14e77",
      "size": 3819
    }
  ]
}
```

| 字段 | 说明 |
| --- | --- |
| `version` | 清单结构版本，正整数，当前 `1` |
| `generatedAt` | ISO-8601 时间戳，必须可被 `Date.parse` 解析 |
| `algorithm` | 哈希算法，仅 `sha256` |
| `sourceRoot` / `targetDir` | 生成清单时使用的配置路径（相对根目录） |
| `count` | 条目数；若缺失则按 `entries.length` 推导 |
| `totalBytes` | 所有条目 `size` 之和；若缺失则按条目求和推导 |
| `entries[].originalPath` | 迁移前相对根目录的 POSIX 路径 |
| `entries[].newPath` | 迁移后相对根目录的 POSIX 路径 |
| `entries[].checksum` | 文件原始字节的 64 位小写十六进制 SHA-256，不做文本解码或换行转换 |
| `entries[].size` | 非负整数字节数 |

`entries` 按 `originalPath` 以码点稳定排序，保证重复生成结果确定。`verifyManifest` 会产生以下 `issues[].kind`：

| 类型 | 含义 |
| --- | --- |
| `checksum-mismatch` | 文件 SHA-256 与清单不符 |
| `size-mismatch` | SHA-256 一致但字节数不同（极少见，通常伴随清单伪造） |
| `duplicate-target` | 多个条目声明了同一个 `newPath` |
| `missing-entry-file` | 目标与原路径均不存在 |
| `source-still-exists` | 目标已存在且源文件仍未移走 |
| `invalid-entry` | 路径越界或条目无法解析 |

迁移前校验允许回退到 `originalPath`（文件尚未移动时视为合法）；迁移完成后若源文件仍存在，则报 `source-still-exists`。

## 5. 事务化流水线、日志与回滚

`src/core/pipeline/index.ts` 提供带日志、状态快照和备份的迁移事务：

```ts
import { loadConfig, resolveConfigPaths, runTransactionalMigration, inspectLastRun } from './src/core/index.ts';

const rootDir = process.cwd();
const config = loadConfig(rootDir);
const paths = resolveConfigPaths(rootDir, config);
const result = runTransactionalMigration({ rootDir, config, ...paths });
// result.status: 'completed' | 'skipped' | 'rolled_back'
```

- **状态文件**：`.auheq-state.json`（`STATE_VERSION = 1`），字段包括 `runId`、`command`、`status`（`started` / `completed` / `failed` / `rolled_back`）、`startedAt`、`updatedAt`、`manifestChecksum`、`entries`（`JournalEntry`：`originalPath`、`newPath`、`backedUp`、`backupPath`、`checksum`、`size`）、可选 `error` 与 `rolledBackAt`。
- **运行日志**：默认 `.auheq-run.jsonl`（`LOG_FILENAME`），可通过 `logPath` 覆盖，逐行 JSON 结构化记录 `runId`、级别、事件与上下文字段；写入失败时降级至内存缓冲，不影响主流程。
- **幂等跳过**：`hasCompletedRun` 比较 `manifestChecksum = fingerprintManifest(manifest)`，相同指纹且上次 `completed` 时跳过并返回 `status: 'skipped', idempotentHit: true`；传 `force: true` 可强制重跑。
- **备份**：移动前复制源文件到 `<source>.bak`（`DEFAULT_BACKUP_SUFFIX`），移动成功后删除备份。
- **自动回滚**：任一步失败时 `rollbackJournal` 按移动逆序恢复：先校验目标文件 SHA-256 未变、源文件不存在，再原子移回并清理备份；随后根据恢复后的磁盘重建清单（带 `.bak` 备份），状态标记为 `rolled_back`。索引与整理规划写入失败时恢复 `<destination>.bak`。
- **手动检查**：`inspectLastRun(rootDir)` 返回最近一次运行状态；`rollbackJournal(rootDir, state, logger)` 可独立调用。
- **runId 校验**：`assertSafeRunId` 仅允许 `[A-Za-z0-9][A-Za-z0-9._-]{0,95}`，避免路径注入。

## 6. 错误码与退出码

| 退出码 | 触发条件 | 处理建议 |
| --- | --- | --- |
| `0` | 命令成功、`help`、或 `verify` 无问题 | 无需处理 |
| `1` | 运行期错误：`ConfigError`、`MigrationError`、`PipelineError`、`AtomicFsError`、清单/状态缺失或损坏、路径越界；或 `verify` 报告至少一条 issue | 查看错误详情与 `issues` 列表，参照 `docs/troubleshooting.md` |
| `2` | CLI 参数错误 `CliArgError`：未知命令、选项缺少值、无法识别的参数 | 运行 `node src/cli/index.ts help` 核对参数 |

`scripts/migrate-content.mjs` 与 `scripts/verify-content.mjs` 透传子进程退出码；仅在进程启动失败时返回 `1`。

常见运行期错误消息（原样摘录）：

- `Configuration file not found: <path>` / `Invalid JSON in <path>`
- `Manifest not found: <path>` / `Invalid manifest JSON: ...`
- `Invalid pipeline state JSON: ...` / `Unsupported pipeline state version: ...`
- `Source file missing: <path>`
- `Target file already exists, refusing to overwrite: <path>`
- `Source file changed since manifest generation: <path>`
- `Already-migrated file checksum differs: <path>`
- `Path escapes workspace root: <path>` / `Unsafe relative path: <path>`

## 7. 文档与示例索引

- `docs/architecture.md` — 分层架构、核心数据流与架构决策记录（ADR）
- `docs/content-guidelines.md` — 内容命名规范、slug 归一化、分类与去重规则
- `docs/troubleshooting.md` — 迁移/校验/回滚故障排查手册
- `CHANGELOG.md` — 版本变更、破坏性变更与升级步骤
- `examples/` — 自定义配置、示例说明与可运行的基线检查脚本

## 8. 测试

```bash
node --test tests/core.test.ts
```

测试使用 Node 内置 `node:test`，在临时工作区覆盖路径安全、配置校验、清单读写、迁移幂等与篡改检测、CLI 参数与退出码等核心逻辑。
