# 映框模板创作与翻译规范

官方模板统一维护在 [templates/official.json](../templates/official.json)。目录结构、修改方法、签名发布和安装包同步见[官方模板维护指南](template-management.md)。

这份指南定义创作原创模板，以及将市面优秀摄影水印/相框版式翻译为映框模板时的统一标准、坐标约定、字体/视觉基元与自动化质检流程。

## 1. 坐标系与响应式画布

- **短边基准 1000 单位**：无论原图是 1200 万像素还是 9600 万像素，映框始终将照片短边归一化为 `1000` 单位（例如 3:2 横图为 `1500 × 1000`，2:3 竖图为 `1000 × 1500`）。
- **留白与参数区**：
  - `frame.paddingX` / `frame.paddingY`：基础四边留白，以短边百分比计（`1 = 10` 世界单位）。
  - `regions.{top,bottom,left,right}`：启用后的额外参数区，同样以短边百分比计（`extra: 13` 表示增加 `130` 单位高度/宽度）。
  - 图层坐标 `x`、`y` 为所属区域（`canvas | top | bottom | left | right`）的归一化比例 `0..1`，图层以其**视觉中心**锚定在 `(bounds.x + bounds.width * x, bounds.y + bounds.height * y)`。
- **双方向布局规范**：
  - 面向发布的模板应同时提供 `layouts.landscape` 与 `layouts.portrait`，确保横图与竖图都获得最佳呼吸感与字号比例。
  - 竖图版式的水平留白与字号通常比横图收敛 `10%–18%`，避免长机身型号（如 `HASSELBLAD X2D 100C`）与镜头名挤压或溢出。

## 2. 内置开源商用字体（SIL OFL 1.1）

内置字体随应用离线分发。编辑器和 Rust 原生导出使用相同的字体文件，发布前需核对实际字形、间距和分组。

| 字体家族 | 风格定位 | 支持字重 | 典型场景 |
| --- | --- | --- | --- |
| `Outfit` | 现代几何无衬线（可变字体） | `400–700` | 徕卡/哈苏/苹果风格极简白框、现代展卡 |
| `Antonio` | 窄体高耸无衬线（可变字体） | `400–700` | 胶片边框、电影宽银幕、街头海报大标题 |
| `Instrument Serif` | 高对比度杂志衬线 | `400–700` | 时尚杂志封面、画册主标题 |
| `Cormorant Garamond` | 典雅古典衬线（可变字体） | `400–700` | 美术馆展签、人像署名 |
| `Cinzel` | 古典铭文全大写衬线（可变字体） | `400–700` | 复古电影片尾、纪念铭文 |
| `Space Mono` | 技术等宽参数字体 | `400 / 700` | 胶片齿孔编号、快门/光圈/ISO 参数列 |
| `Caveat` | 自然英文手写体（可变字体） | `400–700` | 拍立得、旅行随笔和暗调短句 |
| `Allura` | 流畅英文手写体 | `400` | 摄影师手写签名 |
| `Sacramento` | 纤细英文连笔手写 | `400` | 极简角落署名 |
| `Inter` | 中性无衬线，光学字号固定为 14 | `400–700` | 机型、曝光数据、日期与英文题签 |
| `JetBrains Mono` | 等宽无衬线 | `400–700` | 需要等宽数字的参数与坐标 |
| `Roboto Condensed` | 窄体无衬线 | `400–700` | 长机身与镜头名称、器材题签 |
| `Noto Serif SC` | 中文宋体（精简） | `400–700` | 画册标题、展签、英文衬线字体的中文回退 |
| `Noto Sans SC` | 中文黑体（精简） | `400–700` | 中文署名、曝光补偿和现代无衬线字体的中文回退 |
| `Long Cang` | 中文行草署名与手写类中文回退 | `400` | 中文印章/题字、中文 EXIF 回退 |

两款中文精简版各含 7,061 个汉字。官方模板仅使用上述 15 款内置字体，新增题签和地名时请核对字形覆盖。完整个人字体可在本机导入。字符范围、来源摘要和重建方法见[字体说明](../public/fonts/README.md)。

## 3. 排版与视觉基元

### 3.1 照片内细边（`frame.photoBorderWidth` / `photoBorderColor`）
- 取值 `0..=20`（推荐 `1.5–4`），绘制在照片圆角裁切边缘内侧，不干扰阴影与外留白。
- 适合暗调画廊（深灰背景 + `#FFFFFF` / `#D8D3C8` 极细内描边）或拍立得相纸内折痕效果。

### 3.2 进阶排版（`letterSpacing` / `lineHeight` / `textAlign`）
- 手写题字用 `textOptions.maxWidth` 和 `textOptions.maxHeight` 给整段文字留出空间。两者均按照片短边百分比设置，0 表示不限。多行高度包含行高。达到 `minFontSize` 后超限会阻止导出。核对英文长句、中英文混排和多行题字与日期的实际笔画边界。
- 对设置了限高的横排题字，检查「仅套用水印」到窄底栏时的间距。分别试用默认题字、紧邻的中英文（如 `Beautiful深圳`）、多行文字和无日期照片。命令行质检与编辑器共用换行和缩字规则，命令行按字宽估算，仍需用 WebKit 和原生导出核对实际字形。
- `letterSpacing`：em 倍率（`-0.1..=1.5`），例如 `0.15`–`0.28` 适合宽字距全大写品牌/展签标题（如 `GALLERY EDITION`）。
- `lineHeight`：行高倍率（`0.8..=3.0`，默认 `1.0`），多行参数推荐 `1.35`–`1.6`。
- `textAlign`：`"left" | "center" | "right"`，多行自由文本或模板变量换行时按需指定对齐轴。

