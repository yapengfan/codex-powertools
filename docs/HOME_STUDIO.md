# Home Studio 首页看板

本分支以 v0.4.0（`45e2528`）为基线，沿用 MIT 许可。功能和布局参考了 [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) 和 [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools) 的看板示例。首页组件独立实现，未引入参考项目源码、素材或新的运行时依赖。

**默认关闭**。安装本分支后，打开 **Powertools → 设置 → 首页看板**，按 Esc 返回 Codex 或 ChatGPT 新会话。关闭同一开关即可移除首页看板。开关单独保存在 `codex-powertools.home-studio.v1`，不写入原有的外观配置。

## 模拟预览

以下截图来自 Chromium 模拟页面，使用合成数据。Windows Codex 桌面客户端的真实挂载尚待验证。

| 深色 · 中文概览 | 浅色 · English 趋势 |
| --- | --- |
| ![中文概览](assets/home-studio-dark.png) | ![English trends](assets/home-studio-light.png) |

在本分支根目录运行 `npm run home:preview`，用浏览器打开生成的 `dist/home-studio.html`。模拟页为演示自动开启开关，可用顶部控件切换主题、语言和页面。页面使用实际看板的渲染代码和内存样本，不连接桌面客户端、不读取个人 Codex 日志。模拟输入框不会发送消息。

## Windows 试用

需要 Git 和 Node.js 22 或以上版本。读取压缩日志建议使用 Node.js 22.15+ 或 24+。无需安装 npm 依赖。

**已有 Powertools 时**，先记录当前版本和安装时的 `--home`、`--app`、`--port` 等参数。下方单独的源码目录可保留原检出，但 `setup` 会更新同一用户的后台守护和自启设置。若原先使用自定义参数，请在安装和回滚时都沿用。

在 PowerShell 中运行以下命令。

```powershell
git clone --branch feature/home-studio https://github.com/yapengfan/codex-powertools.git "$HOME\.codex-powertools-studio"
Set-Location "$HOME\.codex-powertools-studio"
npm run setup
npm run status
```

保存手头的工作后，正常退出并重新打开 Codex。如果已经有可用的本机 CDP 端口，也可在没有其他 Powertools 守护占用该窗口时使用 `npm run desktop -- --port 端口号` 作临时测试，跳过 `setup`。按 Ctrl+C 停止监听，再运行 `npm run sidebar -- --remove --port 端口号` 移除挂载。

本分支保留上游版本号和更新机制。应用其他正式版更新可能替换试用版。可在设置里核对构建提交。

## 统计与刷新

- **会话、活跃天数和响应**按当前 Codex 日志目录中已记录的用量计算，包含归档。空会话不计数。时间范围截止到今天，按每个会话最后一次用量所在的本地自然日去重。跨天会话只计一次，有用量的每一天都计活跃。响应按原有会话和响应 ID 去重，旧格式累计快照只取正增量，不推算响应次数。
- **Token、缓存及模型**沿用原有用量记录。命中率为缓存输入总量除以输入总量。最常用模型按已知模型的响应数排序，平局或仅有旧日志时按 Token 量排序。分母为零或模型未知时显示破折号。
- **筛选与趋势**支持全部、近 30 天和近 7 天。指标及趋势同时跟随项目和时间筛选。趋势可切换 Token 和响应数，长历史合并为至多 30 个时间段。热力图固定显示所选项目最近 182 个本地自然日，右下角为今天，颜色按每日 Token 用量分级。悬停或聚焦后用方向键可查看明细。
- **额度**按 300 和 10080 分钟识别窗口，显示账号剩余比例和本地重置时间，独立于项目和时段。已过期的值标为采样时剩余，缺失的窗口显示暂无快照。沿用已有客户端额度订阅和本机日志，首页不发起额外请求。
- **数据路径**复用 `buildReport`、每日聚合、文件缓存及 30 秒报表刷新机制。新增每日项目汇总只含会话数量和模型响应计数。前端筛选不重新扫描文件，不上传数据。点击「完整看板」进入已有看板的当前用量概览，首页筛选独立于完整看板。

## 挂载与验证

只在当前工作区内有唯一可见的首页编辑器和前置可见问候语时插入 Shadow DOM。Codex 使用带 home 标记的专用编辑器，在 Windows 首页信息流内也识别 div.heading-xl。ChatGPT 需要首页信息流、标记为 home 的原生 ChatGPT 表单和可编辑的 Markdown 输入框。看板放在表单外，不修改原生图表或消息。进入会话、页面不明确或打开完整看板时撤下宿主。两种模式共用开关，显示的都是本机 Codex 统计。

