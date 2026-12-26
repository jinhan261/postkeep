# XStash architecture

XStash is a Chrome Manifest V3 extension built with WXT and TypeScript. It has no backend.

## Data flow

```text
X detail page
  ├─ MAIN-world network tap ─┐
  └─ rendered DOM fallback ──┤
                             ↓
                     semantic Document
                  ┌──────────┼──────────┐
                  ↓          ↓          ↓
             Markdown/ZIP   PDF       Notion
```

`lib/resolve.ts` picks the best source for a post and can merge the author's thread. `lib/model.ts` defines the semantic `Document` boundary. Collection and parsing produce a `Document`; each export target renders that model independently.

## Runtime boundaries

### MAIN world

`entrypoints/net-tap.ts` observes only selected X GraphQL responses. It must never modify or block page requests and cannot use extension APIs.

### Content script

`entrypoints/content.ts` runs at `document_start`, registers the bridge listener before installing the network tap, and starts and stops with the current privacy consent, without a page reload. `lib/collector.ts` caches captured results, never evicting the open thread or the posts it embeds, while `lib/parser/*` converts captured JSON or the rendered detail page into a `Document`.

### Background service worker

`entrypoints/background.ts` owns operations that require extension privileges or cross-origin access:

- downloads through `chrome.downloads`;
- user-requested Notion API calls, including image uploads; and
- relaying progress to the tab that started a job, and cancelling it.

Requests and replies are typed in `lib/messages.ts`. Fetching media stops after 4 minutes (`MEDIA_TIME_LIMIT` in `lib/net.ts`), because Chrome ends a service-worker task after 5; the export then finishes with what it has and reports the rest as missing.

### Offscreen page

`entrypoints/offscreen/` fetches images and bundles the ZIP, because a service worker cannot create `blob:` URLs and messages are limited to 64 MiB. It closes itself after 30 seconds without work, and is opened again for the next download.

### PDF page

`entrypoints/pdf/` renders the A4 preview. It receives the document through `storage.session` (memory only, extension pages only), shows the text at once, loads images itself, splits long ones at calm rows (`lib/render/slices.ts`), and asks the user before printing with any image missing.

### Popup

`entrypoints/popup/` exports the post in the current tab and holds settings: formats, file options, language, consent, and the optional Notion connection. The Notion token is stored in `browser.storage.local`; non-sensitive preferences may use Chrome Sync.

## Export targets

- `lib/render/markdown.ts` and `lib/zip.ts` create Markdown and image bundles.
- `lib/render/pdf.ts` creates the body of the A4 print view.
- `lib/render/notion.ts` creates Notion properties and blocks within Notion's request limits. `lib/notion/client.ts` finds or creates the database, checks for an existing entry, uploads media, and writes the page. An entry that holds fewer posts of a thread than the export is reported as partial, and never changed beyond its stats. Cancelling works until the page is being written. A page that could not be completed is moved to Notion's trash.

## Important invariants

- Preserve the source format when requesting original `pbs.twimg.com` images.
- Prefer captured GraphQL data; use DOM parsing only as a fallback for cached pages.
- Keep the Notion token out of sync storage and page-world code.
- Keep executable code inside the extension package; do not load remote code.
- Store packages must not contain a development manifest key.
- Exported dates use the reader's time zone (`lib/dates.ts`).
- Supported UI scope is a post or Article detail page, not the home timeline.
