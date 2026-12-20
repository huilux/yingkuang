# 贡献指南

欢迎报告问题和提交改进。原创代码与文档采用 MIT，贡献者应有权按该许可证提供改动。新增第三方素材需保留来源和原始许可证。

[文档目录](docs/README.md)　·　[架构说明](docs/architecture.md)　·　[工作区设计规范](docs/design-system.md)　·　[构建与发布](docs/release.md)

## 开发环境

使用 [.node-version](.node-version) 指定的 Node.js 和 [rust-toolchain.toml](rust-toolchain.toml) 指定的 Rust。通过 rustup 运行 Cargo 时会自动选择项目工具链。

| 系统 | 前置依赖 |
| --- | --- |
| Linux | C/C++ 编译工具、pkg-config、OpenSSL 开发包、WebKitGTK 4.1、librsvg、AppIndicator、patchelf |
| Windows | Visual Studio Build Tools 的「使用 C++ 的桌面开发」、Windows SDK、WebView2、MSVC Rust 工具链 |
| macOS | Xcode Command Line Tools（`xcode-select --install`） |

Ubuntu 22.04 的依赖安装方式见 [桌面 CI](.github/workflows/desktop.yml)，其他系统参考 [Tauri 前置依赖](https://v2.tauri.app/start/prerequisites/)。

在仓库根目录执行以下命令即可启动桌面版。

```sh
npm ci
npm run tauri dev
```

`npm run dev` 仅用于浏览器界面开发。原片处理和正式导出需要桌面版。作品的内置字体随项目提供，界面使用系统字体。可选的 `vips` CLI 用于加速 JPEG 编辑预览，缺失时使用 Rust 路径。

## 验证

修改应用代码后，运行测试和构建检查。

```sh
npm test
npm run build
```

涉及 Rust 时，另行检查格式、原生测试和静态分析。

```sh
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --manifest-path src-tauri/Cargo.toml --lib --locked
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
```

Node 测试覆盖模板、会话、几何、导出流程和资源校验。构建检查版本、类型及资源体积。Rust 测试覆盖图像编码、EXIF/ICC、字体和文件写入。专项 Node 测试入口见 [package.json](package.json)。

常规测试使用生成图片和仓库字体，不需要私人原片。部分压力测试依赖本机照片，按名称单独运行对应的 `#[ignore]` 测试。纯文档改动检查链接、路径与命令即可。

### Linux 界面与渲染

安装系统 Python 的 PyGObject、GTK 3、WebKitGTK 4.1、Xvfb 和 curl。界面对齐检查需要能显示中文的系统字体，Ubuntu CI 使用 `fonts-wqy-zenhei`（文泉驿正黑）。水印渲染仍使用项目内的字体。

复现 CI 的单个分组时，使用下方脚本。脚本启动独立 Vite 服务和 Xvfb，结束后关闭服务。`parity` 会让两个浏览器对照阶段共用一个 Xvfb，并把完整报告留在临时目录，只向终端输出进度，避免显示服务器清理和大报告日志阻塞 CI。默认端口为 1422，可用 `WEBKIT_PORT` 指定其他空闲端口。

```sh
python3 scripts/webkit_suites.py
bash scripts/ci/webkit.sh --suite core --shard 1/2
bash scripts/ci/webkit.sh --suite extended --shard 2/3
bash scripts/ci/webkit.sh --suite release
bash scripts/ci/webkit.sh parity
```

分组编号从 1 开始，按清单顺序轮流分配。核心组在 1100 × 720 下执行，扩展组使用 1440 × 920。发布组预留 20 个最小窗口用例，也会在正式打包时运行。需要多次运行单个脚本时，可自行启动开发服务器。

```sh
npm run dev -- --host 127.0.0.1 --port 1422 --strictPort
```

在另一终端运行完整界面检查和渲染对照。测试期间保持服务运行和源码不变。

```sh
GDK_BACKEND=x11 xvfb-run -a /usr/bin/python3 scripts/run-webkit-regressions.py http://127.0.0.1:1422 --suite all
GDK_BACKEND=x11 /usr/bin/python3 scripts/render-parity.py http://127.0.0.1:1422
```

第一条检查完整界面交互，第二条将模板卡片、画布与真实 Rust 输出对照。修改几何、字体、模糊或阴影时应运行相应对照。`GDK_BACKEND=x11` 避免测试窗口误用桌面的 Wayland 会话。

`parity` 还会运行[全模板笔画对照](scripts/template-ink-parity.js)。每款官方模板检查 72 个基础组合和 160 个补充组合，分别覆盖常用画幅、精确尺寸、单项 EXIF 和长器材名。另用 200 组大字号样例检查手动字距，用 48 组日期、器材和 Tab 样例检查四档字重，另用 24 组大字号样例核对跨空格字偶距与组合重音。额外使用带文件名、留白、格内缩放的拼图逐个检查低质量 JPEG 圆点。WebKit 记录笔画边界，从可编辑文档走导出规划和文字冻结流程，[Rust 测试](src-tauri/src/export/layout_parity.rs)逐层绘制同一请求，检测图层相交、越界以及两端的尺寸和中心偏移。另选取部分样例按长边 480、1080 和 3840 像素复核。测试独立比对可见图层集合，并针对 480 × 203 成品逐个隐藏圆点，在真实 PNG、JPEG 80 和 JPEG 92 编解码后检查局部色差。对含独立圆点的横向布局另测 480 × 160、320 × 135、480 × 120 和 480 × 203 极低质量输出。用 [组合编辑回归](scripts/combination-layout-regression.js) 验证整组和单个成员的双轴位移、跨组对齐与微调，再用 [编辑器导出回归](scripts/layout-editing-regression.js) 比对真实画布和出队前的导出请求。[笔画边界回归](scripts/print-constraints-regression.js)另外检查字体宽度、紧凑行高、胶囊描边与分隔点微调。[预览尺寸回归](scripts/proof-resolution-regression.js)验证同一比例下改变输出大小时的细线。模板改变后需要先同步离线目录，测试才能读取新版。

用 `--suite core` 运行保存、关闭、恢复、导入、导出及渲染等核心流程，`--suite extended` 运行其余专项。`--suite all` 在同一视口串行执行两组，适合排查用例间的状态影响。新增独立回归需登记在 [UI 清单](scripts/ui-checks.json)，Node 和 Python 测试会检查遗漏、重复和分组覆盖。

每个 WebKit 回归之间会保留一个短暂的 Tauri callback 排空间隔，避免上一项卸载 React 后的迟到 IPC 回调污染下一项。失败时先看对应任务的最后一条 `running` 或 `progress`，再按相同分组和窗口复现。通过后，任务摘要列出耗时最长的五项。修改 CI 时还要验证[复用条件和合并检查](docs/release.md#检查与复用)。

也可直接在 URL 后指定 `scripts/` 中的脚本名。下面单独检查裁切、工作区切换和导出翻样。其他场景见[回归入口](docs/design-system.md#回归入口)。

```sh
GDK_BACKEND=x11 xvfb-run -a /usr/bin/python3 scripts/run-webkit-regressions.py \
  http://127.0.0.1:1422 crop-continuity-regression.js studio-navigation-regression.js continuous-proof-regression.js
```

构建前端后检查生产 CSP。

```sh
GDK_BACKEND=x11 xvfb-run -a /usr/bin/python3 scripts/check-csp.py
```

模拟 IPC 的界面测试不替代真实文件处理，也不代表 Windows/macOS 实机验收。CI 的平台与步骤见 [工作流](.github/workflows/desktop.yml)。

### 模板与发布工具

模板更新执行 `npm run templates:check`。修改发布工具时，使用 Python 3.11 或更高版本运行以下测试。

```sh
python3 -m unittest discover -s scripts -p 'test_ci*.py'
python3 -m unittest discover -s scripts -p 'test_beta_release.py'
python3 -m unittest discover -s scripts -p 'test_appimage*.py'
```

需要测试真实模板站点时，可单独运行联网检查。该检查独立于离线单元测试。

```sh
cargo test --manifest-path src-tauri/Cargo.toml --lib --locked \
  templates::tests::official_feed_network_smoke -- --ignored --nocapture
```

画布性能可通过界面回归入口执行 `zoom-performance.js`。运行 `bash scripts/ci/webkit.sh workspace-benchmark.js` 可比较千张模拟照片的项目摘要、换片、批量预演和模板合并，并检查 6,000 张照片的项目体积。脚本预热两轮后记录九轮同步耗时的中位数，不计文件读写、界面绘制和异步摘要耗时。计时器分辨率不足时可能显示 0。原生导出基准参数见 `python3 scripts/benchmark-export.py --help`。记录系统、CPU、构建模式、照片尺寸、模板和重复次数，区分预览与导出耗时。

同一脚本还会移动一组曝光参数，在 1,000 张拍摄时刻各异的模拟照片上单独执行一次异步试算。`positionTrial` 记录首批样片可用时间、全部试算时间和读取已确认排版的耗时，并检查 999 个目标都发生了预期更改，确认时没有重新排版。此项包含分段等待，不含 React 提交、磁盘保存和真实导出。

## 提交与兼容性

- 提交聚焦一个问题，说明复现步骤、改动原因和验证结果。安全问题按 [SECURITY.md](SECURITY.md) 私密报告。
- 改动渲染时同时核对模板预览、主画布和 Rust 导出。改动模板或会话结构时验证旧数据迁移、个人修改与损坏恢复。
- 开发脚本、测试、锁文件和必要文档随代码提交。不要提交私人照片、完整个人路径、账号、证书、签名私钥、任务笔记或一次性调试材料。
- 生成输出放在已忽略的 `test-output/`，本机资料可放在已忽略的 `.local-dev/`。不要提交 `node_modules/`、`dist/` 或 `target/`。
- 版本变更使用 `npm run version:set -- <版本>`。打包和模板发布见[构建与发布](docs/release.md)。

## 文档维护

- [README](README.md) 介绍产品和快速上手步骤。[文档目录](docs/README.md) 按任务链接到指南的具体章节。调整标题后检查所有引用该标题的链接。
- [使用指南](docs/user-guide.md) 也会随 macOS 测试材料作为 `TESTING.md` 分发。保留可独立阅读的正文。改动键位时同步核对[应用内帮助](src/KeyboardHelp.tsx)和[命令列表](src/workspace/commands.ts)。
- [架构说明](docs/architecture.md) 记录数据和模块边界，[工作区设计规范](docs/design-system.md) 记录当前交互。研究记录标明调研时间，避免与当前行为混淆。[变更记录](CHANGELOG.md) 只列已公开的版本。

## 图片与图标

演示图需有公开分发授权，移除 EXIF/GPS 等附加元数据并控制尺寸和体积。字体文件、来源清单和各自的 OFL 正文应一并保留，见[素材与第三方许可](THIRD_PARTY_NOTICES.md)。

文档截图放入 `docs/images/`，记录拍摄素材的来源，注明演示参数。截取实际应用窗口，检查文件名、本机路径、作者、位置和最近项目，再核对图片附加元数据。README 中用相对路径和有意义的替代文字链接到原尺寸截图。

应用图标以[矢量源文件](assets/branding/app-icon.svg)为准。修改后，在仓库根目录用项目锁定的 Tauri CLI 生成桌面图标和 1024 px 的 PNG 预览。

```sh
npm run tauri icon -- assets/branding/app-icon.svg --output test-output/generated-icons
npm run tauri icon -- assets/branding/app-icon.svg --output test-output/icon-preview --png 1024
```

将 `generated-icons` 顶层的 PNG、ICO、ICNS 同步到 `src-tauri/icons/`，不提交 Android/iOS 派生目录。将 `icon-preview/1024x1024.png` 复制到 `assets/branding/app-icon.png`。检查深浅主题的标题栏和小尺寸图标，确认预览后更新 `scripts/app-icon.test.mjs` 中的摘要并运行 `node --test scripts/app-icon.test.mjs`。
