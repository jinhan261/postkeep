# Security Policy

## Supported versions

Security fixes are applied to the latest released version of Postkeep and the default branch.

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability, exposed credential, or privacy problem. Use GitHub's private security-advisory feature for this repository and include:

- the affected version or commit;
- steps to reproduce;
- the expected and observed behavior;
- the potential impact; and
- any suggested mitigation.

Do not include real Notion tokens or another person's private X content in a report. Revoke or rotate any credential that may have been exposed.

## Security model

Postkeep has no backend and ships no remote executable code. Markdown and PDF are generated locally. The optional Notion token is stored in Chrome extension-local storage and sent only to Notion when the user connects, checks the connection, or exports. Disconnecting deletes it. See [docs/privacy.html](docs/privacy.html) for the complete data-handling policy.
