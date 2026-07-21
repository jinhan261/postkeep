<a id="top"></a>

<p align="center">
  <img src="public/icon/128.png" width="96" height="96" alt="XStash logo">
</p>

<h1 align="center">XStash</h1>

<p align="center">
  将 X 帖子与长文保存为 Markdown、PDF 或 Notion。<br>
  Save X posts and Articles as Markdown, PDF, or Notion pages.
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/bghahimlhbdhpbeajchoepiombgibapj"><img alt="Install from Chrome Web Store" src="https://img.shields.io/badge/Chrome_Web_Store-Install-4285F4?logo=googlechrome&logoColor=white"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-16845b.svg"></a>
  <img alt="Chrome MV3" src="https://img.shields.io/badge/Chrome-MV3-1769e0.svg">
  <img alt="No backend" src="https://img.shields.io/badge/backend-none-17191c.svg">
</p>

<p align="center">
  <a href="#zh-cn">中文</a> · <a href="#english">English</a>
</p>

---

<a id="zh-cn"></a>

# 中文

XStash 是一款免费、开源的 Chrome MV3 扩展。打开单条 X 帖子或长文详情页，点击分享按钮旁的 XStash 标记，即可导出为 Markdown、包含完整图片的 PDF，或保存到您自己的 Notion 工作区。

## 核心特点

- **Markdown / ZIP**：保留正文、富文本格式、作者信息、数据统计、链接和代码块；有图片时会将原图与 Markdown 一起打包。
- **图片完整的 PDF**：生成适合阅读和打印的 A4 文档；如果图片加载不完整，会明确报错而不是静默生成残缺文件。
- **Notion**：在您指定的父页面下创建并复用 `XStash Archive` 数据库。
- **帖子与长文**：支持普通帖子、长帖和 X Articles，包括标题、列表、引用、链接、封面图、正文图片和代码块。
- **本地优先**：Markdown 与 PDF 在浏览器本地生成，XStash 没有开发者运营的数据服务器。
- **中英双语与深色模式**：界面支持简体中文、英文，并自动适配浅色或深色主题。

XStash 只处理您当前打开的单条帖子或长文详情页，例如 `x.com/<user>/status/<id>`。它不会抓取首页时间线，也不执行批量采集。

## 安装

### 方法一：Chrome 应用商店（推荐）