- 核对零字距时的不同字重和带 Tab 的粘贴文字。单选组内成员向右再向左微调，检查两个轴和未选元素。在不同组各删除一个元素，用另一张照片只补回一组，核对缺少的另一项仍未添加。测试解除跨组对齐、单独移动和更改占用范围时，检查锁定伙伴的屏幕位置。

### 3.3 几何装饰元素（`source: "shape"`）
- `shapeOptions.kind`：`"line"`（横/竖分割线）、`"rect"`（实心色块或圆角胶囊）、`"frame"`（精细线框）、`"dot"`（实心分隔点）。
- 典型用法：
  - 独立参数分隔点使用 `kind: "dot", width: 3.2, height: 3.2, separator: true`，宽高相等且不可通栏。直径按排版单位设置。成品排版先按直径下限预留空间，通常为 2 像素，JPEG 最低允许质量低于 10 时为 4.5 像素。普通文字内的间隔号仍按字体绘制。拼图需按格内图片的成品尺寸复核圆点与文字间隙，覆盖保留模板、格内缩放和文件名占位。
  - 经典双栏分隔竖线：`kind: "line", width: 2, height: 48`
  - 杂志页眉/页脚通栏细线：`kind: "line", width: 920, height: 1.5`
  - 参数胶囊底衬或边框：`kind: "frame", width: 220, height: 44, strokeWidth: 1.8, cornerRadius: 22`

### 3.4 电影色卡条（`source: "paletteStrip"`）
- 自动在预览与 Rust 导出中从当前照片（裁切后）提取 `3–8` 个去重主色，无需人工填色。
- 推荐参数：`count: 5, swatchWidth: 44, swatchHeight: 16, gap: 8, cornerRadius: 2`；暗底或白底高光照片可增加 `borderWidth: 1` 提升浅色色块边界清晰度。

### 3.5 可插拔矢量徽标位（`source: "vectorMark"`）
- **版权与商标边界**：公开发布与内置模板不得嵌入第三方受保护的相机品牌商标图形（如 Leica 红标、Hasselblad 图形标等）。请使用内置原创通用摄影符号（`aperture`、`viewfinder`、`film`、`rangefinder`、`sunburst`、`prism`、`seal`、`frame-badge`）或声明式几何图元 `primitives`（在 `0..100` 坐标系内最多 24 条 `rect / circle / line / polygon`）。
- `signatureImage` 引用本机 PNG 或静态 SVG 签名。相机、镜头和工作室图形使用独立的 `brandMark` 图层。

## 4. EXIF 健壮性与对比度标准

1. **长参数防溢出**：对可能很长的 `camera`、`lens` 或拼接变量层设置 `textOptions.maxWidth`（按短边百分比）与 `minFontSize`，避免极端器材名称撞边。
2. **无 EXIF 容错**：动态变量应使用条件片段 `[[ · {lens}]]`，并合理配置 `missing: "hide"` 或优雅的 `fallback`（例如画廊年份/标题），确保微信传图或截图去除了 EXIF 后画面依然完整平衡。
3. **对比度**：纯色相框背景上的文字须保持可读对比度（常规正文与背景对比度建议 `≥ 3.5:1`，装饰性弱信息 `≥ 2.2:1`）。
4. **隐私清理**：分享、提交或发布到 CDN 的模板必须将 `cover` 重置为 `/demo.jpg`，且不得包含本机 `profileName` / `profileCopyright` / `signatureImage` 个人内容。

## 5. 批量质检与发布工作流

