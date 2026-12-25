# Mnemos — Possible Issues & Investigation Backlog

This file is separate from `DEVELOPMENT_CHECKLIST.md`. The main checklist tracks planned work and release requirements; this file tracks suspected problems, compatibility risks, and questions that need investigation.

**Important:** Entries here are not automatically confirmed bugs. Verify each against the current code and reproduce it before changing behavior. Add evidence, affected versions, severity, and regression tests as findings are confirmed.

## High priority — data and upgrade compatibility

- [ ] **Existing settings namespace may not migrate.** The original extension stored settings under `extensionSettings.summaryception`; Mnemos now reads `extensionSettings.mnemos`. Check whether existing users upgrading in place retain their settings. If not, implement a one-time, non-destructive migration that copies old settings only when the Mnemos destination is absent, then saves safely. Never delete the old data as part of migration.
- [ ] **Existing chat memory namespace may not migrate.** The original extension used `chatMetadata.summaryception`; Mnemos now reads `chatMetadata.mnemos`. Verify existing chats still expose their layers, snippets, lineage, and ghosting state after upgrading. If not, design a safe copy/migration with collision handling and backups; do not overwrite existing Mnemos data or remove the original namespace.
- [ ] **Legacy memory macro compatibility.** The original marker was `{{summaryception}}`; Mnemos currently recognizes `{{mnemos}}`. Check existing chats and prompt templates containing the old marker. Consider supporting both markers during a compatibility period, with clear documentation and no accidental deletion or rewriting of message text.
- [ ] **Ghosted-message recovery during upgrade.** Verify that messages hidden by the original extension remain correctly tracked and can be unhidden/repaired after the metadata namespace changes. This must be tested on a copied chat before any migration is released.

## High priority — update ownership and attribution

- [ ] **Native auto-update behavior.** Confirm how SillyTavern resolves `homePage` and `auto_update` for this extension, and verify a real installed Mnemos copy checks/downloads only from `princesparrow2004/Mnemos`. A repository homepage alone is not sufficient proof of update ownership.
- [ ] **Release asset and version flow.** Determine whether Mnemos releases/tags and manifest version changes are sufficient for SillyTavern's updater. Test the complete update path without involving the upstream repository.
- [ ] **Attribution and license completeness.** Review the retained AGPL-3.0 license, upstream copyright notices, and any required source/derivative-work notices. Keep the repository description identifying Mnemos as a SummaryCeption fork.

## Medium priority — runtime and SillyTavern compatibility

- [ ] **Extension template path.** Verify `renderExtensionTemplateAsync('third-party/Mnemos', 'settings', {})` matches the actual installed folder name and loads settings successfully.
- [ ] **Generate-interceptor registration.** Verify the manifest's `mnemosGenerateInterceptor` name is registered and called by SillyTavern on supported versions.
- [ ] **SillyTavern API version assumptions.** Review the connection utility's minimum-version/error messages against the APIs it actually calls; document the real minimum supported version.
- [ ] **Regex engine import fallback.** Test both module import paths on supported SillyTavern layouts and confirm summarization degrades safely if neither path exists.
- [ ] **Connection source behavior.** Exercise SillyTavern profiles, OpenAI-compatible endpoints, and Ollama, including proxy fallback, HTTP errors, timeouts, and malformed responses.
- [ ] **Credential exposure.** Inspect logs, error messages, exported diagnostics, and saved settings to ensure API keys and authorization headers never leak.

## Medium priority — summarization correctness and data integrity

- [ ] **Source coverage and lineage.** Test branch edits, swipes, deletions, reload remapping, and chat changes to ensure snippets never claim coverage for messages they no longer represent.
- [ ] **Ghosting and repair edge cases.** Test interrupted summarization, partial failures, duplicate events, rapid deletions, and chat switching while background work is pending.
- [ ] **Catch-up and retry safety.** Verify retries cannot duplicate summaries or advance `summarizedUpTo` after failed/empty model responses.
- [ ] **Clear/delete/merge confirmations.** Audit every destructive snippet and memory action for accurate warnings and recoverability.
- [ ] **Chat isolation.** Confirm no settings, summaries, pending jobs, or UI state leak between chats or branches.

## Medium priority — UI and performance

- [ ] **Mobile layout.** Check settings, dialogs, snippet browser, and long labels on narrow Android screens.
- [ ] **Large-chat performance.** Profile scanning, token counting, lineage repair, and UI rendering on large chats; check for blocking work or excessive repeated scans.
- [ ] **Accessibility and feedback.** Check keyboard focus, labels, disabled/loading states, and actionable error messages.

## Findings log

| Date | Item | Evidence / reproduction | Status |
|---|---|---|---|
| 2026-12-25 | Settings and chat metadata namespaces changed from `summaryception` to `mnemos` | Current `index.js` reads `MODULE_NAME = 'mnemos'` for both `extensionSettings` and `chatMetadata`; the pre-rebrand version used `summaryception`. Upgrade migration not yet verified. | Needs investigation |
| 2026-12-25 | Macro name changed | Current code recognizes `{{mnemos}}`; pre-rebrand code recognized `{{summaryception}}`. Backward compatibility not yet verified. | Needs investigation |

## Triage rules

- Reproduce before labelling an item a confirmed bug.
- Record exact SillyTavern version, browser/device, chat size, and steps when relevant.
- Link confirmed findings to a regression test and the corresponding phase in `DEVELOPMENT_CHECKLIST.md`.
- Move completed items to a dated resolved section rather than silently deleting their history.
- Scan both this file and `DEVELOPMENT_CHECKLIST.md` before new work; the main checklist remains the project roadmap.
