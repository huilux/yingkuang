# 构建与发布

本页供维护者使用。[文档目录](README.md)　·　[用户安装](user-guide.md#安装)　·　[开发与验证](../CONTRIBUTING.md)

[检查与复用](#检查与复用) · [构建安装包](#构建安装包) · [发布软件测试版](#发布软件测试版) · [验收范围](#验收范围) · [许可证与源码](#许可证与源码) · [发布内置模板](#发布内置模板)

## 检查与复用

| 触发方式 | 执行内容 |
| --- | --- |
| PR、手动运行 Desktop | 总是运行四个平台的原生检查和五个并行 WebKit 分组。Linux 另查生产 CSP、发布工具和 Rust 渲染一致性 |
| 普通合并到 main | 从第二父提交找到同仓库的 PR 运行，核实通过检查的 Git 文件树与当前内容相同。直接提交或证据不足时全量执行 |
| 推送 v 开头的标签 | 校验标签名与应用版本。优先检查同一提交的 main 运行，主线仍在检查时也可核验对应 PR |
| 手动准备预发布 | 每个平台重新构建、验收并核查许可。已验证的源码可复用单元测试、Rust 检查和渲染对照结论。Linux 仍检查生产 CSP 和最小窗口发布用例 |

[桌面工作流](../.github/workflows/desktop.yml)保留四个受保护检查名。Linux 检查汇总原生矩阵和全部 WebKit 分组。任意分组失败、取消或意外跳过都会阻止通过。只有推送工作流可以在已有可信记录时跳过两个矩阵。手动复查可执行 `gh workflow run desktop.yml --ref main -f build_packages=false`。

[校验脚本](../scripts/ci/evidence.mjs)只读取 GitHub Actions 的工作流和任务记录，检查仓库、事件、源提交、成功状态及包含 Git tree 哈希的成功步骤。PR 只能提供全量检查证明。无法核实、查询失败或目录树变化时，运行当前流程的完整检查。摘要会链接到复用来源。发布任务始终从检出的源码打包，不读取 PR 的二进制产物。

[公共准备步骤](../.github/actions/prepare-desktop/action.yml)在选择 Rust 工具链后恢复依赖。原生验证和发布使用独立的缓存键，同类型任务跨工作流共享命名空间，按平台、架构、工具链及依赖区分。PR 与标签只读取 Rust 缓存，手动 Desktop 验收也会保存当前分支的缓存，方便重复验收和 macOS Intel 构建复用。更换工具链、更新依赖或缓存过期后，可在 main 手动运行一次完整 Desktop 检查来预热缓存。缓存未命中时会正常编译。WebKit 分组无需编译 Rust。分组和本地复现见[贡献指南](../CONTRIBUTING.md#linux-界面与渲染)。

## 构建安装包

在目标系统运行对应的构建命令。项目脚本会将锁定依赖的许可证放入安装包。

```sh
# Debian/Ubuntu
npm run tauri build -- --bundles deb
# Windows
npm run tauri build -- --bundles nsis
# macOS 在对应架构的 Apple 硬件上构建，使用 ad-hoc 测试签名
APPLE_SIGNING_IDENTITY=- npm run tauri build -- --bundles dmg --ci
```

产物在 `src-tauri/target/release/bundle/`。Linux 交付使用 Ubuntu 22.04 构建。其他发行版需单独验证兼容性。

`npm run build:appimage` 只生成预备包。公开 AppImage 还需完成运行时封装、系统库来源与对应源码核对，以及原生验收，应通过发布工作流生成。

### AppImage 源码下载与故障复现

Linux 发布任务先构建静态运行时并核验源码，再编译应用。运行时容器从 `/etc/alpine-release` 读取主次版本。每份 Alpine 配方先通过 `DISTFILES_MIRROR` 请求对应版本的官方镜像，下载失败时由 `abuild` 回退到配方中的上游地址。两条路径都执行原配方的摘要校验。校验失败时停止归档。

在安装 Docker 和 binutils 的 Linux x64 环境中运行 `bash scripts/appimage/build-runtime.sh --check`。它在无外网的容器内演练超时、重试、回退和损坏文件，再仅对构建容器屏蔽 musl 原站，从头构建运行时。命令会打印独立的检查目录。涉及运行时、下载测试或桌面发布工作流的 PR 会触发此检查，手动执行 Desktop 并开启 `build_packages` 也会触发。检查产物不会进入发布包。

排查时先看日志中的 `Fetching` 地址与报错。运行时下载的连接上限为 8 秒，瞬时错误最多重试两次，单次传输上限为 240 秒。Ubuntu 源码收集遇到 APT 失败或超时时，改在干净目录中从 Launchpad 查找相同版本，并核对描述文件及 SHA-256。若全部来源均不可用，应在恢复后重跑失败任务。若摘要不符，应先核实配方、版本与下载内容，保留原始校验要求。

## 发布软件测试版

1. 使用 `npm run version:set -- <版本>` 同步版本，完成贡献指南中的相关检查，更新 [CHANGELOG](../CHANGELOG.md)，提交 PR 并合入 main。
2. 切换到已同步的 main，创建与该完整提交 SHA 一致的标签和 Pre-release 草稿。下面使用 Bash。版本号需替换为 `package.json` 中尚未发布的版本，发布说明文件需预先准备。

   ```sh
   release_version=$(node -p 'require("./package.json").version')
   release_commit=$(git rev-parse HEAD)
   git tag -a "v$release_version" "$release_commit" -m "Yingkuang $release_version"
   git push origin "v$release_version"
   gh release create "v$release_version" --target "$release_commit" \
     --verify-tag --draft --prerelease --title "映框 $release_version" \
     --notes-file /path/to/release-notes.md
   ```

3. 在同一终端启动[测试版发布工作流](../.github/workflows/beta-draft.yml)。

   ```sh
   gh workflow run beta-draft.yml --ref main \
     -f release_tag="v$release_version" -f include_macos=true
   ```

   默认构建 Linux 和 Windows。`include_macos=true` 加入 Apple 芯片和 Intel DMG。工作流确认草稿同时处于 draft 与 prerelease 状态，核对实际远端标签、草稿指向和构建提交三者一致后，只上传至该草稿。

4. 等待全部构建、验收和汇总成功，核对最终附件、`SHA256SUMS.txt`、技术材料和实机测试结果。发布说明应列出通过范围与待验证事项，再公开草稿。

已公开的标签和安装包不覆盖，修复使用新版本。日常 PR、main 和标签 CI 只做检查。手动 `Desktop checks and packages` 的 `build_packages` 用于构建检查，公开交付仍走上述发布流程。

包含 macOS 时，最终为五个安装包、统一校验文件和一个 `*_release-materials.zip`，共七个附件。仅 Linux/Windows 时为五个。中间清单和测试 ZIP 在汇总后从草稿移除，记录保留在技术材料中。

汇总失败时，仅在应用源码未变化且差异属于工作流允许的验证文件时，才可使用 `assemble_only` 和 `build_commit` 恢复。程序、资源或依赖变化应重新构建。

## 验收范围

| 产物 | 自动检查 |
| --- | --- |
| Linux DEB | 元数据、桌面入口、实际安装、原生窗口、安装后许可及卸载 |
| Windows EXE | 安装、原生窗口、主题切换与设置保留、系统主题响应及卸载 |
| Linux AppImage | 载荷与源码来源、解压和启动、真实 PNG/JPEG 导入、模板与字体、旋转和原生导出、Wayland 高清画布与窗口操作 |
| macOS 两种 DMG | 挂载、架构、ad-hoc 签名、系统动态库、安装包内许可与原生窗口 |

在干净环境中补充实测照片导入、裁切旋转、字体、当前与批量导出、取消重试、升级和会话恢复。界面专项见[回归入口](design-system.md#回归入口)。

Windows 测试包未做可信代码签名，缺少 WebView2 时需联网安装运行时。macOS 实验性包未做 Developer ID 签名和 Apple 公证，Gatekeeper、首次安装及照片处理仍需实机验证。正式签名和公证需另外配置凭据。

## 许可证与源码

`npm run licenses:collect` 生成当前 Rust 目标的依赖清单和许可正文。指定目标可使用 `npm run licenses:collect -- <目标三元组>`。依赖升级后需重新核对材料。

- `missingTexts` 表示缺少必要正文，阻止打包。
- `reviewRequired` 保留上游署名或 SDK 等核对事项，正文齐全不代表核对完成。
- macOS 通过 [版本化记录](../licenses/macos-review.json) 和 [核对说明](../licenses/MACOS-REVIEW.md) 匹配依赖、作者元数据与声明摘要。未知或变更事项阻止汇总。
- AppImage 额外核对实际携带的系统库和运行时，提供适用的原始声明与对应源码。

安装包内保留必要许可。技术材料提供依赖清单、检查记录和所需源码，不要求普通用户下载。原始许可与来源索引见 [licenses](../licenses/README.md) 和 [第三方许可](../THIRD_PARTY_NOTICES.md)，不得作为冗余文档删除。

## 发布内置模板

模板放在 `template-feed/`，通过 [Official template feed](../.github/workflows/templates.yml) 工作流独立发布到 [GitHub Pages](https://huilux.github.io/yingkuang/)。main 上只有模板数据或站点生成脚本变化时才自动部署。只修改校验逻辑或工作流时仍验证签名，保留已上线的站点。需要重新部署时可在 main 手动运行。更新模板不需要创建软件 Release 或重打安装包。

### 准备与验证

统一编辑 [templates/official.json](../templates/official.json)。应用内的备份可能含私人照片封面和个人模板，只将核对过的版式合入创作源。文件职责、增删模板和常见问题见[官方模板维护](template-management.md)。

查看 `template-feed/index.json`，选择未使用的版本和更大的 revision。下面以 Bash 为例。私钥路径指向维护者自行保管的位置，请勿把私钥写入仓库。

```sh
template_version=2026.12.19
template_revision=15
npm run templates:audit -- --strict
npm run templates:prepare -- \
  --version "$template_version" --revision "$template_revision" \
  --notes "说明新增或修改的模板" \
  --min-app-version 0.6.0-beta.3 \
  --key /secure/path/official-ed25519.pem
npm run templates:check
npm test
```

最低应用版本必须与所用渲染能力一致。`alignments` 和 `distributions[].range` 需要 `0.5.9-beta.3` 或更新版本。含品牌格式、图形图层和新增字体的统一官方库需要 `0.6.0-beta.3` 或更新版本。普通模板内容更新不必提高软件版本。

更新时提供完整官方目录，保留已有模板 ID（包括 `curated-` 前缀），以便沿用用户收藏、默认选择和本机修改。推荐款在 `tags` 中添加「精选」即可。

### 部署与离线快照

提交 `templates/official.json`、新增的 `template-feed/releases/<版本>/`、`template-feed/index.json` 和 `template-feed/index.sig`，通过 PR 合入 main。工作流拒绝修改或删除历史模板版本，并使用仓库 Secret `TEMPLATE_SIGNING_PRIVATE_KEY` 部署签名站点。部署后核对站点版本、签名和模板内容。

用户在应用内「检查更新」，或下载官方模板包离线导入。更新保留个人模板、本机修改、默认选择和已编辑照片。断网或校验失败时继续使用本地版本。

若还需让后续安装包自带这批模板，先确认软件版本不低于模板最低版本，再在同一终端同步离线快照。

```sh
npm run templates:sync -- --version "$template_version"
npm test
npm run build
```

一并提交 `src/data/builtin-templates.json`、`src/data/bundled-template-package.json` 和 `src/data/template-update.json`。只同步快照不会生成安装包。

私钥应安全备份，不能进入仓库、日志、安装包或站点。部署私钥需与 `src/data/template-update.json` 的公钥匹配。更换公钥需发布支持新公钥的软件。
