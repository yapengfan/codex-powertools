<div align="center">

# Codex Powertools

**为 Codex 桌面端打造的本机用量看板与交互动效增强工具**

[![最新发布版本](https://img.shields.io/github/v/release/gaoyang/codex-powertools)](https://github.com/gaoyang/codex-powertools/releases/latest) [![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-43853D)](package.json) [![MIT 许可证](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**简体中文** | [English](README.en.md)

</div>

---

## 简介

**Codex Powertools** 仅使用 Node.js 标准库（零第三方依赖），通过本机回环地址（`127.0.0.1`）以 CDP 方式轻量挂载到 Codex 桌面端，不上传任何数据：

- **用量看板**：查看本机 Token 用量、输入缓存命中率、分时活动热力图、模型与项目分布、近 31 天请求明细，以及 5 小时 / 每周额度快照（支持可选的 5 小时额度到期自动开启下一轮开关）。
- **输入框与侧栏流光**：在 Codex 工作时呈现输入框边缘流光与侧栏会话动效，支持多套内置配色、自定义色板与独立调速。
- **像素浪潮**：可选的输入框动效，像素随光标移动并流入发送按钮。可在外观设置中交互预览输入框动效。
- **终端仔**：空闲时沿输入框上沿散步的像素小人。它会变出一辆小跑车来回兜风，下车后挥挥手、打个盹。
- **滑动块粒子动效**：为模型选择器滑动块提供随推理强度档位与极速模式变化的渐变光晕和粒子动效。
- **软件更新**：每次启动 Codex 时检查更新。发现新版后，右上角会显示通知。悬停在侧栏 Powertools 右侧的 **New** 标记上可查看版本，点击即可更新。需要重启 Codex 时会先请你确认。
- **双语界面**：支持简体中文与 English，默认自动跟随 Codex 语言。

本项目致敬并参考了 [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools)。

## 预览

### Home Studio 首页看板（可选）

在本分支的 **Powertools → 设置 → 首页看板** 中开启。默认关闭。可按项目和时间查看用量、近 26 周活动及额度快照，点击「完整看板」进入原有概览。

[安装、统计口径与回滚](docs/HOME_STUDIO.md) · [浅色趋势模拟图](docs/assets/home-studio-light.png)

![深色首页模拟预览，使用合成数据，Windows 客户端待验证](docs/assets/home-studio-dark.png)

### 概览面板

![概览面板](docs/assets/overview.png)

### 输入框动效

| 流光 | 像素浪潮 |
| :---: | :---: |
| <img src="docs/assets/textbox.gif" alt="输入框边缘流光" width="400" /> | <img src="docs/assets/pixel-tide.gif" alt="像素浪潮随鼠标游动并流入发送按钮" width="400" /> |

### 模型滑动块粒子动效

<p align="center">
  <img src="docs/assets/slider.gif" alt="模型滑动块粒子动效" width="560" />
</p>

### 外观与语言设置

![设置面板](docs/assets/settings.png)

### 侧栏入口

在新版侧栏中，点击「更多」下方的 **Powertools** 即可打开仪表盘。再次点击或按 `Esc` 返回原工作区。旧版窄侧栏仍使用左侧栏中的仪表盘图标。

<p align="center">
  <img src="docs/assets/entry.png" alt="侧栏入口引导" width="280" />
</p>

## 快速开始

- **环境要求**：Node.js 22 或更高版本（读取 `.jsonl.zst` 压缩历史建议 22.15+ 或 24+）。
- **平台支持**：无感后台守护（`npm run setup`）支持 **macOS**（`LaunchAgent`）与 **Windows**（用户级 `HKCU\...\Run` 自启 + 无窗口后台守护，免管理员权限，自动适配 MSIX / `.exe` 安装）；独立预览窗口（`npm run desktop:preview`）目前面向 macOS。

### 方式一：让 Agent 帮你安装（推荐）

直接复制下面的提示词发给你的 AI Agent（如 Codex、Claude Code、Antigravity），它会自动完成克隆、环境检查、注册后台守护与状态核验：

```text
请帮我安装 Codex Powertools：
https://github.com/gaoyang/codex-powertools

请按以下步骤执行：
1. 先阅读 README.md 和 docs/INSTALL_AGENT.md。
2. 将仓库克隆到固定目录（默认 ~/.codex-powertools，不要放在临时目录），
   并切换到最新正式稳定版本标签（vX.Y.Z，不要直接基于 main 分支安装）。
3. 检查本机 Node.js 版本（需 >= 22），再运行 npm run setup 完成安装。
4. 不要修改或清理我现有的 Codex 会话和配置，
   也不要强制关闭当前正在运行的 Codex / ChatGPT 桌面端。
5. 安装完成后运行 npm run status 核验结果并告诉我；
   如果当前客户端已在运行且需要重启才能生效，最后提醒我即可。
```

Agent 安装流程细则见 [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md)。

### 方式二：手动在终端安装（macOS / Windows 无感守护）

按最新正式稳定版本标签（当前为 `v0.5.1`，可在 [Releases](https://github.com/gaoyang/codex-powertools/releases/latest) 查看）将仓库克隆到固定目录并运行一次安装命令，即可注册后台守护进程（macOS 使用 `LaunchAgent`，Windows 使用当前用户级 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 自启 + 无窗口后台守护，均无需管理员权限，也无需 `npm install`）：

```sh
git clone --branch v0.5.1 https://github.com/gaoyang/codex-powertools.git ~/.codex-powertools
cd ~/.codex-powertools
npm run setup
```

运行文件安装在：
- **macOS**：`~/Library/Application Support/Codex Powertools/`
- **Windows**：`%LOCALAPPDATA%\Codex Powertools\`

源码目录可用于查看状态、卸载和开发。

安装完成后**无需手动启动第二个应用或终端，也无需手动加调试端口**：以后直接像平时一样从 Spotlight / Dock（macOS）或开始菜单 / 任务栏（Windows）打开 Codex，后台守护会在启动瞬间自动为其开启本机回环随机 CDP 端口并挂载 Powertools。如果安装时 Codex 已经打开，可以退出重开一次，或运行 `npm run setup -- --relaunch` 立即重启生效。

常用选项（均通过 `--` 传递给安装脚本）：

- `--app <路径或包名>`：macOS 默认 `/Applications/ChatGPT.app`；Windows 默认自动识别 MSIX 包（`OpenAI.Codex` / `OpenAI.ChatGPT`）或常规 `.exe`，也可手动传入 `.exe` 路径或 `msix:<PackageFamilyName>`
- `--port <端口>`：固定 CDP 端口（默认 `0`，自动分配随机空闲端口）
- `--home <目录>`：指定 Codex 日志目录（默认读取 `CODEX_HOME` 或 `~/.codex`）
- `--relaunch`：若检测到已运行的普通实例，立即优雅重启并接入 CDP

查看状态或卸载（注意卸载命令是 `npm run uninstall`，不是 `npm uninstall`）：

```sh
cd ~/.codex-powertools
npm run status                 # 查看守护、进程与可用调试端口状态
npm run uninstall              # 停止并移除后台守护，并清理当前窗口挂载的入口
```

### 离线预览窗口（macOS）

如果想在不影响日常配置的情况下先体验界面，可在仓库目录运行以下命令打开独立测试窗口：

```sh
npm run desktop:preview -- --offline
```

离线预览使用本机测试服务，发消息会收到固定的测试回复。首次引导可以选「跳过」，并确认「前往 ChatGPT」。进入 Codex 后，打开左侧栏的仪表盘图标，在「设置」里调节输入框、侧栏流光与滑动块粒子动效。需要使用 OpenAI 模型时，运行 `npm run desktop:preview` 并登录。

## 数据口径

- 默认只读扫描 Codex 用户目录中的 `sessions`、`archived_sessions` 和 `session_index.jsonl`。压缩的 `.jsonl.zst` 历史需要支持 Zstd 的 Node.js（22.15 或 24 及以上版本）。支持通过 `--home DIR` 指定数据目录。进程会缓存已经解析的文件，修改过的文件在下次扫描时重读。
- 新版逐次记录按所属会话和响应 ID 去重。旧格式使用累计值的正向增量。旧分支的累计快照可能继承父会话，工具跳过这些快照并提示，所以部分旧分支的实际用量可能更高。
- 输入缓存命中率等于缓存输入 Tokens 除以输入 Tokens。搜索和日期范围按本机记录计算，统计无法覆盖其他设备或已删除的会话。
- 额度按日志中的限额 ID 展示最近一次带窗口数据的快照，可能已经跨过重置时间。日志不足时以空状态呈现。

## 开发与调试

### 开发时热加载

`npm run desktop` 和 `npm run desktop:preview` 默认开启热加载。保存工作区的 JavaScript、HTML 或 CSS 后，Powertools 会重新挂载到原窗口，保留当前面板标签和流光预览。离线测试回复的实现也会自动更新，并用于下一次请求。预览启动器、启动参数和模型配置在启动时读取，修改后需重新运行预览命令。

### macOS 独立预览

```sh
npm run desktop:preview -- --port 9222           # 在线，登录后使用 OpenAI 模型
npm run desktop:preview -- --offline --port 9222 # 离线，使用本机测试回复
```

预览命令启动本机 `/Applications/ChatGPT.app`，使用独立的临时 Electron 配置和 Codex 工作目录，并自动挂载 Powertools。指定 `--port 9222` 后，CDP 固定在 `127.0.0.1:9222`。省略 `--port` 会分配随机端口，终端会打印实际地址。若要同时运行在线和离线窗口，请给两个窗口指定不同端口。`--offline` 会启动只监听本机的测试服务，无需 ChatGPT 账号、API Key 或模型下载。桌面端可能仍会显示首次引导。

也可以连接已运行的本机模型。服务需支持 OpenAI Responses API（`/v1/responses`），并允许无凭证访问。把下方地址和模型名替换为该服务的值：

```sh
npm run desktop:preview -- --local-url http://127.0.0.1:11434/v1 --local-model MODEL
```

本机总用量汇总日常 Codex 日志及仍保存在本机临时目录中的在线和离线预览日志。`--home DIR` 可以替换日常 Codex 日志目录。在线和离线预览的当前用量都只读取本次预览的日志。按 Ctrl+C 关闭预览和统计进程。临时配置目录会打印在终端，再次启动会创建新配置。

## 参考实现

- 流光 — [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools/tree/7614efa)
- 像素浪潮 — [Jakub Antalík 在 X 上的帖子](https://x.com/Jakubantalik/status/2123457524070273426)

## 验证

```sh
npm test
```

测试在临时数据目录创建样本，覆盖逐次与累计用量、分支和归档去重、损坏的日志行、本地日期边界、搜索范围、缓存热更新、轻量 CDP 探活与报表去重、多候选端口回退、稳定 Node 路径解析，以及守护进程识别与 LaunchAgent 配置生成。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
