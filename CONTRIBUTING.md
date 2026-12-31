# Contributing to Postkeep

Thanks for helping improve Postkeep.

## Development setup

Use Node.js 22.13 or newer (an LTS release is recommended). CI runs the same `npm run check:store` on every pull request.

```bash
npm install
npm run check
```

Load `.output/chrome-mv3` from `chrome://extensions` for manual testing.

## Pull requests

- Keep changes focused on one problem.
- Add or update focused Vitest coverage for behavior changes.
- Run `npm run check` before opening a pull request.
- For browser-facing changes, reload the unpacked extension and test one post and one Article detail page.
- Preserve the semantic `Document` model as the boundary between collection/parsing and the Markdown, PDF, and Notion renderers.
- Do not add telemetry, analytics, advertising, remote executable code, or a developer-operated data service.
- Do not commit Notion tokens, browser profiles, exported user content, real captured X payloads, or personal data. Test fixtures must remain synthetic.

X's DOM and private GraphQL response shapes can change without notice. Keep selector changes localized and prefer captured data over the DOM fallback when both are available.

## Scope

Postkeep supports individual X post and Article detail pages. Timeline-wide scraping, bulk capture, and OAuth are outside the current scope. Please open an issue before starting a large feature or architectural change.