运行 `npm test`。有 Playwright 和 Chromium 时会自动运行浏览器集成用例，缺少它们时该用例会明确跳过。开发环境可用 `npm install --no-save --package-lock=false playwright` 和 `npx playwright install chromium` 准备测试，也可用 `CHROME_BIN` 指定本机 Chromium 路径。它们只用于测试。

**Windows 实机回归步骤**

1. 在实际 Codex 新会话检查欢迎语、看板、输入框的顺序。客户端版本可能使用不同的标题或输入框标记，无法确认时组件会保持隐藏。
2. 切换聊天记录、ChatGPT、工作区、侧栏折叠和完整看板，再返回新会话，检查无残留或重复挂载，输入、快捷键和已有动效正常。
3. 核对系统缩放、浅深色和中英文，使用本机日志和真实额度核对数值与刷新。关闭开关并重启，检查开关和其他设置独立保存。

## 回滚

只想恢复原生首页时，关闭「首页看板」即可。要回到之前安装的版本，在原版本的源码目录用原参数重新执行 `npm run setup` 和 `npm run status`，再正常重启 Codex。

如需准确回到本项目的 v0.4.0 基线，可用试用目录中已获取的基线分支。

```powershell
Set-Location "$HOME\.codex-powertools-studio"
git switch --detach origin/base/v0.4.0
npm run setup
npm run status
```

如需移除整套 Powertools 后台守护和自启项，使用 `npm run uninstall`。无需清理 Codex 会话、日志或配置。

## 第二阶段：账户统计（试用分支）

首页数据源独立于时间筛选，可切换「当前环境」「本机总用量」「账户总用量」。选择保存在本机页面设置中，原有默认仍为当前环境。账户统计沿用 Nivea Ink（MIT，Copyright 2026 Yapeng Fan）已验证的 Codex CLI App Server 方案，独立实现 Node.js 适配器。仅调用 initialize、initialized 和 account/usage/read，CLI 自行管理认证，不请求或存储登录凭据；不持久化原始响应、会话数据或账户缓存。

- 账户模式的全部 Token 为官方 lifetimeTokens；7/30 天为已报告日桶之和，缺少日桶的日期显示未报告，不默认填零。活跃天数为已记录的正用量天数。单日峰值、最长任务和连续活跃为账户摘要指标，不随时间范围变化。
- 账户时间轴按 UTC；本地时间轴沿用本地自然日。账户模式不提供未经验证的项目、响应或缓存命中率统计。两类统计不相加，原有额度独立于数据来源。
- 账户查询仅在正常在线监听环境启用，每 5 分钟刷新，失败后每分钟重试；最近成功快照最多保留 10 分钟并标记缓存，随后显示不可用。不绑定持久账户标识，切换账户时应重启守护以清除旧快照。
- 账户数据采集不阻塞本地报表，初次数据可能在下一次 30 秒报表更新时出现。账户不可用时原有本地统计可正常选择。离线和独立预览不访问账户服务。
- 本机部分记录提示的悬停说明包含无效行、不可读、不支持及旧分支四类数量。首页热力图新增月份标记，悬停显示日期与统计口径。
- 完整看板新增独立的「账户总用量」视图，提供累计 Token、所选范围内已报告 Token、活跃日、单日峰值、最长任务和连续活跃指标。支持累计、90 天、30 天和 7 天筛选；累计模式以 lifetimeTokens 为准，筛选模式只合计对应范围内实际返回的日桶。
- 账户看板提供 UTC 日历热力图（最多 365 天）、最多 30 个区间的趋势和逐日已报告数据表。缺失日期以“未报告”标识，不推断为零；日桶与 lifetimeTokens 的一致性单独展示。账户统计不包含未经接口提供的项目、模型或逐请求明细；账户模式下隐藏本地请求页入口，切回本机统计后恢复。
- 首页账户来源的「完整看板」按钮直接进入账户分析视图。账户统计与本机日志统计保持独立，不相加；原有本机看板和额度功能不变。

验证：运行 `npm test`，重点检查账户 lifetime 总量、7/30/90 天筛选、UTC 日期、缺失日桶、缓存状态、账户/本机模式切换及重启。第一阶段实机适配分支仍保留，回滚时在第一阶段源码目录执行原 setup 命令。

### Windows 登录时启动客户端（可选）

若客户端在守护之前启动，守护会保留已有会话，无法给运行中的进程补加 CDP 参数。使用固定端口安装后，可先关闭 ChatGPT 自带的登录启动，再在 `%LOCALAPPDATA%\Codex Powertools` 新建空文件 `launch-client-at-login`。下次登录时，Powertools 启动脚本会按安装时的端口启动客户端。已有进程、端口占用或自动端口模式下会跳过。执行结果见 `logs/login.log`。删除标记文件并恢复原来的 ChatGPT 登录启动选项即可回滚。卸载 Powertools 前也请恢复该选项。
