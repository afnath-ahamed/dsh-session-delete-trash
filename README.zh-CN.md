# dsh-session-delete-trash

[![npm version](https://img.shields.io/npm/v/dsh-session-delete-trash?color=cb3837)](https://www.npmjs.com/package/dsh-session-delete-trash)
[![npm downloads](https://img.shields.io/npm/dm/dsh-session-delete-trash)](https://www.npmjs.com/package/dsh-session-delete-trash)
[![license](https://img.shields.io/npm/l/dsh-session-delete-trash?color=blue)](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/LICENSE)
[![CI](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml/badge.svg)](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml)

**简体中文** · [English](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/README.md)

安全删除 DeepSeek Harness（DSH）会话——可恢复的回收站、撤销，以及经过校验的永久删除。

[安装](#安装) · [使用](#使用) · [更新日志](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CHANGELOG.md) · [贡献指南](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md) · [安全](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/SECURITY.md) · [隐私](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/PRIVACY.md)

DSH 只自带归档功能。本插件在其上增加真正的删除，并附一层安全网：

- **移入回收站**而非直接删除：会话目录通过原子重命名移入插件专用的回收站目录 `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/`。在你明确清空之前不会擦除任何内容。
- **撤销**：移动完成后，确认对话框会提供「撤销」；回收站页面也可以恢复任意条目，并在恢复后进行校验。
- **项目已删除时会如实说明**：如果会话在回收站期间其工作区被删除，恢复不再直接报告成功，而是说明会话位于「未分组」，并提供按记录的文件夹重建项目并关联会话的操作。恢复本身绝不会自动重建工作区。
- **活动闸门**：只要会话、子代理、任务或计划仍在运行，宿主自身的 `workspace/session-activity` waterfall 就会拒绝整组删除；拒绝时不写入任何内容。
- **按血缘处理**：子代理后代（`origin: 'subagent'`）会作为一组一起移动；fork 不受影响，会保留下来。
- **崩溃安全**：每次移动都会写入持久化的预写日志（journal），并在启动时重放，因此崩溃不会留下只移动了一半的会话族。
- **校验**：每次移动后都会重新检查原路径已不存在、回收站条目存在，并报告声称的字节数与实际字节数。

状态：早期阶段。核心的移入回收站、恢复、撤销、彻底删除与安全闸门均已实现，并在隔离的 `DSH_HOME` 中测试；blueprint 中的策略引擎、agent 工具、选择性范围删除和附件 GC 尚未包含在此版本中。

## 兼容性

| | 已测试 | 说明 |
|---|---|---|
| DSH | `0.4.0-rc.1` | `engines.dsh` 为 `^0.4.0-rc.1`。更旧的 DSH 会直接拒绝加载插件，而不是在运行时出错。 |
| Node | 24 与 26 | `engines.node` 为 `>=24`。CI 使用 24。 |
| Windows | 是 | 在此开发并使用。 |
| Linux | 仅 CI | 自动化测试与真实应用启动检查在 Linux CI 中运行。 |
| macOS | 未验证 | 未发现会出问题的原因，但尚无人运行验证。 |

自动化测试套件只使用它自己创建的临时 `DSH_HOME` 目录。CI 还会启动一个真实安装了本插件的 Harness，并调用其 `list` 路由，因为测试通过并不能证明发布的包能够加载——错误的 `engines` 范围或 `files` 中漏掉一个文件，只会在应用中暴露。详见 [`.github/workflows/ci.yml`](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/.github/workflows/ci.yml)。

## 安装

```bash
dsh plugin --profile <profile> add dsh-session-delete-trash
```

也可以在「插件 → 添加插件」界面中安装本地检出目录。安装后请重启 DSH。

## 使用

- 会话行的 `…` 菜单 → **移入回收站…**：先估算大小，展示将一并移动的子代理会话族，再确认。
- 侧栏中的 **会话回收站**：一个独立页面（默认固定，可调整顺序），按项目分组列出已移入回收站的会话，支持搜索、按大小和时长筛选；可以恢复、彻底删除或清空回收站。
- 确认对话框打开期间，**撤销** 会把这一批会话作为一个操作整体恢复。

## 数据位置

| 路径 | 内容 |
|---|---|
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/` | 已移动的会话目录 + `manifest.json` |
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/journal/` | 预写操作日志（启动时重放） |
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/audit/audit.jsonl` | 只追加的审计记录 |

卸载插件不会删除这些目录；如需回收空间，请手动删除它们。

## 安全模型

- 路由注册在带身份认证的 Connection fetch 通道（`ctx.connection.fetch.register`）上，路径为 `/api/dsh-session-delete-trash/*`；不是匿名 Web 路由。
- 在任何文件系统操作之前，会话 id 都会经过校验，并使用 DSH 自己的路径段编码进行编码。
- 会话目录必须是 `$DSH_HOME/sessions` 下直接以该编码会话 id 命名的目录，并且每次重命名前都会再次检查。
- 仍在内存中的会话必须先离开实时存储，其日志才会被移动；如果无法证明它已被逐出，操作会拒绝执行。
- 永久删除不可撤销，并且始终需要二次确认；移入回收站是默认操作。

## 开发

```bash
npm test       # 单元 + 集成测试，仅使用隔离的临时 DSH_HOME
npm run check  # 对宿主与客户端入口做语法检查
npm run verify # 测试 + 语法检查 + 打包预演——提交 PR 前请先运行
```

测试不会触碰真实的 `$DSH_HOME`：每个测试都会创建自己的临时目录和测试用会话。
本包没有运行时依赖，因此不需要先安装任何东西。

`src/index.js` 故意保持为单个模块：插件在窗口出现之前就会被导入，拆成很多 ES 模块会增加按模块计的开销，并主导其启动耗时。相关测量见 [CHANGELOG.md](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CHANGELOG.md)。[CONTRIBUTING.md](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md) 说明了提交 PR 必须遵守的安全规则。

## 许可证

MIT。这是独立的社区插件，不是 DeepSeek 官方项目。
