# Postkeep development guide

## Project scope

Postkeep is a local Chrome MV3 extension built with WXT and TypeScript. On an X
tweet or Article detail page, it injects an export menu for a Markdown folder, PDF,
and Notion. There is no backend.

It was called XStash until December 2026. The new name is for everything people read. Internal
names keep the old one (`xstash:` messages, `xstash-` classes, the IndexedDB database, `XSTASH_`
variables), because the database holds a user's chosen folder. An `XStash Archive` in Notion
must go on being recognised (`isArchive` in `lib/notion/client.ts`).

Export targets are a Markdown folder, PDF, and Notion. An author's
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
- Files are fetched in the offscreen page (`entrypoints/offscreen`) and passed on
  as blob: URLs. Do not send file bytes through messages (64 MiB limit).
- A post with media is saved as a folder, not a ZIP: the owner asked for that. Only when
  Chrome asks where to save every file does it become one ZIP (`lib/download.ts`). Never
  mix two exports in one folder, and leave nothing behind when one of the files fails.
- The user may choose another folder (`lib/folder.ts`). `chrome.downloads` cannot write there,
  so the offscreen page does. Chrome asks whether to remember a folder only on a new visit and
  with no other Postkeep tab open; that is why the page with the steps leaves and comes back
  (`xstash:reopen`). When the folder cannot be used, save to the downloads and say why.
- The option is called after what the post gives, "Folder" or "Markdown file" (`formats`
  in `lib/i18n.ts`); its id stays `markdown`.
- Notion work and downloads belong in the background service worker. Answer
  messages with `sendResponse` and `return true`; returning a promise from the
  listener works only from Chrome 148. Keep page-world code free of extension APIs.
- Fixed text in the UI and in exported files lives in `lib/i18n.ts` and
  `entrypoints/popup/copy.ts`. Add both languages.
- The interface is one idea: the logo's bookmark. It is pulled out from behind the button
  on X, or hangs over the edge of the popup and the PDF page, and whatever can be done
  stands on it: the formats, the progress, the result. The post is the page it marks.
- Colors are black, white and neutral grey. The one accent, orange, means "kept": the second
  bookmark fills with it (`--part`), and the button of a saved post has it. Do not use it for
  buttons, switches or decoration. Red marks a failure. Green was turned down by the owner
  twice, as grey-green surfaces and as a bright green bookmark, and then in the icon too:
  that is now a white and an orange bookmark on graphite. Do not bring green back.
- File and folder names carry no punctuation, except inside a word (GPT-5.6, 100%). The owner
  asked for this; `withoutPunctuation()` in `lib/naming.ts` does it. Titles inside a file and in
  Notion keep theirs.
- Settings are plain rows grouped by distance, without cards or tiles.
- The language switch is a button with a globe on every screen of the popup, named in the
  other language. Do not move it into the settings: who needs it could not find it there.
  Postkeep starts in English whatever the browser's language is; the owner asked for that.
- The steps for Notion have pictures (`entrypoints/popup/guide.ts`), drawn in code so that they
  come in both languages and show nobody's workspace. Keep their words the same as Notion's.
- Tokens and shared parts live in `lib/ui/shared.css` and `lib/ui/parts.ts`. The menu, the
  job status, the popup and the PDF page all use them; do not restyle one alone. Post
  text is set in `--font-page`, everything else in `--font-ui`.
- On X, one `Ribbon` (`lib/ui/ribbon.ts`) stays out from the menu to the result. Do not
  bring back messages in a corner of the window.
- Previews show text only. The privacy policy says images are fetched for exports.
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