1. 在 Chrome 应用商店搜索 **XStash**。
2. 或直接打开 [XStash 的 Chrome 应用商店页面](https://chromewebstore.google.com/detail/bghahimlhbdhpbeajchoepiombgibapj)。
3. 点击 **添加至 Chrome**，然后确认 **添加扩展程序**。
4. 点击浏览器右上角的拼图按钮，将 **XStash** 固定到工具栏，方便以后使用。

> 如果安装前已经打开了 X 页面，请在安装后刷新一次页面。

### 方法二：从源码安装

环境要求：

- Node.js 20.12 或更高版本（推荐 Node.js 20/22 LTS）
- Google Chrome 102 或更高版本

```bash
git clone https://github.com/jinhan261/xstash.git
cd xstash
npm install
npm run build
```

然后：

1. 打开 `chrome://extensions`。
2. 开启右上角的 **开发者模式**。
3. 点击 **加载已解压的扩展程序**。
4. 选择项目中的 `.output/chrome-mv3` 文件夹。

修改源码后，重新运行 `npm run build`，并在扩展管理页面重新加载 XStash。也可以使用 `npm run dev` 启动 WXT 开发流程。

默认情况下，Chrome 会为未打包扩展分配 ID。需要稳定本地 ID 的贡献者可以通过 `XSTASH_EXTENSION_KEY` 提供自己的公开 Manifest Key；商店构建始终会移除该值。

## 首次设置与使用

1. 点击工具栏中的 XStash 图标。
2. 选择一种或多种保存方式：Markdown、PDF 或 Notion。
3. 阅读隐私说明并点击 **保存并启用**。
4. 如果选择了 Notion，请填写 Integration Token 和父页面 URL 或 ID。
5. 打开或刷新一篇 X 帖子或长文详情页。
6. 点击 X 分享按钮旁的 XStash 标记，然后选择导出格式。

Markdown 会下载 `.md` 文件；包含图片时会下载带图片的 `.zip`。PDF 会打开 A4 预览和 Chrome 打印对话框。Notion 会将内容保存到您配置的工作区。

### 配置 Notion

1. 前往 [Notion Integrations](https://www.notion.so/my-integrations) 创建 Internal Integration。
2. 打开目标父页面，在 **Connections / 连接** 中添加该 Integration。
3. 将 Token 和父页面 URL 粘贴到 XStash 设置中。
4. 保存设置。XStash 会先验证访问权限，再显示 Notion 已连接。

第一次导出时，XStash 会创建 `XStash Archive` 数据库；之后的内容会继续保存到同一个数据库。

## 隐私模型

XStash 没有后端服务器，也不包含遥测、分析、广告或跟踪代码。

| 数据或操作 | 去向 |
| --- | --- |
| Markdown 与 PDF 生成 | 您的浏览器本地 |
| X 内容图片 | 仅在您发起导出时直接从 X 获取 |
| 下载文件 | 您的本地下载目录 |
| Notion 导出 | 仅在您主动操作后，由扩展直接发送到 Notion |
| Notion Token | 当前 Chrome 配置文件的扩展本地存储 |

Notion Token 不会写入 Chrome Sync，也不会发送给 XStash 开发者。只有在您主动验证或导出时，它才会被发送到 Notion API。完整说明请参阅[隐私政策](docs/privacy.html)。

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `downloads` | 稳定保存用户主动导出的 Markdown 和 ZIP 文件 |
| `storage` | 保存导出格式、语言、隐私同意状态和可选的 Notion 设置 |
| `x.com`、`twitter.com` | 读取您当前要导出的帖子或长文详情页 |
| `pbs.twimg.com` | 获取 Markdown 和 PDF 所需的原始分辨率图片 |
| `api.notion.com` | 在您主动操作后验证并导出到您的 Notion 工作区 |

## 开发

```bash
npm run dev          # WXT 开发构建
npm test             # Vitest 单元测试
npm run typecheck    # TypeScript 类型检查
npm run build        # 生产环境未打包构建
npm run check        # 测试 + 类型检查 + 构建
npm run build:store  # 在 release/ 生成 Chrome 商店 ZIP
npm run check:store  # 完整检查 + 商店包验证
```

核心数据流：

```text
X GraphQL 响应 / 当前详情页 DOM
                 ↓
             语义 Document
          ↙          ↓          ↘
     Markdown        PDF        Notion
```

有关信任边界和模块说明，请参阅[架构文档](docs/ARCHITECTURE.md)。

## 参与贡献

欢迎提交 Issue 和 Pull Request。请先阅读[贡献指南](CONTRIBUTING.md)，并在提交前运行 `npm run check`。由于 X 的页面结构并不是稳定 API，涉及浏览器页面的修改还应在帖子和长文详情页上分别进行手动测试。

安全问题请按照[安全政策](SECURITY.md)中的方式私下报告。

## 开源协议

XStash 使用 [MIT License](LICENSE)。

XStash 是独立项目，与 X Corp. 或 Notion 没有隶属、授权或赞助关系。

<p align="right"><a href="#top">返回顶部</a></p>

---

<a id="english"></a>

# English

XStash is a free, open-source Chrome MV3 extension. Open an individual X post or Article detail page and use the XStash mark beside the Share button to export it as Markdown, an image-complete PDF, or a page in your own Notion workspace.

## Highlights

- **Markdown / ZIP** — preserves text, rich formatting, author details, statistics, links, and code blocks. Original-resolution images are bundled with the Markdown file when present.
- **Image-complete PDF** — creates a polished A4 document and reports an error instead of silently exporting a PDF with missing images.
- **Notion** — creates and reuses an `XStash Archive` database under the parent page you select.
- **Posts and Articles** — handles standard posts, long posts, and X Articles with headings, lists, quotes, links, covers, body images, and code blocks.
- **Local-first** — Markdown and PDF are generated in your browser. XStash operates no developer-controlled data server.
- **Bilingual and theme-aware UI** — includes English and Simplified Chinese, with automatic light and dark styling.

XStash intentionally supports the individual post and Article detail pages you open, such as `x.com/<user>/status/<id>`. It does not scrape the home timeline or perform bulk capture.

## Installation

### Option 1: Chrome Web Store (recommended)

1. Search for **XStash** in the Chrome Web Store.
2. Or open the [XStash Chrome Web Store listing](https://chromewebstore.google.com/detail/bghahimlhbdhpbeajchoepiombgibapj) directly.
3. Select **Add to Chrome**, then confirm **Add extension**.
4. Open Chrome's Extensions menu and pin **XStash** to the toolbar for easy access.

> If an X page was already open before installation, refresh it once after installing XStash.

### Option 2: Install from source

Requirements:

- Node.js 20.12 or newer (Node.js 20/22 LTS recommended)
- Google Chrome 102 or newer

```bash
git clone https://github.com/jinhan261/xstash.git
cd xstash
npm install
npm run build
```

Then:

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked**.
4. Choose `.output/chrome-mv3` from the project directory.

After changing the source, run `npm run build` again and reload XStash from the Extensions page. You can also use `npm run dev` for WXT's development workflow.

Chrome assigns an ID to unpacked extensions by default. Contributors who need a stable local ID may provide their own public Manifest Key through `XSTASH_EXTENSION_KEY`; store builds always remove this value.

## First-time setup and use

1. Select the XStash icon in the Chrome toolbar.
2. Choose one or more destinations: Markdown, PDF, or Notion.
3. Review the privacy disclosure and select **Save and enable**.
4. If Notion is enabled, enter an Integration Token and parent-page URL or ID.
5. Open or refresh an X post or Article detail page.
6. Select the XStash mark beside X's Share button, then choose an export format.

Markdown downloads a `.md` file or an image-containing `.zip`. PDF opens an A4 preview followed by Chrome's print dialog. Notion saves the content to the workspace you configured.

### Notion setup

1. Create an internal integration at [Notion Integrations](https://www.notion.so/my-integrations).
2. Open the desired parent page and add the integration under **Connections**.
3. Paste the token and parent-page URL into the XStash settings.
4. Save the settings. XStash validates access before reporting that Notion is connected.

The first export creates an `XStash Archive` database. Later exports append entries to the same database.

## Privacy model

XStash has no backend server and includes no telemetry, analytics, advertising, or tracking.

| Data or operation | Destination |
| --- | --- |
| Markdown and PDF generation | Your browser |
| X content images | Fetched directly from X only for the export you request |
| Downloaded files | Your local downloads |
| Notion export | Sent directly from the extension to Notion, only after your action |
| Notion token | This Chrome profile's extension-local storage |

The Notion token is never stored in Chrome Sync or sent to the XStash developer. It is sent only to Notion's API for an explicit validation or export request. See the full [privacy policy](docs/privacy.html).

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `downloads` | Reliably save user-requested Markdown and ZIP files |
| `storage` | Remember formats, language, consent, and optional Notion settings |
| `x.com`, `twitter.com` | Read the post or Article detail page you choose to export |
| `pbs.twimg.com` | Fetch original-resolution images for Markdown and PDF |
| `api.notion.com` | Validate and export to your Notion workspace after an explicit action |

## Development

```bash
npm run dev          # WXT development build
npm test             # Vitest unit tests
npm run typecheck    # TypeScript type check
npm run build        # Production unpacked build
npm run check        # Tests + typecheck + build
npm run build:store  # Chrome Web Store ZIP in release/
npm run check:store  # Full check + store package validation
```

The core data flow is:

```text
X GraphQL response / rendered detail page
                 ↓
            semantic Document
          ↙          ↓          ↘
     Markdown        PDF        Notion
```

See [Architecture](docs/ARCHITECTURE.md) for the trust boundaries and module map.

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and run `npm run check` before submitting a change. X's page structure is not a stable API, so browser-facing changes should also be tested manually on both a post and an Article detail page.

Security issues should be reported privately as described in [SECURITY.md](SECURITY.md).

## License

XStash is available under the [MIT License](LICENSE).

XStash is an independent project and is not affiliated with, endorsed by, or sponsored by X Corp. or Notion.

<p align="right"><a href="#top">Back to top</a></p>
