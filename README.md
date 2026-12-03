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

