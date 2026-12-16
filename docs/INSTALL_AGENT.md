# Agent 安装与维护指南

本文档面向帮助用户安装、升级或卸载 **Codex Powertools** 的 AI Agent（如 Codex、Claude Code、Antigravity 等）。请按以下步骤安全执行。

## 核心原则

1. **零第三方依赖**：项目只使用 Node.js 标准库，**不需要运行 `npm install`**。
2. **按正式版标签安装**：`main` 为日常开发集成主干。首次安装优先切换到本仓库最新正式稳定版本标签（`vX.Y.Z`，跳过 `-alpha` / `-beta` / `-rc` 等预发布标签）后再执行 `npm run setup`。尚无稳定版本时使用 `main`。
3. **源码与运行目录**：建议保留 `~/.codex-powertools`（Windows 可用 `%USERPROFILE%\.codex-powertools`）作为维护用源码目录。安装器将固定启动器与各版本运行文件复制到 `~/Library/Application Support/Codex Powertools/`（macOS）或 `%LOCALAPPDATA%\Codex Powertools\`（Windows）。
4. **不触碰用户数据**：不要修改、移动或清理 `~/.codex` 中的会话日志、配置与登录状态。
5. **默认不强行重启客户端**：除非用户明确要求立即重启，否则执行 `npm run setup` 时**不要**附带 `--relaunch`，避免打断正在进行的对话。
6. **卸载命令注意**：卸载脚本是 `npm run uninstall`，不要运行 `npm uninstall`。

## 1. 环境预检

执行安装前先检查以下三项：

1. **操作系统**：
   - macOS（`darwin`）：支持 `npm run setup` 注册无感后台 `LaunchAgent` 守护进程。
   - Windows（`win32`）：支持 `npm run setup` 注册当前用户级 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 自启项（`CodexPowertoolsAgent`）与无窗口后台守护进程（无需管理员权限），自动适配 MSIX（Microsoft Store）与常规 `.exe` 安装。
   - Linux：暂不支持 `npm run setup` 无感守护；克隆到固定目录后告知用户手动开启客户端 CDP 端口，再运行 `npm run desktop -- --port 9222`。
2. **Node.js 版本**：
   - 运行 `node -v`，要求 **Node.js 22 或更高版本**（如需解析 `.jsonl.zst` 压缩历史，建议 22.15+ 或 24+）。
   - 如果本机未安装或版本低于 22，停止安装并提示用户先升级 Node.js。
3. **目标桌面应用路径**：
   - **macOS**：默认路径为 `/Applications/ChatGPT.app`。若不存在，检查 `~/Applications/ChatGPT.app` 或 `/Applications/Codex.app`，并通过 `-- --app <绝对路径>` 传入。
   - **Windows**：默认自动检测 MSIX 包（优先 `OpenAI.Codex*`，其次 `OpenAI.ChatGPT*`）或常见 `.exe` 安装目录；若未自动识别，向用户确认 `.exe` 路径或 MSIX 包名并通过 `-- --app <路径或包名>` 传入。

## 2. 首次安装（macOS / Windows）

```sh
git clone https://github.com/yapengfan/codex-powertools.git ~/.codex-powertools
cd ~/.codex-powertools
LATEST_TAG=$(git tag -l 'v[0-9]*.[0-9]*.[0-9]*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -n 1)
git checkout "${LATEST_TAG:-main}"
npm run setup
```

- 优先切换到最新正式稳定 GitHub Release 对应的 `vX.Y.Z` 标签；如果仓库中尚无正式标签，从 `main` 安装。
- 如果 `~/.codex-powertools` 已存在：
  - 先检查 `git -C ~/.codex-powertools remote -v` 是否为 `codex-powertools` 仓库；若是，已安装的用户走下方更新流程，首次注册后台守护时在工作区干净的前提下先执行 `git fetch --tags origin` 并切换到最新正式标签，再运行 `npm run setup`。
  - 若是无关目录，不要覆盖，先询问用户改用其他目录。
- 常用可选参数（按需传递）：
  - `-- --app /path/to/App.app`：指定非默认应用路径。
  - `-- --port 9222`：固定 CDP 调试端口（默认 `0`，自动分配随机空闲本机回环端口）。
  - `-- --home /path/to/.codex`：指定自定义 Codex 数据目录（若终端已设置 `CODEX_HOME`，`npm run setup` 会自动继承其绝对路径）。
  - `-- --relaunch`：仅当用户明确同意立即重启当前客户端时才使用。

## 3. 安装后核验

安装完成后运行以下命令核验，并将结果简明汇报给用户：

```sh
cd ~/.codex-powertools
npm run status
npm test
```

向用户汇报时至少包含：
- 安装目录与当前版本（`git describe --tags --exact-match 2>/dev/null || git rev-parse --short HEAD`，并可附 `git rev-parse --short HEAD`）
- 后台守护运行状态与配置路径（macOS 为 `~/Library/LaunchAgents/com.codex-powertools.agent.plist`，Windows 为 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\CodexPowertoolsAgent` 与 `%LOCALAPPDATA%\Codex Powertools\start-agent.ps1`）
- 当前 Codex 进程状态与调试端口状态
- **重启提醒**：如果 `npm run status` 显示 Codex 已在运行且为「未启用 CDP」，提醒用户「退出并重新打开一次 Codex 桌面端即可生效」（或在没有进行中对话时手动运行 `npm run setup -- --relaunch`）。

## 4. 更新 / 升级

打开 Powertools「设置 → 软件更新」，检查更新并按提示下载、应用。常规版本只重新挂载 Powertools。若提示重启 Codex，由用户决定时机。升级后通过 `npm run status` 核对生效版本。维护者发布方式见[发布指南](RELEASE.md)。

需要从指定源码重新安装时，在工作区干净的前提下执行 `git fetch --tags origin` 并切换到目标正式标签（或用户指定的提交），保留 plist 中自定义的 `--app`、`--port`、`--home` 参数并运行 `npm run setup`。此操作将活动版本切换为当前源码版本。

## 5. 卸载

```sh
cd <安装目录>
npm run uninstall
npm run status
```

- 如果安装时指定了固定端口，可运行 `npm run uninstall -- --port <端口>` 以便同时从运行中的窗口移除入口。
- 确认 `npm run status` 显示后台守护「未安装 / 未运行」后，再按用户意愿决定是否删除安装目录（默认 `~/.codex-powertools`）及日志文件（`~/Library/Logs/codex-powertools/agent.log`）。
