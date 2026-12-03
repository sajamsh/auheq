# 架构说明与架构决策记录

本文描述 `auheq` 内容基线工具链的分层结构、数据流与关键架构决策（ADR）。配套使用说明见 `README.md`，命名规范见 `docs/content-guidelines.md`。

## 1. 分层结构

```text
scripts/                     # 薄入口：定位项目根目录并 spawn CLI，透传退出码
  migrate-content.mjs
  verify-content.mjs
src/cli/                     # 参数解析与命令分发
  args.ts                    # parseArgs / usageText / CliArgError
  index.ts                   # runCli：加载配置 -> 解析路径 -> 执行命令 -> 返回 { code, lines }
src/core/                    # 领域逻辑，按职责拆分为独立模块
  types.ts                   # ContentConfig / ContentManifest / ManifestEntry / Migration*
  config.ts                  # loadConfig / validateConfig / resolveConfigPaths / ConfigError
  paths.ts                   # toPosixRelative / resolveWithin / comparePaths
  checksum.ts                # hashFile / hashBytes / verifyFile（原始字节 SHA-256）
  discovery.ts               # matchesBaseline / discoverContent
  manifest.ts                # buildManifest / writeManifest / readManifest / validateManifest / verifyManifest
  migrate.ts                 # executeMigration（简单幂等迁移）
  parser/                    # 文件名元信息解析：date / delimiter / prefix / theme / parse-metadata
  metadata/types.ts          # FilenameMetadata、分隔符与日期常量
  classifier/                # 关键词分类与标签：rules.ts / types.ts / index.ts
  indexer/                   # 文档索引、查询与重复检测：index.ts / duplicates.ts / types.ts
  organizer/                 # 干跑归类计划与冲突检测：index.ts / types.ts
  pipeline/                  # 事务化流水线：state.ts（持久化状态）/ index.ts（日志、回滚、幂等）
  index.ts                   # 统一公共导出面
src/utils/                   # 与内容领域无关的通用能力
  slug/index.ts              # normalizeSlug / slugTokens / editDistance / slugSimilarity
  fs/atomic.ts               # 原子写、备份、ensureParentDir、atomicMoveFile
  logger/index.ts            # 结构化日志、级别过滤、序列化/解析
  logger/support.ts          # createRunId / assertSafeRunId / appendAtomicLine
config/default.json          # 默认配置
content-manifest.json        # 已迁移 411 个文件的校验清单
content/2026/                # 迁移后的基线内容
tests/core.test.ts           # node:test 单元测试
```

依赖方向严格单向：`scripts -> src/cli -> src/core -> src/utils`。`src/core/index.ts` 是库使用者的唯一入口；`src/utils` 不反向引用 `src/core`。

## 2. 核心数据流

### 2.1 清单与迁移

```text
config/default.json
    │ loadConfig + validateConfig
    ▼
resolveConfigPaths(rootDir, config) ──► sourceRoot / targetDir / manifestPath
    │
    ▼
discoverContent(rootDir, sourceRoot, targetDir, config)
    │  仅扫描 sourceRoot 根层、匹配 yearPrefix + extension 的普通文件
    │  按 originalPath 码点排序
    ▼
buildManifest ──► hashFile（原始字节 sha256）+ stat.size
    │
    ├──► writeManifest（tmp + rename）──► content-manifest.json
    │
    ├──► executeMigration（简单迁移：校验 checksum -> renameSync）
    │
    └──► runTransactionalMigration（生产推荐）：
           fingerprintManifest -> hasCompletedRun（幂等跳过）
           -> 每文件：copy .bak -> store.append(JournalEntry)
           -> atomicMoveFile -> 删除 .bak -> 结构化日志
           -> writeManifest(backup: true) -> store.finish('completed')
           失败时：rollbackJournal（逆序校验+移回）-> 重建清单 -> markRolledBack
```

### 2.2 元信息、分类与索引

```text
filename
  │ splitExtension / parseDatePrefix / splitOnDelimiter
  │ parseTopicPrefix / parseThemeAndSource
  ▼
FilenameMetadata { date, topicPrefix, theme, source, delimiter, extension, valid, errors }
  │ normalizeSlug（NFKC -> 去不可见字符 -> 折音标 -> 小写 -> 分隔符归一）
  ▼
classify(metadata, rules) ──► ClassificationResult { category, tags, confidence, matchedRules }
  │
  ▼
buildIndex(sources) ──► ContentIndex { documents, bySlug, byCategory, byTag, duplicates }
  │                      duplicates: exact-slug / exact-checksum / near-title
  ├──► queryIndex(index, IndexQuery) / findDocuments(index, titleOrPath)
  └──► buildOrganizePlan(sources) ──► OrganizePlan（纯干跑，不触碰磁盘）
```

## 3. 架构决策记录（ADR）

