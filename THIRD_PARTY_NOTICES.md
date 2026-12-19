# 第三方与素材许可

根目录 MIT 适用于项目原创代码和文档，不替换第三方许可证。

| 内容 | 来源与许可 |
| --- | --- |
| 内置字体 | [固定来源与摘要](public/fonts/sources.json)，各字体目录保留原始 `OFL.txt` |
| 桌面文字排版 | Rustybuzz 与 ab_glyph 的版权声明和许可正文随安装包保存在 `licenses/dependencies/<目标平台>/LICENSE-TEXTS.txt` |
| npm / Rust 依赖 | `package-lock.json` 与 `src-tauri/Cargo.lock` 固定版本，许可材料随安装包提供 |
| AppImage 系统库与打包组件 | [来源记录](licenses/README.md)，按实际交付提供原始声明和所需对应源码 |
| 用户导入的照片与字体 | 用户本机素材，不属于本仓库的再分发授权 |

`public/demo.jpg` 为 Ming 原创摄影，按项目 MIT 提供。已移除 EXIF/GPS、XMP、IPTC 等附加元数据。更换演示图时需重新核对来源与元数据。

[映框应用图标](assets/branding/app-icon.svg) 于 2026-12-14 在 OpenAI Codex 辅助下用 SVG 绘制。山峰、笔尖与 YK 署名均为矢量形状，不依赖外部字体。PNG 预览与桌面 PNG、ICO、ICNS 由同一源文件生成，见[贡献指南](CONTRIBUTING.md#图片与图标)。

运行 `npm run licenses:collect` 收集锁定依赖的许可声明与正文。此文件是来源索引，实际分发核对见 [发布指南](docs/release.md#许可证与源码)。第三方许可原文不得因文档精简而删除。

## 文档中的应用截图

[编辑器](docs/images/editor.webp)、[并排对比](docs/images/compare.webp)与[拼图](docs/images/collage.webp)均为映框桌面版实录截图。截图中的海岸、棕榈、方形和宽幅照片来自 Ming 的 `public/demo.jpg` 及其裁切或色彩变体。相机型号和曝光参数用于演示，不代表原片的拍摄记录。

胶片栏与拼图还使用以下公开样片。来源页将这些作品标注为在美国属于公有领域。截图不改变原作的权利状态，项目不附带这些样片的独立原文件。

| 作品 | 署名与来源 |
| --- | --- |
| The Tetons and the Snake River | Ansel Adams，美国国家档案馆馆藏。[作品与许可说明](https://commons.wikimedia.org/wiki/File:Adams_The_Tetons_and_the_Snake_River.jpg) |
| In Glacier National Park | Ansel Adams，美国国家公园管理局。[作品与许可说明](https://commons.wikimedia.org/wiki/File:Glacier_National_Park_valley,_snow_covered_mountains.jpg) |
| Earthrise | William Anders，NASA / Apollo 8。[作品与许可说明](https://commons.wikimedia.org/wiki/File:Earth-moon.jpg) |
| The Blue Marble | NASA / Apollo 17 乘组。[所用重制版本与许可说明](https://commons.wikimedia.org/wiki/File:The_Blue_Marble_%28remastered%29.jpg) |

## 摄影水印字体与矢量渲染

下列字体均按 SIL Open Font License 1.1 分发。每款字体的许可正文和原始版权声明随安装包提供。[来源清单](public/fonts/sources.json)记录上游版本、下载地址及 SHA-256。字体内部声明与随附许可证头部的署名不同处均予保留。

| 字体 | 来源、版权与许可 |
|---|---|
| Caveat | Copyright 2014 The Caveat Project Authors · [OFL](public/fonts/caveat/OFL.txt) |
| Inter（固定光学字号） | Copyright 2020 The Inter Project Authors · [OFL](public/fonts/inter/OFL.txt) |
| JetBrains Mono | Copyright 2020 The JetBrains Mono Project Authors · [OFL](public/fonts/jetbrainsmono/OFL.txt) |
| Roboto Condensed | Copyright 2011 The Roboto Project Authors，字体内另署 Google Inc. · [OFL](public/fonts/robotocondensed/OFL.txt) |
| Noto Sans SC 精简版 | Copyright 2014–2021 Adobe，保留字体名称 Source · [OFL](public/fonts/notosanssc/OFL.txt) |
| Noto Serif SC 精简版 | Copyright 2012 Google Inc.，字体内另署 2017–2024 Adobe · [OFL](public/fonts/notoserifsc/OFL.txt) |

映框使用 Inter 的默认光学字号 14 生成 Yingkuang Inter Text，保留字重轴、原作者署名和 SIL OFL 1.1 许可。界面和旧模板继续使用 Inter 作为选择名称。[生成脚本](scripts/prepare-inter.py)及[字体来源与摘要](public/fonts/sources.json)可用于复核。

映框将两款 Noto 中文字体分别精简为 Yingkuang Sans SC 和 Yingkuang Serif SC，限制字重轴、裁减字符和排版表，保留上游版权及许可信息。精简版继续使用 SIL OFL 1.1。界面以来源字体名和「精简」标注，详见[生成脚本](scripts/subset-chinese-fonts.py)和[重建说明](public/fonts/README.md#rebuilding-the-subsets)。

本机 SVG 图像由 resvg 及其依赖渲染，对应版本见 Rust 锁文件，许可证纳入现有依赖收集流程。用户导入的标识和签名由用户自行管理，仓库不提供品牌图形包。
