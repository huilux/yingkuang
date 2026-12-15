# 第三方与素材许可

根目录 MIT 适用于项目原创代码和文档，不替换第三方许可证。

| 内容 | 来源与许可 |
| --- | --- |
| 内置字体 | [固定来源与摘要](public/fonts/sources.json)，各字体目录保留原始 `OFL.txt` |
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