### ADR-001：零依赖、原生 TypeScript 直接运行
- **状态**：已采纳
- **背景**：仓库需在没有 npm 安装/构建步骤的环境中长期可复现地迁移与校验内容。
- **决策**：仅使用 Node.js 内置模块与 erasable TypeScript 语法，由 `node src/cli/index.ts` 直接运行；`scripts/*.mjs` 仅负责定位根目录并转发参数。
- **后果**：无 `package.json`、无锁文件；要求 Node >= 22.6；跨版本依赖风险为零，但需避免 TypeScript 枚举/命名空间等需擦除编译的特性。

### ADR-002：以原始字节 SHA-256 作为唯一内容身份
- **状态**：已采纳
- **背景**：Markdown 文件含 CRLF、BOM、零宽字符及全角字符，文本解码或换行归一化会改变摘要。
- **决策**：`hashFile` 直接 `fs.readFileSync` 后对 `Buffer` 计算 SHA-256；`verifyFile` 同时校验摘要与字节数；`manifest.algorithm` 仅允许 `sha256`。
- **后果**：任何字节级改动都会触发 `checksum-mismatch`；跨平台复制不会因换行转换产生假阳性。

### ADR-003：POSIX 相对路径与根目录越界防护
- **状态**：已采纳
- **背景**：清单需在 Windows 与 POSIX 之间保持确定性，且配置/清单路径可能来自外部输入。
- **决策**：清单与索引一律使用 `/` 分隔的相对路径；`resolveWithin` 拒绝绝对路径、NUL 字节与越出 `rootDir` 的路径；`toPosixRelative` 拒绝越界结果；`entries` 按码点排序。
- **后果**：`originalPath` / `newPath` 可跨机器直接比对，`verifyManifest` 的 `invalid-entry` 能及时暴露恶意条目。

### ADR-004：迁移幂等且拒绝覆盖
- **状态**：已采纳
- **背景**：迁移可能中断或被重复执行，目标文件可能已被外部修改。
- **决策**：源不存在而目标存在时，仅当目标 SHA-256 与清单一致才记为 `already-migrated`；目标已存在且源仍存在时抛出 `Target file already exists, refusing to overwrite`；源字节变化时抛出 `Source file changed since manifest generation`。
- **后果**：重复运行安全，绝不静默覆盖内容；冲突必须由人工介入。

### ADR-005：事务化流水线采用「预备份 + 日志 + 逆序回滚」
- **状态**：已采纳
- **背景**：`fs.renameSync` 本身在单文件系统内原子，但数百文件的批处理中途失败会留下部分迁移状态。
- **决策**：每次移动前先写 `<source>.bak` 并记录 `JournalEntry`，完成后删除备份；失败时 `rollbackJournal` 逆序检查目标校验和与源路径空闲后再移回，并重建清单、写入 `.auheq-state.json`（`rolled_back`）。
- **后果**：失败可恢复且不破坏已有文件；代价是每次迁移有额外一次文件拷贝与状态写入。

### ADR-006：以 manifest 指纹实现幂等跳过
- **状态**：已采纳
- **背景**：相同输入重复执行 `runTransactionalMigration` 不应重复搬运文件。
- **决策**：`fingerprintManifest` 对 `algorithm`、`sourceRoot`、`targetDir` 与排序后的 `[originalPath, newPath, checksum, size]` 计算 SHA-256；`hasCompletedRun` 仅在 `status === 'completed'` 且命令匹配且指纹一致时跳过；`force: true` 覆盖。
- **后果**：`generatedAt` 不参与指纹，重复生成清单不会误触发重跑；文件内容或路径变化会自动使旧状态失效。

### ADR-007：文件名解析与分类/索引/整理解耦
- **状态**：已采纳
- **背景**：文件名同时承载日期、编辑前缀、主题、来源与分类线索，规则会随语料演进。
- **决策**：`parser/` 只产出中性的 `FilenameMetadata`；`classifier/` 通过可注入 `CategoryRule[]` 产出分类与标签；`indexer/` 负责文档索引与重复检测；`organizer/` 仅基于索引生成干跑计划。
- **后果**：可以独立替换分类规则或 slug 策略而不动迁移与校验主链路；`organize` 与 `index` 保留为纯函数式 API，CLI 调度尚未接入。

### ADR-008：先校验后写入的原子输出
- **状态**：已采纳
- **背景**：清单、索引、整理计划及状态文件写入时崩溃会留下半截 JSON。
- **决策**：`writeManifest` 与 `atomicWriteFile` 均先写临时文件、fsync 后 rename，并可选保留 `<target>.bak`；`atomicMoveFile` 用于可恢复的文件移动。
- **后果**：读者永远 sees 完整文件或旧文件；`.bak` 提供了人工恢复点。

## 4. 已知边界与后续演进

- `content.recursive` 当前仅参与配置校验，`discoverContent` 刻意只扫描根层，避免把 `content/2026` 重新纳入源集。
- `runCli` 的 `organize` / `index` 命令目前不会输出规划/索引文件；请通过 `src/core/index.ts` 的库 API 或示例脚本使用。
- `pipeline` 为串行执行；`PipelineOptions` 预留了 `stateStore` 与 `logger` 注入点以便测试与后续扩展。
