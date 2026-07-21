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

`lib/model.ts` defines the semantic `Document` boundary. Collection and parsing produce a `Document`; each export target renders that model independently.

## Runtime boundaries

### MAIN world

`entrypoints/net-tap.ts` observes only selected X GraphQL responses. It must never modify or block page requests and cannot use extension APIs.

### Content script

`entrypoints/content.ts` runs at `document_start`, registers the bridge listener before installing the network tap, and remains gated by the current privacy-consent version. `lib/collector.ts` caches captured results, while `lib/parser/*` converts captured JSON or the rendered detail page into a `Document`.

### Background service worker

`entrypoints/background.ts` owns operations that require extension privileges or cross-origin access:

- original-resolution image fetches;
- reliable downloads through `chrome.downloads`; and
- user-requested Notion API calls.

### Popup

`entrypoints/popup/` stores enabled formats, interface language, consent, and optional Notion configuration. The Notion token is stored in `browser.storage.local`; non-sensitive preferences may use Chrome Sync.

## Export targets

- `lib/render/markdown.ts` and `lib/zip.ts` create Markdown and image bundles.
- `lib/render/pdf.ts` creates a self-contained A4 print view. Every required image must be embedded before printing; missing images stop the export.
- `lib/render/notion.ts` creates Notion properties and blocks. `lib/notion/client.ts` performs the API workflow in the background service worker.

## Important invariants

- Preserve the source format when requesting original `pbs.twimg.com` images.
- Prefer captured GraphQL data; use DOM parsing only as a fallback for cached pages.
- Keep the Notion token out of sync storage and page-world code.
- Keep executable code inside the extension package; do not load remote code.
- Store packages must not contain a development manifest key.
- Supported UI scope is a post or Article detail page, not the home timeline.
