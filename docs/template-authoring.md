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

所有内置字体随应用离线分发且在浏览器预览与 Rust 原生导出中严格逐像素对齐：

| 字体家族 | 风格定位 | 支持字重 | 典型场景 |
| --- | --- | --- | --- |
| `Outfit` | 现代几何无衬线（可变字体） | `400–700` | 徕卡/哈苏/苹果风格极简白框、现代展卡 |
| `Antonio` | 窄体高耸无衬线（可变字体） | `400–700` | 胶片边框、电影宽银幕、街头海报大标题 |
| `Instrument Serif` | 高对比度杂志衬线 | `400–700` | 时尚杂志封面、画册主标题 |
| `Cormorant Garamond` | 典雅古典衬线（可变字体） | `400–700` | 美术馆展签、人像署名 |
| `Cinzel` | 古典铭文全大写衬线（可变字体） | `400–700` | 复古电影片尾、纪念铭文 |
| `Space Mono` | 技术等宽参数字体 | `400 / 700` | 胶片齿孔编号、快门/光圈/ISO 参数列 |
| `Allura` | 流畅英文手写体 | `400` | 摄影师手写签名 |
| `Sacramento` | 纤细英文连笔手写 | `400` | 极简角落署名 |
| `Long Cang` | 中文行草署名（兼中文回退） | `400` | 中文印章/题字、中文 EXIF 回退 |

> 如需思源黑体、思源宋体或霞鹜文楷等大型中文字体，用户可在水印面板点击「导入字体」导入本机 TTF/OTF；官方及公开发布的模板包应仅使用上述 9 款内置字体以保证零依赖开箱即用。

## 3. 排版与视觉基元

### 3.1 照片内细边（`frame.photoBorderWidth` / `photoBorderColor`）
- 取值 `0..=20`（推荐 `1.5–4`），绘制在照片圆角裁切边缘内侧，不干扰阴影与外留白。
- 适合暗调画廊（深灰背景 + `#FFFFFF` / `#D8D3C8` 极细内描边）或拍立得相纸内折痕效果。

### 3.2 进阶排版（`letterSpacing` / `lineHeight` / `textAlign`）
- `letterSpacing`：em 倍率（`-0.1..=1.5`），例如 `0.15`–`0.28` 适合宽字距全大写品牌/展签标题（如 `GALLERY EDITION`）。
- `lineHeight`：行高倍率（`0.8..=3.0`，默认 `1.0`），多行参数推荐 `1.35`–`1.6`。
- `textAlign`：`"left" | "center" | "right"`，多行自由文本或模板变量换行时按需指定对齐轴。

### 3.3 几何装饰元素（`source: "shape"`）
- `shapeOptions.kind`：`"line"`（横/竖分割线）、`"rect"`（实心色块或圆角胶囊）、`"frame"`（精细线框）。
- 典型用法：
  - 经典双栏分隔竖线：`kind: "line", width: 2, height: 48`
  - 杂志页眉/页脚通栏细线：`kind: "line", width: 920, height: 1.5`
  - 参数胶囊底衬或边框：`kind: "frame", width: 220, height: 44, strokeWidth: 1.8, cornerRadius: 22`

### 3.4 电影色卡条（`source: "paletteStrip"`）
- 自动在预览与 Rust 导出中从当前照片（裁切后）提取 `3–8` 个去重主色，无需人工填色。
- 推荐参数：`count: 5, swatchWidth: 44, swatchHeight: 16, gap: 8, cornerRadius: 2`；暗底或白底高光照片可增加 `borderWidth: 1` 提升浅色色块边界清晰度。

### 3.5 可插拔矢量徽标位（`source: "vectorMark"`）
- **版权与商标边界**：公开发布与内置模板不得嵌入第三方受保护的相机品牌商标图形（如 Leica 红标、Hasselblad 图形标等）。请使用内置原创通用摄影符号（`aperture`、`viewfinder`、`film`、`rangefinder`、`sunburst`、`prism`、`seal`、`frame-badge`）或声明式几何图元 `primitives`（在 `0..100` 坐标系内最多 24 条 `rect / circle / line / polygon`）。
- 用户个人使用场景下可通过 `signatureImage` 导入本机 PNG 签名或个人工作室徽标。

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
