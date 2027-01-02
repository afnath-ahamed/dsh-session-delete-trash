# DSH Session Delete Trash

将 DeepSeek Harness 会话移入回收站，立即撤销操作，或稍后恢复对话。

**简体中文** · [English](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/README.md)

[![GitHub 最新版本](https://img.shields.io/github/v/release/afnath-ahamed/dsh-session-delete-trash?style=flat-square&label=release&color=e05d44)](https://github.com/afnath-ahamed/dsh-session-delete-trash/releases/latest) [![npm 每月下载量](https://img.shields.io/npm/dm/dsh-session-delete-trash?style=flat-square&logo=npm&label=downloads&color=4c1)](https://www.npmjs.com/package/dsh-session-delete-trash) [![MIT 许可证](https://img.shields.io/badge/license-MIT-e05d44?style=flat-square)](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/LICENSE) [![GitHub 讨论区](https://img.shields.io/badge/GitHub-discussions-0e8ac2?style=flat-square&logo=github)](https://github.com/afnath-ahamed/dsh-session-delete-trash/discussions)

[网站](https://afnath-ahamed.github.io/dsh-session-delete-trash/) · [安装](#快速开始) · [更新日志](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CHANGELOG.md) · [贡献指南](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md)

![DSH Session Delete Trash 横幅及插件安装路径](https://raw.githubusercontent.com/afnath-ahamed/dsh-session-delete-trash/main/docs/readme-banner.webp)

**DeepSeek Harness 插件** · 主要测试目标：Harness `0.4.0-rc.2` 网页版和 Windows 桌面版。

---

## 概览

### 演示

![将示例会话移入回收站、撤销操作，再从会话回收站中恢复另一个会话](https://raw.githubusercontent.com/afnath-ahamed/dsh-session-delete-trash/main/docs/demo.gif)

在 Harness 网页版中，先撤销对「Homepage redesign」的移动，再从回收站恢复「Release checklist」。两者均为演示会话。[查看回收站截图](https://raw.githubusercontent.com/afnath-ahamed/dsh-session-delete-trash/main/docs/trash.png)。

### 兼容性

| 环境 | 要求或测试情况 |
| --- | --- |
| Windows 桌面版 | 已在 DeepSeek Harness `0.4.0-rc.2` 上测试启动时的恢复功能。参见[手动界面测试清单](TESTING.md#manual-test-checklist)。 |
| 网页版 | 已在 Windows 上使用 Chromium 测试 DeepSeek Harness `0.4.0-rc.2`。 |
| Linux | CI 在 Chromium 和 Firefox 中测试插件。CI 还通过 Playwright 在 Chromium 中验证将会话移入回收站、撤销移动、恢复会话，以及重启 Harness 后回滚中断的移动操作。 |
| 网页版 | CI 在 Chromium 中测试 DeepSeek Harness `0.4.0-rc.1`，以验证向后兼容性。 |
| macOS | 尚未验证。 |

**运行要求**：Node.js 24 或更高版本，以及 DeepSeek Harness `^0.4.0-rc.1`。

## 主要功能

- **一眼看清回收站里有什么**。列表上方新增分析面板：会话数、项目数、占用空间、最早移入时间，以及空间构成环形图和各项目占用空间排行。它随页面原有的读取自动更新，没有刷新按钮，只改写变化的数字。
- **查找会话**。按项目浏览，或按标题、会话 ID 和项目搜索。可按时间或大小筛选，按日期、大小或标题排序。
- **一起移动相关会话**。移入父会话时，其子代理会话也会一起移入回收站。独立分支（fork）保留在侧栏中。
- **恢复会话**。可在对话框中撤销刚才的操作，也可稍后从回收站恢复整组会话。如果原项目已移除但文件夹仍在，可以重建项目并关联会话。
- **清空工作区会话**。在工作区菜单中选择「删除全部会话」，确认后永久删除该工作区的全部会话。已归档会话和子代理会话也包括在内；工作区、其设置和项目文件会保留。
- **双语界面**。支持英语和简体中文。

## 开始使用

### 快速开始

1. 在 DeepSeek Harness 中打开「插件 → 添加插件」。
2. 输入 `dsh-session-delete-trash`，安装插件并重启 Harness。
3. 打开会话的「…」菜单，选择「移入回收站…」。
4. 核对涉及的会话，然后点击「移入回收站」。

关闭对话框前可点击「撤销」，也可稍后在侧栏的「会话回收站」中恢复会话。

### 使用

| 操作 | 步骤 |
| --- | --- |
| 稍后恢复 | 打开「会话回收站」，点击「恢复」以恢复单个会话，或点击「全部恢复」以恢复整组会话。 |
| 重新关联项目 | 如果会话恢复到「未分组」且界面提供「重建项目并关联」，可点击该按钮。如果原文件夹已不存在，会话将留在「未分组」中。 |
| 彻底删除 | 点击「彻底删除」，查看提示中是否包含子代理会话，再确认删除。 |
| 清空工作区会话 | 打开工作区菜单，选择「删除全部会话」并确认。这些会话中正在运行的工作将被停止；工作区及其项目文件会保留。 |

> **「清空回收站…」会删除回收站中的所有会话，包括因搜索或筛选而隐藏的条目。**
> 彻底删除后无法撤销。

### 状态与范围

可以彻底删除单个会话、整组会话、某个工作区的全部会话或清空回收站。插件不按规则自动清理会话，
不清除存储在会话目录之外的附件，也不向 AI 智能体提供删除工具。

## 架构与性能

- **宿主**。单个 ES 模块负责路由、会话检查、文件移动和恢复。
- **客户端**。会话菜单、对话框和回收站页面直接在 Harness 中运行。插件没有运行时包依赖。
- **测试**。先运行 `npm ci` 和 `npx playwright install chromium firefox`，再运行 `npm run verify` 执行构建、单元测试、集成测试、浏览器测试和打包检查。参见[手动测试清单](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/docs/TESTING.md)和 [CI 工作流](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/.github/workflows/ci.yml)。

### 本地性能测量

在 Windows 上使用 Node.js 26.13.1 和 0.4.4 插件代码测试，每项运行 21 次。文件操作使用带有 250 个附加文件的临时会话。界面测试在 Chromium 中使用模拟列表，搜索时间包含输入防抖延迟。

<table>
  <thead>
    <tr><th scope="col" width="750">操作</th><th scope="col" width="250" align="right">中位数</th><th scope="col" width="300" align="right">第 95 百分位</th></tr>
  </thead>
  <tbody>
    <tr><td>检查会话并统计大小</td><td align="right">32.48 ms</td><td align="right">39.85 ms</td></tr>
    <tr><td>移入回收站</td><td align="right">47.63 ms</td><td align="right">54.66 ms</td></tr>
    <tr><td>恢复会话</td><td align="right">17.49 ms</td><td align="right">19.15 ms</td></tr>
    <tr><td>打开 100 条记录</td><td align="right">45.30 ms</td><td align="right">73.10 ms</td></tr>
    <tr><td>打开 1,000 条记录</td><td align="right">128.60 ms</td><td align="right">179.10 ms</td></tr>
    <tr><td>打开 3,000 条记录</td><td align="right">338.60 ms</td><td align="right">458.00 ms</td></tr>
    <tr><td>在 3,000 条记录中搜索</td><td align="right">157.40 ms</td><td align="right">172.70 ms</td></tr>
  </tbody>
</table>

设置环境变量 `PROFILE_RUNS=21` 后运行 `npm run profile` 可复测。可另行运行 `npm run benchmark` 测量冷导入时间。实际耗时因硬件和负载而异。

- **测试覆盖**。94 项 Node.js 回归测试、12 项 Vitest 测试和 39 个 Playwright 场景（分别在 Chromium 和 Firefox 中执行）。独立的 Harness 测试验证重载、主机重启、中断回滚、彻底删除和双语概览。

### 安全模型

- **活动检查**。移动前，Harness 会检查会话、子代理、任务和计划的运行状态。若其中一项仍在运行，整组会话都会保留在原处。
- **按工作区删除**。工作区批量删除会对每个根会话调用 Harness 原生会话删除接口，因此子代理会话和旁支会话会随创建者一起移除，而工作区注册记录、环境及项目文件保持不变。
- **路径检查**。宿主会核对编码后的会话目录名，并检查路径是否位于会话根目录内。
- **移动校验**。移动后，插件会检查原目录是否已移走，以及回收站条目是否存在。
- **中断恢复**。启动时，插件会根据操作日志尝试恢复中断的操作。若找回的条目缺少原始路径，界面会显示「无法恢复」。

### 数据位置

插件将数据存储在 `$DSH_HOME/plugin-data/dsh-session-delete-trash/` 下。

<table>
  <thead>
    <tr><th scope="col" width="450">相对路径</th><th scope="col" width="850">内容</th></tr>
  </thead>
  <tbody>
    <tr><td><code>trash/entries/&lt;entryId&gt;/</code></td><td>单个已移入回收站的会话文件</td></tr>
    <tr><td><code>trash/manifest.json</code></td><td>回收站条目及其原始位置的索引</td></tr>
    <tr><td><code>journal/</code></td><td>用于恢复的操作记录</td></tr>
    <tr><td><code>audit/audit.jsonl</code></td><td>本地审计日志，最多保留 5,000 条记录</td></tr>
  </tbody>
</table>

卸载插件后，这些文件仍会保留。请使用「恢复」将会话放回原项目目录。
如果恢复失败，请同时保留条目和索引文件。直接将条目复制到
`$DSH_HOME/sessions/` 会跳过项目目录这一层。

## 项目目录结构

```text
dsh-session-delete-trash/
├── .github/                  # CI 工作流和议题模板
├── index.js                  # 构建生成的宿主端脚本
├── client.js                 # 构建生成的客户端脚本
├── icon.svg                  # 插件图标
├── src/
│   ├── host/                 # 路由、存储和恢复
│   ├── client/               # 菜单、对话框和回收站页面
│   └── shared/               # 共用的错误处理和 ID 工具
├── scripts/
│   ├── analysis/             # 代码分析和基准测试
│   ├── ci/                   # Harness 集成检查
│   ├── build.mjs             # 打包脚本
│   └── profile.mjs           # 性能分析
├── locale/                   # 英语和简体中文
├── docs/
│   ├── index.html            # 项目网站
│   ├── history/              # 历史报告
│   ├── TESTING.md            # 测试文档
│   ├── readme-banner.webp
│   ├── demo.gif
│   └── trash.png
├── tests/
│   ├── browser/              # Playwright 测试
│   ├── unit/                 # 单元测试
│   ├── integration/          # 集成测试
│   └── helpers.mjs           # 共用测试工具
├── cordis.patch.yml
├── playwright.config.js
├── vitest.config.js
├── package-lock.json
└── package.json
```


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
