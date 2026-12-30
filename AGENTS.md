# XStash development guide

## Project scope

XStash is a local Chrome MV3 extension built with WXT and TypeScript. On an X
tweet or Article detail page, it injects an export menu for Markdown/ZIP, PDF,
and Notion. There is no backend.

Export targets are Markdown/ZIP, PDF, and Notion. An author's
own thread can be exported from posts X has already loaded. Timeline-wide capture
and OAuth are not implemented.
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
- `lib/collector.ts` caches captured results (bounded; partial copies of a post are
  merged, so a stub never replaces a full capture) and derives the author's thread. `lib/parser/*` converts captured
  JSON or rendered DOM into the semantic `Document` model in `lib/model.ts`.
- X serves two web clients. `lib/parser/normalize.ts` translates the newer one's
  responses, `lib/parser/dom-new.ts` reads its pages, and `lib/x-page.ts` holds the
  selectors for both. Keep both working. A post without any content was not read:
  report it, never save an empty file.
- Markdown, PDF, and Notion are independent render targets of `Document`; do not
  turn Markdown back into the source model.
- An Article is recognised only on the post itself (`articleOf`). A post that quotes
  an Article is an ordinary post; never search nested results for one.
- Never drop content silently. Unknown Article embeds become an `unsupported`
  block, cut-off text sets `truncated`, and both are shown to the user.
- PDF is an extension page (`entrypoints/pdf`) that reads its job from session
  storage. Images must load before `window.print()` runs. If any are missing, the
  user chooses to retry or continue; never decide for them.
- A thread shares its URL with its first post. Notion must not treat a saved single
  post, or a shorter thread, as the whole one (`holdsAll` in `lib/notion/client.ts`).
- Files are bundled in the offscreen page (`entrypoints/offscreen`) and passed on
  as blob: URLs. Do not send file bytes through messages (64 MiB limit).
- Notion work and downloads belong in the background service worker. Answer
  messages with `sendResponse` and `return true`; returning a promise from the
  listener works only from Chrome 148. Keep page-world code free of extension APIs.
- Fixed text in the UI and in exported files lives in `lib/i18n.ts` and
  `entrypoints/popup/copy.ts`. Add both languages.
- The interface is one idea: the post is a page, and keeping it puts a bookmark in it.
  Green (`--kept`) belongs to that bookmark and to X's button while it is in use; it
  comes down with the progress. Amber is kept but incomplete, red is failed. Buttons,
  switches and links are ink. Each screen has at most one solid button.
- Tokens and shared parts (page, bookmark, tiles, switch) live in `lib/ui/shared.css`
  and `lib/ui/parts.ts`. The menu, toast, popup and PDF page all use them; do not
  restyle one alone. Post text is set in `--font-page`, everything else in `--font-ui`.
- A preview may show only a picture that X's page has already loaded (`shownPicture`).
  The popup shows text only. The privacy policy says images are fetched for exports.
- Use transitions for states that can reverse, and support `prefers-reduced-motion`.
- Preserve source image formats when requesting `pbs.twimg.com` originals.
- Keep the Notion token in `browser.storage.local` so it survives Chrome restarts.
  Never place it in sync storage or send it anywhere except Notion's API for an
  explicit connect/check/change/export request; opening the popup must not send it. This local-plaintext tradeoff was approved
  by the user on 2026-07-14. Store builds must omit the local development manifest key.
- The DOM fallback is intentionally secondary and coupled to X markup. Prefer
  captured GraphQL data, and keep DOM selector changes localized.
- The supported UI scope is tweet/Article detail pages. Do not expand it to the
  home timeline without an explicit request: X shortens long posts there.
- New host permissions make Chrome disable the extension for existing users until
  they approve it again. Avoid them. `video.twimg.com` answers cross-origin requests,
  so videos need none.

## Commands and completion checks

Use Node.js 22.13+ (an LTS release is preferred).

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
