<p align="center">
  <img src="public/icon/128.png" width="96" height="96" alt="XStash logo">
</p>

<h1 align="center">XStash</h1>

<p align="center">
  Save the X post or Article you are reading as Markdown, PDF, or a page in your own Notion workspace.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-16845b.svg"></a>
  <img alt="Chrome MV3" src="https://img.shields.io/badge/Chrome-MV3-1769e0.svg">
  <img alt="No backend" src="https://img.shields.io/badge/backend-none-17191c.svg">
</p>

## 中文简介

XStash 是一个免费、开源的 Chrome MV3 扩展。打开单条 X 帖子或长文详情页，点击分享按钮旁的 XStash 标记，即可导出为 Markdown、包含完整图片的 PDF，或保存到您自己的 Notion 工作区。

- Markdown 与 PDF 在浏览器本地生成。
- XStash 没有开发者运营的数据服务器，也不包含分析或广告代码。
- 只有在您主动选择 Notion 导出时，所选内容才会直接发送到 Notion API 和您自己的工作区。

## Features

- **Markdown / ZIP** — preserves text, rich formatting, author details, statistics, links, and code blocks. Original-resolution images are bundled beside the Markdown file.
- **Image-complete PDF** — creates a polished A4 print view and stops with an error instead of silently exporting a PDF with missing images.
- **Notion** — creates and reuses an `XStash Archive` database in a parent page shared with your Notion integration.
- **Posts and Articles** — handles standard posts, long posts, and X Articles with headings, lists, quotes, links, covers, body images, and code blocks.
- **Cached-page fallback** — when X serves a detail page from its local cache, XStash can parse the rendered page instead of depending only on intercepted GraphQL data.
- **Bilingual and theme-aware UI** — includes English and Simplified Chinese, with light and dark styling.

XStash intentionally supports individual post and Article detail pages such as `x.com/<user>/status/<id>`. It does not scrape the home timeline or perform bulk capture.

## Privacy model

XStash has no backend. It does not include telemetry, analytics, advertising, or tracking.

| Data or operation | Destination |
| --- | --- |
| Markdown and PDF generation | Your browser |
| X content images | Fetched directly from X for the export you request |
| Downloaded files | Your local downloads |
| Notion export | Directly from the extension to Notion, only after your action |
| Notion token | This Chrome profile's extension-local storage |

The Notion token is never stored in Chrome Sync or sent to the XStash developer. It is sent only to Notion for an explicit validation or export request. See the full [privacy policy](docs/privacy.html).

## Install from source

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
3. Choose **Load unpacked**.
4. Select `.output/chrome-mv3`.

After a source change, run `npm run build` again and reload the extension card. `npm run dev` provides WXT's development workflow.

By default, unpacked builds receive an ID from Chrome. Contributors who require a stable local ID may provide their own public manifest key through `XSTASH_EXTENSION_KEY`. Store builds always omit this value.

## Use XStash

1. Open the XStash toolbar popup and choose one or more export formats.
2. Review and accept the privacy disclosure.
3. If Notion is enabled, provide an internal-integration token and a parent-page URL or ID.
4. Open or reload an X post or Article detail page.
5. Click the XStash mark beside X's Share button and choose an enabled destination.

Markdown downloads a `.md` file or an image-containing `.zip`. PDF opens an A4 preview followed by Chrome's print dialog. Notion saves the content into the configured workspace.

### Notion setup

1. Create an internal integration at [Notion Integrations](https://www.notion.so/my-integrations).
2. Open the desired parent page and add the integration under **Connections**.
3. Paste the token and parent-page URL into the XStash popup.
4. Save the settings. XStash validates access before reporting that Notion is connected.

The first export creates `XStash Archive`; later exports append rows to the same database.

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `downloads` | Save user-requested Markdown and ZIP files reliably |
| `storage` | Remember formats, language, consent, and optional Notion settings |
| `x.com`, `twitter.com` | Read the post or Article detail page being exported |
| `pbs.twimg.com` | Fetch original-resolution images for Markdown and PDF |
| `api.notion.com` | Validate and export to the user's workspace after an explicit action |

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