直接执行 `npm run templates:audit -- --strict` 检查官方创作源。下方示例用于检查其他模板文件并建立外部模板源。官方发布使用[签名更新流程](release.md#发布内置模板)。

```bash
# 1. 对指定模板文件或目录运行自动化质检（Schema、字体、对比度、长 EXIF / 无 EXIF 压力测试）
npm run templates:audit -- --source ./my-templates.json

# 2. 严格模式（警告也视为失败）并生成可视化 HTML 审片联系表
npm run templates:audit -- --source ./my-templates.json --strict --proof ./tmp-audit-proof

# 3. 打包发布到自定义 CDN / Cloudflare R2 / 阿里云 OSS / GitHub Pages（支持按风格分包与可选 Ed25519 签名）
node scripts/template-feed.mjs publish-custom \
  --source ./my-templates.json \
  --output ./dist-feed \
  --version 2026.12.1 \
  --min-app-version 0.6.0-beta.3 \
  --split-by-category \
  --key ./my-keys/private.pem
```

## 6. 本机参考图库与摄影水印模板

在仓库根目录运行 `node scripts/watermark-references.mjs scan` 会创建本机目录并核对 Git 忽略规则，列出 JPG、PNG 和按 SHA-256 识别的重复项。以后把新图放进 `assets/origin/水印复刻/待复刻/`。图库不参与构建，也不应出现在测试夹具、应用封面、模板备份或在线包中。请另行备份私人原件。

将新版式写入 [官方模板目录](../templates/official.json)，添加「摄影水印」标签。按照片短边 1000 单位测量参考画面。焦距、光圈、快门和 ISO 分别使用独立图层，设置相同的 `groupId` 便于整组操作。日期与时间、器材与镜头、头像与署名按排版分别成组。为每款保留稳定 ID、横竖两套布局和独立的可编辑图层。相同版式的不同参考照片共用 ID。缺少参数时检查分隔线和留白，测试长机身名、长镜头名、方图和无 EXIF 照片。

- `brandMark` 通过本机资料解析标识。模板只记录 `brandOptions` 和替代字体，不写入文件名、路径、图像数据或本机 ID。可用 `field` 指定相机、镜头、工作室或头像。宽度和最大高度使用照片短边百分比。品牌文字继续使用 `make` 和 `model` 等文字来源。
- `shapeOptions.fullWidth` 令色块宽度跟随画布，通栏居中放置。`frame.mountWidth` 给留白增加装裱黑框，需为画框预留足够宽度。数值单位同短边 1000 的坐标系。
- `alignments[].inset` 是从指定边缘向内的距离。`distributions[].range.gap` 为相邻元素间的固定间距，存在时优先于范围比例。缺少一侧内容时，分布组中间标记了 `shapeOptions.separator` 的竖线或文字分隔符会隐藏。
- 机身、镜头和曝光参数在同一行时，分别为各组预留宽度，用 `range.gap` 保留分隔点两侧的距离。用近方形横图、竖图和方图检查各组是否相交。逐一隐藏参数、微调组内成员、补齐参数，再核对分隔点和分隔线。将 `maxWidthRatio` 用在单个横向图形或色卡上，可以在画幅较窄时同时缩短装饰线与色卡，保留色块数和间距。
- 画布比例与照片比例不一致时，照片边缘和画布边缘会分开。为同一栏的文字和装饰选择一致的参照，测试方图导出 2400 × 1000、1080 × 1920 及只剩 ISO 或焦距的情况。未声明 `shapeOptions.fullWidth` 的横线也要满足画布边界。
- 如果一行只有一个可见参数，固定范围将它放在分布中心。组合的固定间距与标识宽度会先从总宽度扣除，已到最小字号的字段也会保留所需空间。所有字段缩到最小后仍超出该行预算时，编辑器和模板质检会报告具体图层。
- 需要统一缩放时，为横向对齐规则设置 `maxWidthRatio`，按参照宽度扣除两侧边距后的一定比例限制整行。固定大小的标识与间距优先保留，文字等比缩小。不要同时给曝光行的各个参数单独限宽。下方时间行使用 `alignStartTo` 指向上方参数行的第一项，在字段缺失时按实际内容的较宽行排版。
- `{exposureBias|ev}` 保留一份 EV 单位，`{model|short}` 去掉与厂商字段重复的机型前缀。用 `{capturedAt|MMM Do, YYYY}` 显示带序数词的英文日期。
- 模板和样张采用不同的素材策略。模板封面只用 `/demo.jpg`。本机对比样张可以使用参考照片区域与演示参数，注明与原作的差异。图内原水印不可被当作模板元素重复叠加。

先对创作源运行严格质检。按[官方模板维护指南](template-management.md#从创作源生成发布文件)生成签名目录并同步离线快照后，再运行界面回归。审片时核对真实导出的字体、颜色、投影和照片比例。

```sh
npm run templates:audit -- --strict --proof test-output/watermark-proof
bash scripts/ci/webkit.sh caveat-regression.js watermark-ink-regression.js brand-marks-regression.js layer-groups-regression.js template-import-regression.js
bash scripts/ci/webkit.sh parity
```

需要一批真实导出对比图时，将编辑器完成排版和文字求值后的导出项数组写入本机 `效果对比/requests.json`。按数组顺序生成 `proof-001.png` 等样张。对旧批次应先备份或换一个输出目录，避免覆盖。

```sh
YINGKUANG_PROOF_DIR="$PWD/assets/origin/水印复刻/效果对比" cargo test --manifest-path src-tauri/Cargo.toml --lib --locked local_watermark_proof -- --ignored
```

验收完成后，在「效果对比」下保留对应的 PNG 或 JPEG。将以下示例的文件名、模板 ID 和说明替换成实际值。归档工具只接受待复刻中的文件名，拒绝同一文件重复归档和覆盖已有文件。

```sh
node scripts/watermark-references.mjs archive 示例.jpg wm-001 proof-001.png '默认使用品牌文字'
```

归档名包含编号、模板名和参考图序号。记录保存在本机 `复刻记录.json`。如果本机目录中有 `刷新对比页.mjs`，归档后运行它更新对比页。
