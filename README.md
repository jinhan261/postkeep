<a id="top"></a>

<p align="center">
  <img src="public/icon/128.png" width="128" height="128" alt="Postkeep logo">
</p>

<h1 align="center">Postkeep</h1>

<p align="center">
  保存 X 上的帖子、长文、图片和视频：存成文件夹、PDF，或放进您的 Notion。<br>
  Save posts, Articles, images and videos from X to a folder, a PDF, or your own Notion workspace.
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

Postkeep（原名 XStash）是一款免费、开源的 Chrome MV3 扩展。打开单条 X 帖子或长文详情页，点击分享按钮旁的 Postkeep 标记，就能把文字、原图和视频存进一个文件夹，生成包含完整图片的 PDF，或保存到您自己的 Notion 工作区。

## 核心特点

- **文件夹（Markdown）**：保留正文、富文本格式、作者信息、数据统计、完整链接和代码块；图片和视频与 Markdown 放在同一个文件夹里：图片保留原图，视频优先最高清（一次导出最多 200 MB，超出时降低清晰度或保留链接）。可选 YAML 属性信息（适合 Obsidian）和文件名格式。
- **图片完整的 PDF**：生成适合阅读和打印的 A4 文档；如果有图片加载失败，会先询问您是重试还是继续，绝不静默生成残缺文件。很长的截图会分成几页，文字保持可读。
- **Notion**：在您指定的父页面下创建并复用 `Postkeep Archive` 数据库。图片会上传到您的工作区，原帖删除后仍可查看；重复保存同一条内容时只更新互动数据；如果之前只存了单条或较少的串帖，会提示您保存更完整的一份。
- **帖子、串帖与长文**：支持普通帖子、长帖、作者的连续串帖和 X Articles，包括标题、列表、表格、投票、链接卡片、被引用的帖子、封面图、正文图片和代码块。导出回复时会附上它回复的帖子。无法导出的内容会在文件中标出。
- **本地优先**：Markdown 与 PDF 在浏览器本地生成，Postkeep 没有开发者运营的数据服务器。
- **中英双语与深色模式**：界面默认是英文，点右上角的 **中文** 就能切换，之后会一直记住；自动适配浅色或深色主题。

Postkeep 只处理您当前打开的单条帖子或长文详情页，例如 `x.com/<user>/status/<id>`。它不会抓取首页时间线，也不执行批量采集。串帖只包含页面已经加载的帖子，文件开头会写明包含几条；想要更多，请先向下滚动页面。

## 安装

### 方法一：Chrome 应用商店（推荐）

