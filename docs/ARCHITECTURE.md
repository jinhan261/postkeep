# Postkeep architecture

Postkeep is a Chrome Manifest V3 extension built with WXT and TypeScript. It has no backend.

## Data flow

```text
X detail page
  ├─ MAIN-world network tap ─┐
  └─ rendered DOM fallback ──┤
                             ↓
                     semantic Document
                  ┌──────────┼──────────┐
                  ↓          ↓          ↓
           Markdown folder  PDF       Notion
```

`lib/resolve.ts` picks the best source for a post and can merge the author's thread. `lib/model.ts` defines the semantic `Document` boundary. Collection and parsing produce a `Document`; each export target renders that model independently.

## Runtime boundaries

### MAIN world

`entrypoints/net-tap.ts` observes only selected X GraphQL responses. It must never modify or block page requests and cannot use extension APIs.

### Content script

`entrypoints/content.ts` runs at `document_start`, registers the bridge listener before installing the network tap, and starts and stops with the current privacy consent, without a page reload. `lib/collector.ts` caches captured results, never evicting the open thread or the posts it embeds, while `lib/parser/*` converts captured JSON or the rendered detail page into a `Document`.

X is replacing its web client, and both versions are supported:

| | Older client | Newer client (late 2026) |
| --- | --- | --- |
| Post fields | `legacy.full_text`, `legacy.extended_entities` | `details`, `media_entities2`, `counts`; `lib/parser/normalize.ts` translates them into the older names |
| Article body | in the response for the post | separate `ArticleByTweetId` response, joined with the post in `lib/collector.ts` |
| Rendered page | `lib/parser/dom-fallback.ts` (`data-testid`) | `lib/parser/dom-new.ts` (`data-engagement-action`, `data-article-part`, `data-slot`) |

`lib/x-page.ts` finds posts, their ids and their button rows in either one. If buttons disappear or exports lose content after a change at X, compare a live response and the live markup with these files first.

### Background service worker

`entrypoints/background.ts` owns operations that require extension privileges or cross-origin access:

- downloads through `chrome.downloads`, unless the user chose a folder of their own;
- user-requested Notion API calls, including image uploads; and
- relaying progress to the tab that started a job, and cancelling it.

Requests and replies are typed in `lib/messages.ts`. Fetching media stops after 4 minutes (`MEDIA_TIME_LIMIT` in `lib/net.ts`), because Chrome ends a service-worker task after 5; the export then finishes with what it has and reports the rest as missing.

### Offscreen page

`entrypoints/offscreen/` fetches images and videos and turns every file into a `blob:` URL, because a service worker cannot create `blob:` URLs and messages are limited to 64 MiB. It closes itself after 30 seconds without work, and is opened again for the next download. `lib/download.ts` saves the text first and then the media into one folder. If Chrome had to number the text file, the folder is already there, and the next free name is taken ("Title 2"). A failure or a cancellation takes back what was saved. When Chrome is set to ask where to save each file, a folder would mean one question per file, so the page packs a ZIP instead.

### A folder of the user's own

`chrome.downloads` writes only inside the downloads folder. For any other place, `lib/folder.ts` uses the File System Access API: the popup page picks the folder in a tab, its handle is kept in IndexedDB, and the offscreen page writes the files (`xstash:offscreen-save`). It takes a free name, never touches what is already there, and removes its own entry after a failure or a cancellation. If Chrome refuses, or the folder is gone, `lib/download.ts` falls back to the downloads folder and the result says why.

Chrome takes the permission back when the last Postkeep tab closes, unless the user selects "Allow on every visit". It offers that only on the visit right after the one in which the folder was allowed, so after the choice the background sends the tab to `about:blank` and back (`reopen`), and the second step asks. After the answer it does the same again, because only a new visit shows whether the permission lasts. If a visit has passed without an answer, Chrome first asks its ordinary question about editing files; the page then asks for one more click, and the lasting answer is on offer again. Another open Postkeep tab would keep the old visit alive, so the page asks the user to close it first. The offscreen page and the popup do not count as visits.

### PDF page

`entrypoints/pdf/` renders the A4 preview. It receives the document through `storage.session` (memory only, extension pages only), shows the text at once, loads images itself, splits long ones at calm rows (`lib/render/slices.ts`), and asks the user before printing with any image missing.

### Popup

`entrypoints/popup/` exports the post in the current tab and holds settings: formats, where files go, file options, language, consent, and the optional Notion connection. The Notion token is stored in `browser.storage.local`; non-sensitive preferences may use Chrome Sync.

`page-info` asks the content script what the current tab holds. The answer is a `Preview` (`lib/preview.ts`): author, title, first lines and contents, without any picture address.

### Interface parts

`lib/ui/shared.css` holds the tokens and the parts that every surface shares: the bookmark, what stands on it, and the switch. `lib/ui/parts.ts` builds their markup. The second bookmark, behind the first, shows how much is kept through `--part` (0 to 1): that far it is orange. The value comes from `BundleProgress.part` or from the images loaded in the PDF page. It is hidden in print.

On X, `lib/ui/ribbon.ts` places a bookmark in its own shadow root at the post's button, follows the button, turns upwards when there is no room below, and hangs from the edge of the window once the button has left it. `lib/ui/menu.ts` fills it with the formats and hands it to `runExport`, which goes on with `lib/ui/job-status.ts` on the same bookmark. The menu opens as the mouse goes down, so a format can be picked in one movement; it also takes the letters F, P and N. `lib/ui/post-button.ts` keeps the button of a saved post orange while the page is open; nothing about this is stored.

## Export targets

- `lib/render/markdown.ts` and `lib/bundle.ts` create the Markdown and the files beside it. Images are fetched first, then videos one after another, best quality first, within a budget for the whole export (`VIDEO_BUDGET`), because the file is assembled in memory. A quality that is too large, or would not arrive in time, is replaced by the next lower one, and the result says so. Many downloads start slowly, so `readVideo` in `lib/net.ts` waits up to 30 seconds before it judges the speed, and then looks only at the last 10 to 20 seconds. A video embedded with image syntax plays in Obsidian; a link below it serves other apps.
- `lib/render/pdf.ts` creates the body of the A4 print view.
- `lib/render/notion.ts` creates Notion properties and blocks within Notion's request limits. `findNotionTargets` in `lib/notion/client.ts` lists where a token can save, so that connecting needs only the token; `lib/notion/client.ts` also finds or creates the database, checks for an existing entry, uploads media, and writes the page. An entry that holds fewer posts of a thread than the export is reported as partial, and never changed beyond its stats. Cancelling works until the page is being written. A page that could not be completed is moved to Notion's trash.

## Important invariants

- Preserve the source format when requesting original `pbs.twimg.com` images.
- Prefer captured GraphQL data; use DOM parsing only as a fallback for cached pages.
- Keep the Notion token out of sync storage and page-world code.
- Keep executable code inside the extension package; do not load remote code.
- Store packages must not contain a development manifest key.
- Exported dates use the reader's time zone (`lib/dates.ts`).
- Supported UI scope is a post or Article detail page, not the home timeline.
