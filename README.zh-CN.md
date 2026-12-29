# DSH Session Delete Trash

将 DeepSeek Harness 会话移入回收站，立即撤销操作，或稍后恢复对话。

**简体中文** · [English](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/README.md)

[![npm version](https://img.shields.io/npm/v/dsh-session-delete-trash?style=flat-square&color=cb3837)](https://www.npmjs.com/package/dsh-session-delete-trash) [![npm downloads](https://img.shields.io/npm/dm/dsh-session-delete-trash?style=flat-square&logo=npm)](https://www.npmjs.com/package/dsh-session-delete-trash) [![license](https://img.shields.io/npm/l/dsh-session-delete-trash?style=flat-square&color=blue)](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/LICENSE) [![CI](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml)

[项目网站](https://afnath-ahamed.github.io/dsh-session-delete-trash/) · [安装](#安装) · [使用](#使用) · [安全模型](#安全模型) · [数据位置](#数据位置) · [更新日志](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CHANGELOG.md) · [贡献指南](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md)

## 概览

会话移入回收站后会从侧栏消失，文件仍保存在磁盘上。
如需释放空间，请打开「会话回收站」，核对后彻底删除不再需要的会话。

![会话回收站示意图，展示会话列表和操作按钮](https://raw.githubusercontent.com/afnath-ahamed/dsh-session-delete-trash/main/docs/preview.zh.svg)

### 兼容性

| 环境 | 要求或测试情况 |
| --- | --- |
| DeepSeek Harness | 软件包声明的版本范围为 `^0.4.0-rc.1`。CI 使用 `0.4.0-rc.1`。 |
| Node.js | 24 或更高版本。CI 使用 Node.js 24。 |
| Windows | 用于开发和本地测试。 |
| Linux | CI 运行测试套件，启动 Harness 并检查插件的 `list` 路由。 |
| macOS | 尚未验证。 |

## 主要功能

- **查找会话**。按项目浏览，或按标题、会话 ID 和项目搜索。可按时间或大小筛选，按日期、大小或标题排序。
- **一起移动相关会话**。移入父会话时，其子代理会话也会一起移入回收站。独立分支（fork）保留在侧栏中。
- **恢复会话**。可在对话框中撤销刚才的操作，也可稍后从回收站恢复整组会话。如果原项目已移除但文件夹仍在，可以重建项目并关联会话。
- **双语界面**。支持英语和简体中文。

## 快速上手

### 安装

1. 在 DeepSeek Harness 中打开「插件 → 添加插件」。
2. 输入 `dsh-session-delete-trash`，安装插件并重启 Harness。
3. 在侧栏中找到「会话回收站」。

从本地安装时，在「添加插件」中选择仓库目录。
从终端安装时，请将 `PROFILE_NAME` 替换为你使用的 Harness 配置名称。

```sh
dsh plugin --profile PROFILE_NAME add dsh-session-delete-trash
```

使用以上任一方式安装后，请重启 Harness。

### 使用

| 操作 | 步骤 |
| --- | --- |
| 移入回收站 | 打开会话的「…」菜单，选择「移入回收站…」。核对大小和涉及的会话，再点击「移入回收站」。 |
| 立即撤销 | 在确认对话框关闭前点击「撤销」，恢复本次移动的所有会话。 |
| 稍后恢复 | 打开「会话回收站」，点击「恢复」以恢复单个会话，或点击「全部恢复」以恢复整组会话。 |
| 重新关联项目 | 如果会话恢复到「未分组」且界面提供「重建项目并关联」，可点击该按钮。如果原文件夹已不存在，会话将留在「未分组」中。 |
| 彻底删除 | 点击「彻底删除」，查看提示中是否包含子代理会话，再确认删除。 |

> **「清空回收站…」会删除回收站中的所有会话，包括因搜索或筛选而隐藏的条目。**
> 彻底删除后无法撤销。

### 状态与范围

可以彻底删除单个会话、整组会话或清空回收站。插件不按规则自动清理会话，
不清除存储在会话目录之外的附件，也不向 AI 智能体提供删除工具。

## 安全模型

- **活动检查**。移动前，Harness 会检查会话、子代理、任务和计划的运行状态。若其中一项仍在运行，整组会话都会保留在原处。
- **路径检查**。宿主会核对编码后的会话目录名，并检查路径是否位于会话根目录内。
- **移动校验**。移动后，插件会检查原目录是否已移走，以及回收站条目是否存在。
- **中断恢复**。启动时，插件会根据操作日志尝试恢复中断的操作。若找回的条目缺少原始路径，界面会显示「无法恢复」。

## 数据位置

插件将数据存储在 `$DSH_HOME/plugin-data/dsh-session-delete-trash/` 下。

| 相对路径 | 内容 |
| --- | --- |
| `trash/entries/<entryId>/` | 单个已移入回收站的会话文件 |
| `trash/manifest.json` | 回收站条目及其原始位置的索引 |
| `journal/` | 用于恢复的操作记录 |
| `audit/audit.jsonl` | 本地审计日志，最多保留 5,000 条记录 |

卸载插件后，这些文件仍会保留。请使用「恢复」将会话放回原项目目录。
如果恢复失败，请同时保留条目和索引文件。直接将条目复制到
`$DSH_HOME/sessions/` 会跳过项目目录这一层。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| `src/index.js` | 宿主服务、路由、回收站存储和恢复 |
| `src/client.js` | 会话菜单、对话框和回收站页面 |
| `locale/` 和 `docs/` | 插件元数据、应用内指南、预览和手动测试说明 |
| `test/unit/` 和 `test/integration/` | 客户端、宿主和路由测试 |
| `cordis.patch.yml` 和 `package.json` | 插件注册、依赖和兼容性 |

## 开发

使用 Node.js 24 或更高版本，在仓库根目录运行 `npm run verify`。
该命令依次执行 `npm test`、`npm run check` 和 `npm pack --dry-run`。
无需安装依赖或构建。文件系统测试请使用临时 `DSH_HOME`。

参见[手动测试清单](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/docs/TESTING.md)和 [CI 工作流](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/.github/workflows/ci.yml)。

## 隐私与安全

插件读取会话头部信息以识别相关会话及所属项目，通过 Harness 的已认证 Connection 通道
处理请求，不发送遥测数据。详见[隐私说明](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/PRIVACY.md)和[安全政策](https://github.com/afnath-ahamed/dsh-session-delete-trash/security/policy)。

### 帮助与贡献

- [报告错误或提出功能请求](https://github.com/afnath-ahamed/dsh-session-delete-trash/issues/new/choose)
- [在讨论区提问](https://github.com/afnath-ahamed/dsh-session-delete-trash/discussions)
- [阅读贡献指南](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md)，了解测试流程和会话安全要求。
- [私下报告安全漏洞](https://github.com/afnath-ahamed/dsh-session-delete-trash/security/policy)

## 许可证

[MIT](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/LICENSE)。DSH Session Delete Trash 是独立的社区插件，与 DeepSeek 官方无隶属关系。