1. 在 Chrome 应用商店搜索 **Postkeep**。
2. 或直接打开 [Postkeep 的 Chrome 应用商店页面](https://chromewebstore.google.com/detail/bghahimlhbdhpbeajchoepiombgibapj)。
3. 点击 **添加至 Chrome**，然后确认 **添加扩展程序**。
4. 点击浏览器右上角的拼图按钮，将 **Postkeep** 固定到工具栏，方便以后使用。

> 如果安装前已经打开了 X 页面，请在安装后刷新一次页面，也可以在 Postkeep 弹窗中一键刷新。之后启用、停用都会立即生效。

### 方法二：从源码安装

环境要求：

- Node.js 22.13 或更高版本（推荐 LTS 版本）
- Google Chrome 112 或更高版本

```bash
git clone https://github.com/jinhan261/postkeep.git
cd postkeep
npm install
npm run build
```

然后：

1. 打开 `chrome://extensions`。
2. 开启右上角的 **开发者模式**。
3. 点击 **加载已解压的扩展程序**。
4. 选择项目中的 `.output/chrome-mv3` 文件夹。

修改源码后，重新运行 `npm run build`，并在扩展管理页面重新加载 Postkeep。也可以使用 `npm run dev` 启动 WXT 开发流程。

默认情况下，Chrome 会为未打包扩展分配 ID。需要稳定本地 ID 的贡献者可以通过 `XSTASH_EXTENSION_KEY` 提供自己的公开 Manifest Key；商店构建始终会移除该值。

## 首次设置与使用

1. 点击工具栏中的 Postkeep 图标。
2. 阅读隐私说明，然后点击 **同意并启用**，即表示同意 Postkeep 读取您打开的 X 页面内容用于导出。
3. 打开一篇 X 帖子或长文详情页。
4. 点击 X 分享按钮旁的 Postkeep 标记，选择保存方式（也可以按住标记，拖到想要的方式上松手，或按 F、P、N 键）；也可以直接点工具栏图标，预览并保存当前页面。

带图片或视频的帖子会存成一个文件夹，里面是 `.md` 文字和图片、视频，不用解压；只有文字时就是一个 `.md` 文件。名称取自标题或第一句话，不带标点。如果 Chrome 设置了“下载前询问每个文件的保存位置”，会改为一个 `.zip`，免得逐个询问。

默认存到下载文件夹。要换地方，在 **设置 → 存到哪里** 里选 **选择文件夹…**，按打开的页面做两步：先选文件夹，再让 Chrome 记住它，并在弹出的窗口里选 **每次访问时都允许**（需要 Chrome 122 或更新版本）。Chrome 不允许选桌面、文稿和下载文件夹本身，它们里面的文件夹可以选。如果文件夹被移走，或者 Chrome 收回了权限，帖子会先存到下载文件夹并提示您。PDF 的位置在 Chrome 的打印窗口里选。

视频可以在 Obsidian 笔记里直接播放，其他软件点击视频链接即可打开。PDF 无法内嵌视频，会显示封面和原视频链接。PDF 会在新标签页打开 A4 预览和 Chrome 打印对话框。Notion 会将内容保存到您配置的工作区。保存时，后面那条书签会随进度变成橙色；存到下载文件夹时，完成后可以直接打开文件所在的位置。下载图片、视频或保存到 Notion 时可以随时取消，失败后可以直接重试。日期按您电脑的时区显示。显示哪些保存方式、文件名格式、YAML 属性信息和撤回同意都在工具栏弹窗的 **设置** 中；中英文可以在弹窗的每个页面上直接切换。

### 配置 Notion

1. 打开 [Notion 的连接页面](https://www.notion.so/my-integrations)，点击 **新连接**，起个名字；已经建过的直接点开。
2. 在 **内容访问权限** 中点击 **编辑权限**，勾选一个页面并保存。新连接默认看不到任何页面，漏掉这一步就无法保存。
3. 在 **配置** 中复制 **API 令牌**，粘贴到 Postkeep 弹窗的 **设置 → Notion**，点击 **连接 Notion**。

Postkeep 会自动找到以前的 `Postkeep Archive`（或改名前的 `XStash Archive`）或您勾选的页面；有多个页面时由您选择，也可以粘贴页面或数据库的链接。之后可以用 **更换位置** 改存到别处。

随时可以在同一位置点击 **断开连接** 并再次点击确认，Token 会立即从本机删除。

第一次导出时，Postkeep 会创建 `Postkeep Archive` 数据库；之后的内容会继续保存到同一个数据库。超过工作区单文件上限的图片会改用较小尺寸，视频会改用较低清晰度；仍无法上传的图片或视频会保留链接，并在完成时提示。

## 隐私模型

Postkeep 没有后端服务器，也不包含遥测、分析、广告或跟踪代码。

| 数据或操作 | 去向 |
| --- | --- |
| Markdown 与 PDF 生成 | 您的浏览器本地 |
| X 内容中的图片和视频 | 仅在您发起导出时直接从 X 获取 |
| 导出的文件 | 您的下载文件夹，或您自己选的文件夹 |
| Notion 导出 | 仅在您主动操作后，由扩展直接发送到 Notion |
| Notion Token | 当前 Chrome 配置文件的扩展本地存储 |

Notion Token 不会写入 Chrome Sync，也不会发送给 Postkeep 开发者。只有在您主动连接、检查连接或导出时，它才会被发送到 Notion API。完整说明请参阅[隐私政策](docs/privacy.html)。

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `downloads` | 保存用户主动导出的 Markdown、图片和视频文件 |
| `offscreen` | 在浏览器内的隐藏页面中把文字、图片和视频打包成文件 |
| `storage` | 保存导出格式、语言、隐私同意状态和可选的 Notion 设置；PDF 预览内容仅暂存于内存 |
| `x.com`、`twitter.com` | 读取您当前要导出的帖子或长文详情页 |
| `pbs.twimg.com` | 获取导出所需的原始分辨率图片（视频来自 `video.twimg.com`，它允许直接读取，不需要权限） |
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

Postkeep 使用 [MIT License](LICENSE)。

Postkeep 是独立项目，与 X Corp. 或 Notion 没有隶属、授权或赞助关系。

<p align="right"><a href="#top">返回顶部</a></p>

---

<a id="english"></a>

# English

Postkeep (formerly XStash) is a free, open-source Chrome MV3 extension. Open an individual X post or Article detail page and use the Postkeep mark beside the Share button to save its text, original images, and videos in one folder, as an image-complete PDF, or as a page in your own Notion workspace.

## Highlights

- **Folder (Markdown)** — preserves text, rich formatting, author details, statistics, full links, and code blocks. Images and videos are in the same folder as the Markdown file: images at original resolution, videos at the best quality that fits (200 MB per export; beyond that a lower quality or a link). YAML properties (for Obsidian) and file-name styles are optional.
- **Image-complete PDF** — creates a polished A4 document. If an image cannot be loaded, Postkeep asks whether to retry or continue; it never leaves images out silently. Very long screenshots are split across pages so their text stays readable.
- **Notion** — creates and reuses a `Postkeep Archive` database under the parent page you select. Images are uploaded to your workspace, so they survive the original post being deleted. Saving the same post again only refreshes its stats. If you had saved only one post, or fewer posts, of a thread, Postkeep offers to save the fuller one.
- **Posts, threads, and Articles** — handles standard posts, long posts, an author's own threads, and X Articles with headings, lists, tables, polls, link cards, quoted posts, covers, body images, and code blocks. A reply is exported with the post it answers. Anything that cannot be exported is marked in the file.
- **Local-first** — Markdown and PDF are generated in your browser. Postkeep operates no developer-controlled data server.
- **Bilingual and theme-aware UI** — starts in English; the button at the top right switches to Simplified Chinese and back. Light and dark styling is automatic.

Postkeep intentionally supports the individual post and Article detail pages you open, such as `x.com/<user>/status/<id>`. It does not scrape the home timeline or perform bulk capture. A thread includes only the posts already loaded on the page, and the file says how many; scroll down the page first to include more.

## Installation

### Option 1: Chrome Web Store (recommended)

1. Search for **Postkeep** in the Chrome Web Store.
2. Or open the [Postkeep Chrome Web Store listing](https://chromewebstore.google.com/detail/bghahimlhbdhpbeajchoepiombgibapj) directly.
3. Select **Add to Chrome**, then confirm **Add extension**.
4. Open Chrome's Extensions menu and pin **Postkeep** to the toolbar for easy access.

> If an X page was already open before installation, refresh it once after installing Postkeep, or use the reload button in the Postkeep popup. Turning Postkeep on or off later takes effect at once.

### Option 2: Install from source

Requirements:

- Node.js 22.13 or newer (an LTS release is recommended)
- Google Chrome 112 or newer

```bash
git clone https://github.com/jinhan261/postkeep.git
cd postkeep
npm install
npm run build
```

Then:

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked**.
4. Choose `.output/chrome-mv3` from the project directory.

After changing the source, run `npm run build` again and reload Postkeep from the Extensions page. You can also use `npm run dev` for WXT's development workflow.

Chrome assigns an ID to unpacked extensions by default. Contributors who need a stable local ID may provide their own public Manifest Key through `XSTASH_EXTENSION_KEY`; store builds always remove this value.

## First-time setup and use

1. Select the Postkeep icon in the Chrome toolbar.
2. Review the privacy disclosure and select **Agree and enable**. This is your agreement that Postkeep may read the X pages you open in order to export them.
3. Open an X post or Article detail page.
4. Select the Postkeep mark beside X's Share button and choose a format (or hold it, move to a format and let go, or press F, P or N), or preview and save the current page from the toolbar icon.

A post with images or videos is saved as a folder that holds the `.md` text and the media, with nothing to unpack; text alone is a single `.md` file. The name comes from the title or the first sentence, without punctuation. If Chrome is set to ask where to save each file, it becomes one `.zip` instead, so that you are asked only once.

Posts go to your downloads folder. To use another place, select **Settings → Save to → Choose a folder…** and follow the two steps on the page that opens: choose the folder, then let Chrome remember it by selecting **Allow on every visit** when it asks (needs Chrome 122 or later). Chrome does not let you choose Desktop, Documents, or Downloads themselves, only folders inside them. If the folder is moved or Chrome takes the permission back, posts go to your downloads and Postkeep tells you so. The place of a PDF is chosen in Chrome's print window.

Videos play inside an Obsidian note; in other apps, select the video link to open the file. A PDF cannot hold a video, so it shows the cover and a link. PDF opens an A4 preview in a new tab, followed by Chrome's print dialog. Notion saves the content to the workspace you configured. While saving, the second bookmark turns orange with the progress; after a save to your downloads you can open the place that holds the file. You can cancel while images or videos are downloading or being saved to Notion, and retry after a failure. Dates use your computer's time zone. The formats on offer, file names, YAML properties, and withdrawing consent are under **Settings** in the toolbar popup; every screen of the popup has a button to switch between English and Chinese.

### Notion setup

1. Open [Notion's connections page](https://www.notion.so/my-integrations), select **New connection** and give it a name, or open one you already have.
2. Under **Content access**, select **Edit access**, tick one page and save. A new connection cannot see any page, so nothing can be saved without this step.
3. Under **Configuration**, copy the **API token**, paste it under **Settings → Notion** in the Postkeep popup, and select **Connect Notion**.

Postkeep finds an earlier `Postkeep Archive` (or `XStash Archive`, from before the new name), or the page you ticked, by itself. With several pages you choose one, or paste a link to a page or database. **Change place** moves later saves elsewhere.

Select **Disconnect** in the same place at any time, then select it again to confirm. The token is deleted from this device at once.

The first export creates a `Postkeep Archive` database. Later exports append entries to the same database. Images over your workspace's file limit are saved at a smaller size, and videos at a lower quality; images or videos that still cannot be uploaded are linked, and Postkeep tells you so.

## Privacy model

Postkeep has no backend server and includes no telemetry, analytics, advertising, or tracking.

| Data or operation | Destination |
| --- | --- |
| Markdown and PDF generation | Your browser |
| Images and videos in X content | Fetched directly from X only for the export you request |
| Exported files | Your downloads folder, or the folder you chose |
| Notion export | Sent directly from the extension to Notion, only after your action |
| Notion token | This Chrome profile's extension-local storage |

The Notion token is never stored in Chrome Sync or sent to the Postkeep developer. It is sent only to Notion's API when you connect, check the connection, or export. See the full [privacy policy](docs/privacy.html).

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `downloads` | Save the Markdown, image and video files that the user exports |
| `offscreen` | Bundle text, images, and videos into a file in a hidden page inside the browser |
| `storage` | Remember formats, language, consent, and optional Notion settings; hold PDF previews in memory |
| `x.com`, `twitter.com` | Read the post or Article detail page you choose to export |
| `pbs.twimg.com` | Fetch the original-resolution images an export needs (videos come from `video.twimg.com`, which allows direct requests and needs no permission) |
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

Postkeep is available under the [MIT License](LICENSE).

Postkeep is an independent project and is not affiliated with, endorsed by, or sponsored by X Corp. or Notion.

<p align="right"><a href="#top">Back to top</a></p>
