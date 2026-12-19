# <img src="src-tauri/icons/64x64.png" width="36" alt=""> 映框

映框是一款本地相框与水印编辑器。给一张照片加上留白、拍摄参数和署名，再把排版用到整组照片。支持多图拼接和批量导出，原片保持不变。

**[下载](https://github.com/huilux/yingkuang/releases)** · [第一张作品](docs/user-guide.md#第一张作品) · [使用指南](docs/user-guide.md) · [项目文档](docs/README.md)

[![映框深色工作区。海岸照片居中，白色相框下沿显示焦距、光圈、快门、ISO 和日期，右侧可调整留白。](docs/images/editor.webp)](docs/images/editor.webp)

## 从一张照片开始

1. 拖入 JPEG、PNG 或整个文件夹。打开「模板」，悬停试看或点「对比」比较两款样式。退出对比后双击喜欢的样式，直接进入「相框」调整留白。
2. 打开「水印」，选择焦距、光圈、快门、ISO 等 EXIF 字段，或添加文字和 PNG / SVG 签名。
3. 按 `P` 查看成品，按 `Y` 与完整原片并排对比。确认后点「导出」，核对照片范围、成品尺寸和元数据选项。

| [并排审片](docs/user-guide.md#成品预览与快捷键) | [拼图草稿](docs/user-guide.md#拼图与整图水印) |
| --- | --- |
| [![浅色主题下并排显示原片和模糊相框成品](docs/images/compare.webp)](docs/images/compare.webp) | [![三份拼图草稿与按照片比例自动分行的八张照片](docs/images/collage.webp)](docs/images/collage.webp) |
| 左侧保留完整原片，右侧放大成品。逐张翻看，检查构图、水印和边缘。 | 自动分行、横拼或竖拼，拖动照片预演换位。可暂存多份排版，一起导出。 |

## 处理一组照片

- **选片**　按 `G` 进入总览。按文件名、画幅、相机、镜头、ISO 或拍摄日期筛选。切换当前照片与批量勾选互相独立。
- **复用排版**　给一张照片调好相框和水印，再点「同步到 N 张」选择要复制的设置。确认前预览横竖样片、实际改动张数和跳过的图层。可在[编辑历史](docs/user-guide.md#编辑历史)中回到批量操作之前。
- **检查与交付**　先检查缺失参数、字体和文字溢出，再用多个导出预设同时生成分享版和留存版。JPEG 支持文件大小上限和压缩前后联动对比。
- **接着上次编辑**　工作区会自动恢复。用 [项目文件](docs/user-guide.md#项目保存与打开)保存不同拍摄任务，换设备时还可以创建便携项目。

可在标准快捷键和 [Vim 键位](docs/user-guide.md#vim-快捷键)之间切换。按 `?` [搜索操作或按键](docs/user-guide.md#查找操作)，按 `Ctrl/⌘ + K` 查找并执行命令。

## 下载与安装

在 [GitHub Releases](https://github.com/huilux/yingkuang/releases) 选择目标版本，按系统和处理器下载安装包。上面的截图展示当前源码，已发布版本的功能以对应的[变更记录](CHANGELOG.md)为准。

| 平台 | 文件 |
| --- | --- |
| Windows x64 | `*_windows-x64.exe` |
| Debian / Ubuntu x64 | `*_linux-x64.deb` |
| 其他 Linux x64 环境 | `*_linux-x64.AppImage` |
| macOS · Apple 芯片 | `*_macos-arm64.dmg` |
| macOS · Intel | `*_macos-x64.dmg` |

只需下载对应的安装包。可用 `SHA256SUMS.txt` 核对文件。`*_release-materials.zip` 包含许可、检查记录和依赖源码。

Windows 测试包尚未使用可信证书签名，缺少 WebView2 时需联网获取运行时。macOS 实验版仅有 ad-hoc 签名，未经 Apple 公证。详见[安装说明与平台限制](docs/user-guide.md#安装)。

## 隐私与模板

照片无需上传。当前源码随应用提供 [48 款官方模板](templates/official.json) 和 [15 款离线字体](public/fonts/README.md)，也能导入本地 TTF / OTF 字体。在「官方模板」中搜索「摄影水印」可找到 10 款器材与署名版式，搜索「无参数」可找到 3 款适合截图或修图成片的相框。在「署名 → 自定义标识」中可设置本机 PNG / SVG 标识。点「推荐」可按当前照片筛选。官方模板可在应用内独立更新，也可[下载离线模板包](https://huilux.github.io/yingkuang/)。详见[模板与备份](docs/user-guide.md#模板与备份)。

分享成品前，请分别检查 EXIF、GPS 选项和画面上可见的文字。普通项目引用本机原片路径。便携项目包含原片副本，完整模板备份可能带有私人照片封面。

## 从源码运行

按[贡献指南](CONTRIBUTING.md)准备 Node.js、Rust 和系统依赖，在仓库根目录运行以下命令。

```sh
npm ci
npm run tauri dev
```

应用使用 React、TypeScript、Konva 和 Tauri 2 / Rust。`npm run dev` 只启动浏览器工作区，原生文件操作和正式导出需要桌面版。

[架构说明](docs/architecture.md) · [界面规范](docs/design-system.md) · [模板维护](docs/template-management.md) · [模板创作](docs/template-authoring.md) · [构建与发布](docs/release.md) · [安全反馈](SECURITY.md)

## 许可与样片

原创代码与文档采用 [MIT](LICENSE)，Copyright © 2026 Ming。截图使用项目演示照片和公开样片，拍摄参数仅作演示。照片、图标、字体与依赖的来源及许可见[素材与第三方许可](THIRD_PARTY_NOTICES.md)。
