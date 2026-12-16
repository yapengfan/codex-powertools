# 发布 Powertools 更新

更新器读取 yapengfan/codex-powertools 的最新稳定 GitHub Release。内置更新仅接受比本机版本更高的版本。首次发布需高于已有源码安装的版本，每次发布都使用新的三段式版本号，标签为 `v<version>`。

## 分支与发布约定

- `main` 作为日常开发集成主干：每个功能或修复从 `main` 切出短期分支（如 `feat/*`、`fix/*`、`docs/*`），验证通过后合入 `main` 并删除短期分支；合入 `main` 不等同于立即发布新版本。
- 新用户安装默认检出最新正式稳定标签（`v<version>`），不直接基于 `main` 安装；因此涉及新增平台支持或对外用法变更的 README 更新，建议随对应发布版本一起更新，避免主页文档超前于最新正式版。
- 如需在正式发布前向测试用户分发预览包，在 GitHub 上创建带预发布后缀的标签（如 `v0.2.0-beta.1`）并标记为 Pre-release，不要发布为最新稳定版本，避免正式用户的自动更新器拉取测试版。

## 首次发布

本仓库已配置独立的 `release.pub`。发布时使用配套的 Ed25519 私钥并在仓库外妥善备份。以下步骤仅供新分叉初始化使用，已有安装的仓库请勿直接替换密钥。将公钥作为仓库根目录的 `release.pub` 提交到默认分支，并包含在首个发布标签中。例如，在仓库根目录运行以下命令，私钥路径应是尚未使用的文件名。

```sh
openssl genpkey -algorithm ED25519 -out ~/powertools-release-private.pem
openssl pkey -in ~/powertools-release-private.pem -pubout -out release.pub
```

源码安装会复制该公钥。首次发布前安装的用户会在发现首份清单时，从项目默认分支通过 HTTPS 读取公钥，验签通过后将其固定在本地。后续发布使用同一把私钥。

## 每次发布

1. 在 `main` 上更新 `package.json` 的 `version`，同步更新 `README.md` 与 `README.en.md` 手动安装命令中的最新正式版本标签（以及本次发布的对外功能说明），运行 `npm test`。用独立的测试配置验收正在生成的回复、输入草稿和多窗口重新挂载。
2. 提交版本变更并在该提交上打正式标签、推送到远端：

   ```sh
   git tag -a v<version> -m "v<version>"
   git push origin main --follow-tags
   ```

3. 在待发布标签对应的干净工作区上运行打包命令。

   ```sh
   npm run release:pack -- --key ~/powertools-release-private.pem
   ```

   默认 `--activation reload` 只切换 Powertools。确实需要重新启动 Codex 时指定 `--activation restart` 并在说明中写明原因。可通过 `--min-node 22.15.0` 指定更高的最低 Node.js 版本。
4. 在 GitHub 上创建对应 `v<version>` 标签的草稿 Release，上传 `dist/release.json` 和 `dist/powertools.json`，确认附件完整后发布为最新稳定版本。前者包含签名、包大小与 SHA-256，后者包含运行文件。打包命令只生成本地文件。
   在 Release 正文中用以下两个二级标题分别填写更新说明。新版客户端按当前界面语言显示对应章节。旧客户端若需要简短说明，打包时可选传入 `--notes`。

   ```markdown
   ## 中文更新说明
   - 本版改动

   ## English Release Notes
   - Changes in this version
   ```

5. 从已安装的上一版本打开「设置 → 软件更新」，确认检查、下载、应用和新版本号。

固定启动器读取 boot.json，在切换前记录上一版，验证新版挂载后提交。新版本须保持启动器协议 v1，即导出 desktop/managed.mjs 的 start 方法，报告等待、挂载中和已挂载状态。需要更换启动器协议或固定公钥时，使用新源码重新运行 setup。卸载会删除独立运行目录，保留源码和日志。
