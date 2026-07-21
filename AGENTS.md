# XStash development guide

## Project scope

XStash is a local Chrome MV3 extension built with WXT and TypeScript. On an X
tweet or Article detail page, it injects an export menu for Markdown/ZIP, PDF,
and Notion. There is no backend.

Timeline-wide capture, full quoted-tweet capture, and OAuth are not implemented.
Chrome Web Store packaging and listing assets exist, but actual account
submission remains external. Do not expand the feature scope unless requested.

## Start here

1. Read `README.md` for the user-facing behavior and local install steps.
2. Read `docs/ARCHITECTURE.md` for the data flow and security boundaries.
3. Inspect the relevant module and its colocated tests before changing code.

## Architecture and invariants

- `entrypoints/net-tap.ts` runs in X's MAIN world, intercepts only the selected
  GraphQL responses, and must never interfere with the page's requests.
- `entrypoints/content.ts` runs at `document_start`; keep the message listener
  registered before injecting the network tap. It must remain gated by the
  current privacy-consent version.
- `lib/collector.ts` caches captured results. `lib/parser/*` converts captured
  JSON or rendered DOM into the semantic `Document` model in `lib/model.ts`.
- Markdown, PDF, and Notion are independent render targets of `Document`; do not
  turn Markdown back into the source model.
- PDF uses a styled A4 HTML print view. Content images must be fetched through
  the background service worker and embedded before `window.print()` runs; never
  silently produce a PDF with missing images.
- Cross-origin image/Notion work and reliable downloads belong in the background
  service worker. Keep page-world code free of extension APIs.
- Preserve source image formats when requesting `pbs.twimg.com` originals.
- Keep the Notion token in `browser.storage.local` so it survives Chrome restarts.
  Never place it in sync storage or send it anywhere except Notion's API for an
  explicit validation/export request. This local-plaintext tradeoff was approved
  by the user on 2026-07-14. Store builds must omit the local development manifest key.
- The DOM fallback is intentionally secondary and coupled to X markup. Prefer
  captured GraphQL data, and keep DOM selector changes localized.
- The supported UI scope is tweet/Article detail pages. Do not expand it to the
  home timeline without an explicit request.

## Commands and completion checks

Use Node.js 20.12+ (Node 20/22 LTS preferred).

```bash
npm install
npm run dev
npm test
npm run typecheck
npm run build
npm run check
npm run build:store
npm run check:store
```

For code changes, add or update focused Vitest coverage and run
`npm run check`. Browser-facing changes also need a manual check in Chrome with
`.output/chrome-mv3` loaded unpacked; after a production rebuild, reload the
extension card before retesting.

Do not commit `.output`, `.wxt`, `node_modules`, local marketing assets, logs,
secrets, or Notion tokens. Fixtures are synthetic; keep them free of copied X
content and personal data.
