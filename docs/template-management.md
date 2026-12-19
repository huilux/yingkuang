# 官方模板维护指南

**修改官方版式只编辑 [`templates/official.json`](../templates/official.json)。** 应用读取随安装包提供的快照，在线更新读取签名发布目录。两者由同一份创作源生成，允许安装包比在线目录旧。

[创作规范](template-authoring.md) · [签名与部署](release.md#发布内置模板) · [用户操作](user-guide.md#模板与备份) · [校验与缓存](architecture.md#模板更新与安全边界)

摄影水印和无参数相框都属于官方模板，随应用启动加载。用「摄影水印」和「无参数」标签区分两组版式。新增水印时遵循[本机参考图流程](template-authoring.md#6-本机参考图库与摄影水印模板)，统一在官方目录中维护和验收。

## 文件分工

| 位置 | 用途 | 维护方式 |
| --- | --- | --- |
| [templates/official.json](../templates/official.json) | 官方全量目录、默认 ID、每款模板的横竖布局、名称和标签 | 手工编辑。根级 `version` 是结构版本，内容版本由发布脚本写入 |
| [src/data/vector-marks.json](../src/data/vector-marks.json) 和 [src/font-catalog.json](../src/font-catalog.json) | 应用内的矢量符号与字体资源定义 | 修改资源时需要同步检查预览与原生导出能力 |
| [template-feed/index.json](../template-feed/index.json) 和 [index.sig](../template-feed/index.sig) | 最新版本、修订号、最低软件版本、下载位置、哈希与签名 | `templates:prepare` 生成 |
| [template-feed/releases/](../template-feed/releases/) 下每个版本的 `templates.json` | 在线更新下载的完整模板目录 | `templates:prepare` 生成，历史目录只读 |
| 同目录的 `official-templates.json` | 包含索引、签名、目录的单文件，供「导入官方模板包」使用 | 与上一项一起生成 |
| [src/data/builtin-templates.json](../src/data/builtin-templates.json) | 前端启动时加载的离线目录 | `templates:sync` 从指定发布版本复制 |
| [src/data/bundled-template-package.json](../src/data/bundled-template-package.json) | 原生端验证和回退使用的完整离线包 | 与离线目录同步 |
| [src/data/template-update.json](../src/data/template-update.json) | 官方源地址、公钥和随包版本 | 同步脚本只更新 `bundledVersion` 和 `bundledRevision`，源地址与公钥属于应用配置 |

[发布脚本](../scripts/template-feed.mjs)负责生成和验证文件。[模板工作流](../.github/workflows/templates.yml)验证签名、历史版本、排版和源文件一致性。手改发布文件会破坏哈希或签名。

## 新增、修改与下架

1. 在创作源的 `templates` 数组里找一个相近的模板。新增时复制一条并分配唯一 ID，设置 `builtIn: true`、`cover: "/demo.jpg"` 和 `updatedAt: 0`，移除外部来源字段。名称用「主名 · 变体」，描述说明最明显的排版特征。
2. 修改现有模板时保留原 ID，包括历史上的 `curated-` 前缀。横竖布局分别写在 `layouts.landscape` 和 `layouts.portrait`。尽量保留同一元素的图层 ID，检查分组、对齐和分布规则引用。推荐款在 `tags` 中加「精选」。收藏由用户自己管理。
3. 下架时只从创作源移除该记录。如果它是默认模板，先把 `defaultTemplateId` 改为仍存在的 ID。旧用户更新时，已撤下的官方记录会转为本机模板。保留旧发布包，不将旧 ID 分配给无关设计。
4. 草稿可放在本机忽略的 `test-output/` 下，显式传 `--source` 质检。应用内导出的备份可用于提取已确认的版式，备份可能含个人模板、封面和署名。仅将确认公开的字段合入创作源，草稿不进入发布流程。

## 从创作源生成发布文件

先在仓库根目录运行质检。HTML 联系表是排版示意图，实际字体、背景和照片效果还需在应用内核对。

```sh
npm run templates:audit -- --strict --proof test-output/template-proof
```

检查 [最新索引](../template-feed/index.json)，选择尚未占用的内容版本和更大的整数 `revision`。应用根据修订号判断新旧。最低软件版本取决于版式所需的渲染功能，使用当前品牌格式的目录至少需要映框 `0.6.0-beta.3`。以下版本号仅为示例，签名密钥由维护者在仓库外保管。

```sh
npm run templates:prepare -- --version 2026.12.19 --revision 15 \
  --min-app-version 0.6.0-beta.3 --notes "更新相框与题签布局" \
  --key /secure/path/official-ed25519.pem
npm run templates:check
npm test
```

- **仅更新在线模板**　提交创作源、新版本目录、索引及签名。通过 [发布流程](release.md#发布内置模板)部署后，兼容的客户端可主动检查更新，也可手动导入签名包。
- **新安装包也要提供这批模板**　额外运行下列命令并提交三个离线文件。同步前确认目标应用支持该版本，实际分发还需构建并发布安装包。

```sh
npm run templates:sync
npm test
npm run build
```

`templates:sync` 默认同步最新版本。指定历史版本可用 `npm run templates:sync -- --version <版本>`。同步只改变工作区快照，不部署网站。常规开发服务读取这份快照，单改创作源不会改变已经打开的编辑器。

历史签名包保留原始字节。早于随包修订号的官方目录通过签名与摘要验证后，可以按其已签名的字体声明读取。打开时仅在本机副本中恢复可用字体。新目录的字体仍须全部列入内置字体清单。

## 验证与排错

- **源文件和线上目录不一致**　`npm test` 用创作源和最新索引的版本号重新生成目录并比对哈希。若本次确实要更新内容，按新修订号生成发布目录。只想试排时，先用草稿和质检命令。
- **界面仍显示旧样式**　先检查安装包版本和模板库里的官方版本，再查看模板是否有本机修改。已有照片保留自己的排版。可在新照片上试用，或用模板详情对比原版。重置会清除本机修改，先复制需要保留的版本。
- **签名或版本校验失败**　检查公钥、最低软件版本、发布目录和原始字节。不要手动修改哈希或覆盖历史目录。已发布版本需要修正时，提交新版本。
- **个人数据在哪里**　官方基准、修改和个人模板在应用的 `localStorage` 键 `yingkuang-templates-v3` 中。默认选择另存于 `yingkuang-default-template-v1`，收藏和最近使用在 `yingkuang-template-prefs-v2`。应用数据目录的 `templates/` 存放已下载的 `current.json`、`previous.json`、`sources.json` 及外部源缓存。个人模板通过模板备份迁移，外部源需要单独配置。

## 代码入口

| 工作 | 文件 |
| --- | --- |
| 校验、生成、签名 | [目录结构校验](../src/builtin-template-catalog.ts)、[公开字段与索引](../src/official-templates.ts)、[质检](../scripts/template-audit.mjs)、[签名与同步](../scripts/template-feed.mjs) |
| 合并与迁移 | [模板库](../src/template-library.ts)、[差异](../src/template-diff.ts)、[引用](../src/template-references.ts)、[筛选和收藏](../src/template-organization.ts) |
| 编辑与展示 | [模板管理](../src/TemplateManager.tsx)、[侧栏](../src/workspace/TemplateBrowser.tsx)、[预览](../src/TemplatePreview.tsx)、[方向切换](../src/template-layout.ts) |
| 下载和缓存 | [官方更新](../src/use-template-updates.ts)、[原生签名校验](../src-tauri/src/templates.rs)、[外部源](../src/template-sources.ts)、[外部源缓存](../src-tauri/src/template_sources.rs) |
