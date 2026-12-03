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

