# dsh-session-delete-trash

[![npm version](https://img.shields.io/npm/v/dsh-session-delete-trash?color=cb3837)](https://www.npmjs.com/package/dsh-session-delete-trash)
[![npm downloads](https://img.shields.io/npm/dm/dsh-session-delete-trash)](https://www.npmjs.com/package/dsh-session-delete-trash)
[![license](https://img.shields.io/npm/l/dsh-session-delete-trash?color=blue)](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/LICENSE)
[![CI](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml/badge.svg)](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml)

**简体中文** · [English](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/README.md)

[安装](#安装) · [使用](#使用) · [安全模型](#安全模型) · [数据位置](#数据位置) · [更新日志](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CHANGELOG.md) · [贡献指南](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md) · [安全](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/SECURITY.md) · [隐私](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/PRIVACY.md)

## 概览

![会话回收站页面，按项目分组列出已移入回收站的会话，并提供「恢复」与「彻底删除」操作](https://raw.githubusercontent.com/afnath-ahamed/dsh-session-delete-trash/main/docs/preview.zh.svg)

DeepSeek Harness 只自带归档功能。本插件在其上增加真正的删除，并且可以反悔：
会话会被**移动**到插件专用的回收站目录，而不是被擦除，因此在你明确清空之前，
它随时可以恢复。

## 主要功能

- **移入回收站，而非直接删除。** 会话目录通过原子重命名移入
  `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/entries/`。在你清空之前不会擦除任何内容。
- **移动后立即撤销。** 确认对话框提供 **撤销** 按钮，可把整批会话作为一个操作恢复。
  回收站页面可以恢复任意条目，并在恢复后进行校验。
- **独立的回收站页面**，位于侧栏，默认固定、可调整顺序。它按项目分组列出条目，
  支持按标题、会话 ID 或项目搜索，并提供筛选标签（**全部**、**今天**、**最近 7 天**、
  **超过 30 天**、**大文件 1 MB+**）。
- **能识别项目的恢复。** 如果会话在回收站期间其工作区被删除，恢复不再直接报告成功，
  而是说明情况，并提供按记录的文件夹重建项目并关联会话的操作。
  恢复本身绝不会自动重建工作区。
- **按血缘处理。** 子代理后代（`origin: 'subagent'`）作为一组一起移动；fork 不受影响，会保留下来。
- **崩溃安全。** 每次移动都会写入持久化的预写日志，并在启动时重放，
  因此崩溃不会留下只移动了一半的会话族。
- **经过校验。** 每次移动后都会重新检查原路径已不存在、回收站条目存在，
  并报告声称的字节数与实际字节数。

## 状态与范围

这是一个早期版本。核心的移入回收站、恢复、撤销与彻底删除均已实现，并在隔离的
`DSH_HOME` 中测试；但你需要知道本版本**尚未**包含什么：

- **没有选择性范围删除。** 你只能彻底删除指定的条目或整个回收站
  （`entryIds` 或 `all`）——没有规则或策略引擎。
- **没有附件垃圾回收。** 彻底删除会移除会话目录；因此留存下来的附件不会被收集。
- **没有 agent 工具。** 删除由界面驱动，而不是由 AI 工具调用。

## 兼容性

| | 已测试 | 说明 |
|---|---|---|
| DSH | `0.4.0-rc.1` | `engines.dsh` 为 `^0.4.0-rc.1`。更旧的 DSH 会直接拒绝加载插件，而不是在运行时出错。 |
| Node | 24 与 26 | `engines.node` 为 `>=24`。CI 使用 24。 |
| Windows | 是 | 在此开发并使用。 |
| Linux | 仅 CI | 自动化测试与真实应用启动检查在 Linux CI 中运行。 |
| macOS | 未验证 | 未发现会出问题的原因，但尚无人运行验证。 |

自动化测试套件只使用它自己创建的临时 `DSH_HOME` 目录。CI 还会启动一个真实安装了
本插件的 Harness，并调用其 `list` 路由，因为测试通过并不能证明发布的包能够加载——
错误的 `engines` 范围或 `files` 中漏掉一个文件，只会在应用中暴露。详见
[`.github/workflows/ci.yml`](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/.github/workflows/ci.yml)。

## 安装

```bash
dsh plugin --profile <profile> add dsh-session-delete-trash
```

也可以在「插件 → 添加插件」界面中安装本地检出目录。安装后请重启 DSH——
客户端包在启动时才会提供，因此重启之前不会出现。

## 使用

1. **把会话移入回收站。** 打开会话行的 `…` 菜单，选择 **移入回收站…**。
   对话框会先估算大小、展示将一并移动的子代理会话族，然后请你确认。
2. **把它拿回来。** 在那个对话框仍然打开时，点击 **撤销** 即可恢复这一批会话。
   之后，打开侧栏中的 **会话回收站**，在该条目上点击 **恢复**——如果原项目已不存在，
   则点击 **重建项目并关联**。
3. **彻底删除。** 在回收站页面点击 **彻底删除**，并确认第二道提示。
   若要一次清空所有条目，使用 **清空回收站**。

## 数据位置

| 路径 | 内容 |
|---|---|
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/manifest.json` | 回收站条目的索引；启动时会与下方目录重新核对并修复 |
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/entries/<entryId>/` | 被移动的会话目录本身 |
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/journal/` | 预写操作日志，启动时重放 |
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/audit/audit.jsonl` | 只追加的审计记录，上限 5,000 条 |

被移入回收站的会话位于 `trash/entries/` 中，而不是直接放在 `trash/` 下——
旁边的 `manifest.json` 只是一个索引。**如果你想不通过应用找回某个会话，把该条目目录
按原始名称复制回 `$DSH_HOME/sessions/` 即可。**

卸载插件不会删除这些目录；如需回收空间，请手动删除它们。

## 安全模型

- **路由带有身份认证。** 它们注册在 Connection fetch 通道
  （`ctx.connection.fetch.register`）上，路径为 `/api/dsh-session-delete-trash/*`；
  不是匿名 Web 路由。
- **路径经过校验。** 在任何文件系统操作之前，会话 id 都会经过校验，并使用 DSH 自己的
  路径段编码进行编码。会话目录必须是 `$DSH_HOME/sessions` 下直接以该编码会话 id
  命名的目录，并且每次重命名前都会再次检查。
- **活动会话会被拒绝。** 只要会话、子代理、任务或计划仍在运行，宿主自身的
  `workspace/session-activity` waterfall 就会拒绝整组操作。
- **拒绝时不写入任何内容。** 活动闸门在任何变更之前检查，因此被拒绝的操作不会留下
  部分状态。
- **仍在内存中的会话必须先离开。** 在其日志被移动之前，实时存储必须先释放它；
  如果无法证明它已被逐出，操作会拒绝执行。
- **校验失败会明确报错。** 移动后，原路径会再次检查其不存在，回收站条目检查其存在。
  校验失败是错误，而不是警告。
- **彻底删除永远不是默认操作。** 它不可撤销，并且始终需要二次确认；
  移入回收站是默认操作。
- **每一步都有审计。** 每个操作都会向 `audit.jsonl` 追加一条记录，上限为 5,000 条，
  并且跨重启仍保持在该上限内。

## 项目结构

```text
dsh-session-delete-trash/
├── src/
│   ├── index.js        # 宿主端：服务、路由、预写日志、回收站存储（刻意保持为单文件）
│   └── client.js       # 客户端：菜单项、确认对话框、回收站页面
├── locale/
│   ├── en.json         # 英文插件卡片与详情文档
│   └── zh.json         # 简体中文插件卡片与详情文档
├── docs/
│   ├── DETAIL.md       # 应用内概览（英文）
│   ├── DETAIL.zh.md    # 应用内概览（简体中文）
│   ├── TESTING.md      # 手动测试清单
│   ├── preview*.svg    # 上方展示的回收站页面截图
│   └── history/        # 过往改动的设计报告
├── test/
│   ├── unit/           # 纯逻辑与客户端渲染
│   └── integration/    # 真实路由处理器与服务，使用临时 DSH_HOME
├── cordis.patch.yml    # `dsh plugin add` 应用的 bundle 补丁
├── package.json        # 包元数据与 engines 范围
└── README.md           # 本文件
```

## 隐私与安全

本插件完全离线运行。它把已移入回收站的会话与操作记录保存在
`$DSH_HOME/plugin-data/dsh-session-delete-trash/` 下，不发送任何遥测数据，
除了为恢复项目名称而需要读取的会话头部之外，不会读取会话内容。详见
[PRIVACY.md](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/PRIVACY.md)
与 [SECURITY.md](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/SECURITY.md)。

## 开发

```bash
npm test       # 单元 + 集成测试，仅使用隔离的临时 DSH_HOME
npm run check  # 对宿主与客户端入口做语法检查
npm run verify # 测试 + 语法检查 + 打包预演——提交 PR 前请先运行
```

请使用临时 `DSH_HOME` 测试文件操作。本项目无需安装依赖或构建。

### 帮助与贡献

- [报告错误或提出功能请求](https://github.com/afnath-ahamed/dsh-session-delete-trash/issues/new/choose)
- [在讨论区提问](https://github.com/afnath-ahamed/dsh-session-delete-trash/discussions)
- [阅读贡献指南](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md)，了解测试流程和会话安全要求。
- [私下报告安全漏洞](https://github.com/afnath-ahamed/dsh-session-delete-trash/security/policy)

## 许可证

MIT。这是独立的社区插件，不是 DeepSeek 官方项目。
