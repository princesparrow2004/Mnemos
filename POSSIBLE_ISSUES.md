# Mnemos — Possible Issues & Investigation Backlog

This file is separate from `DEVELOPMENT_CHECKLIST.md`. The main checklist tracks planned work and release requirements; this file tracks suspected problems, compatibility risks, and questions that need investigation.

**Important:** Entries here are not automatically confirmed bugs. Verify each against the current code and reproduce it before changing behavior. Add evidence, affected versions, severity, and regression tests as findings are confirmed.

## High priority — data and upgrade compatibility

- [x] **Legacy settings namespace migration implemented; verification pending.** `getSettings()` copies `extensionSettings.summaryception` to `extensionSettings.mnemos` only when the Mnemos key is absent, retains the original key, then schedules settings persistence. Automated tests must cover legacy-only, fresh, malformed, and both-key cases.
- [x] **Legacy chat metadata migration implemented; verification pending.** `getChatStore()` copies `chatMetadata.summaryception` to `chatMetadata.mnemos` only when the Mnemos key is absent, retains the original namespace, and schedules metadata persistence. Automated tests must cover legacy-only, malformed, and both-key cases; live validation must confirm layers, archive, lineage, and ghost markers remain usable.
- [x] **Legacy memory macro compatibility implemented and unit-tested.** Both `{{mnemos}}` and `{{summaryception}}` are recognized and stripped, including case/whitespace variants and multiple markers. The previous escaped-brace regex did not match literal markers; the tested helper now uses unambiguous brace character classes.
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


## Full static audit — 2026-12-25

Scope: current `dev` snapshot of `manifest.json`, `index.js` (4,851 lines), `connectionutil.js` (713 lines), `settings.html` (692 lines), `style.css` (535 lines), `LICENSE`, and the two project planning files. This was a source/static audit through GitHub file contents; it was **not** a live SillyTavern run, browser test, or full automated test suite. Findings below are evidence-based risks and verification tasks, not all confirmed runtime defects.

### Confirmed from source — high priority

- [x] **Legacy settings migration implemented; verification pending.** `getSettings()` now copies `extensionSettings.summaryception` to `extensionSettings.mnemos` only when the Mnemos key is absent, keeps the original key, fills missing defaults, and schedules ST settings persistence. Add automated tests for fresh installs, legacy-only installs, and both keys already present.
- [x] **Legacy chat metadata migration implemented; verification pending.** `getChatStore()` copies `chatMetadata.summaryception` to `chatMetadata.mnemos` only when the Mnemos key is absent, preserves the old namespace, and saves metadata. Add tests for legacy-only chats, existing Mnemos stores, malformed metadata, and reload persistence.
- [x] **Legacy macro compatibility restored.** Both `{{mnemos}}` and `{{summaryception}}` are recognized by the memory marker matcher; verify replacement/stripping behavior in live prompt construction and add regression tests.
- [x] **Unexpected Connection Profile response preview leak fixed and regression-tested.** Removed the JSON preview from both console output and thrown errors. The error now reports only that an unexpected object response was returned. Node regression tests pass.
- [ ] **The extension has no visible automated test suite in the audited root files.** The repository root shown in the available file inventory contains the runtime files, manifest, and license; no test files or test runner configuration were present in that inventory. Establish automated tests for pure logic and migration before expanding functionality.

### Confirmed from source — medium priority

- [ ] **Settings and chat storage use the same renamed key but separate persistence paths.** Extension preferences use ST's `saveSettingsDebounced()`; chat state uses `saveMetadata()`. Verify migrations and critical operations await or otherwise safely sequence the correct persistence path, especially during chat switching, rapid edits, and interrupted summarization.
- [ ] **Migration runs as a side effect of reading chat state.** `getChatStore()` calls `migrateLineage(store)` when lineage differs and also repairs missing arrays/archive fields. Audit all call sites to ensure these mutations are eventually persisted; test opening a chat and immediately closing/reloading it.
- [ ] **Several HTML control IDs retain the old `sc_` prefix.** The settings page has many `sc_*` IDs/classes while the module and visible title are Mnemos. This is not inherently a runtime bug, but it leaves internal naming inconsistent and increases risk of collisions with the upstream extension if both are installed. Decide whether to namespace all DOM hooks under `mnemos_`; if retained, document the compatibility reason and test coexistence.
- [ ] **The memory metadata uses `sc_` fields.** Prompt/chat message metadata includes keys such as `extra.sc_ghosted` and `extra.sc_memory`. Check collisions if SummaryCeption and Mnemos are installed together and define whether coexistence is supported. Do not rename persisted keys without a migration.
- [ ] **A legacy version string remains in the startup log.** The initialization log says `v6.7.0 loaded`; this currently matches the manifest version, but future releases can drift if the version is manually changed in only one place. Centralize or test version consistency.
- [ ] **The default prompt settings and UI need a round-trip audit.** The code includes multiple prompt presets, per-layer prompts, custom prompt slots/import/export, and reset behavior. Verify all settings survive save/reload, import/export, and reset, especially when migrating old namespace data.
- [ ] **Prompt macro insertion and interceptor behavior need live integration tests.** The manifest names `mnemosGenerateInterceptor`, and the runtime assigns it to `globalThis`. Confirm ST discovers the global hook on every supported version and that dry runs, group chats, continue, swipe, and prompt preview do not duplicate or mutate the live chat.
- [ ] **Token counting has fallback paths that can diverge from actual provider tokenization.** `countTokens()` falls back to a character-ratio estimate when ST tokenization is unavailable; prompt counting also has endpoint/model-specific logic. Test fallback behavior, cache invalidation, model changes, and unusually long or multimodal messages to ensure pacing never drops too much history.
- [ ] **The token cache key is based on text length plus a hash.** Review collision resistance and cache invalidation across tokenizer/model changes. The prompt-count cache includes the model, while the generic text-token cache does not visibly include tokenizer identity.
- [ ] **The CORS helper falls back from proxy to direct fetch.** Verify this is expected for local and remote endpoints, that abort signals are respected in both paths, and that errors never expose credentials. Test proxy-disabled responses, CORS failures, HTTP errors, and redirects.
- [ ] **OpenAI-compatible endpoint construction is heuristic.** The code appends `/v1/chat/completions` unless the URL already contains the completion path or ends in `/v1`. Test common reverse-proxy/custom base paths and endpoints that expose a different compatible route; improve validation or explain the expected URL format in the UI.
- [ ] **Connection Profile error classification is based partly on message text.** Checks for strings such as `not found` or `profile` can misclassify unrelated errors. Prefer structured status/error codes where available and add tests for provider messages containing those words.
- [ ] **The retry delay listener is attached per retry attempt.** Review abort-listener cleanup and behavior after repeated retries; use a one-shot listener and remove it after the delay resolves to avoid accumulating listeners on a long-lived signal.
- [ ] **Background promise failures need explicit handling.** The source includes fire-and-forget async work (for example stale-snippet regeneration scheduled through `setTimeout`, and pacing status refresh). Verify every rejection is caught and surfaced without creating unhandled promise rejections.
- [ ] **The UI selector scan found IDs that are not in settings.html.** Some are likely SillyTavern host controls or dynamically generated catch-up dialog controls (for example `sc_catchup_full`, `sc_catchup_skip`, and `sc_catchup_partial`). Confirm each is created before binding and that missing host controls degrade safely; avoid treating this static scan alone as a bug.
- [ ] **No interval timers were found in index.js, but multiple delayed/background callbacks exist.** Test cleanup and stale-callback guards when switching chats, disabling Mnemos, stopping summarization, or unloading/reloading the extension.

### Branding, packaging, and repository checks

- [ ] **Manifest/update ownership needs end-to-end validation.** The manifest currently has `homePage: https://github.com/princesparrow2004/Mnemos` and `auto_update: true`, and no external repository URL was found in the audited runtime files. Confirm ST's updater uses this metadata as expected and test an actual update from a tagged Mnemos release.
- [ ] **No explicit package/build metadata was present in the audited root inventory.** Confirm whether this extension is intentionally a no-build, three-runtime-file package and document the exact install folder name expected by the template loader.
- [ ] **License and attribution need a human review.** The repository includes AGPL-3.0 text. Verify the upstream copyright/attribution notices and source redistribution obligations are preserved in the fork; do not replace the license with a claim of original authorship.
- [ ] **Branding scan was limited to the fetched source files.** The five runtime files had no remaining literal `Summaryception`, `Lodactio`, or `Extension-Summaryception` references at the prior verification point. Re-run a repository-wide search after future docs/assets are added; preserve explicit attribution in repository metadata and license notices.

### Static checks performed

- [x] Fetched and reviewed the current checklist, possible-issues backlog, repository instructions, manifest, runtime JS, settings HTML, CSS, and license from `dev`.
- [x] Checked HTML IDs for duplicates: none found in `settings.html`.
- [x] Compared simple `#id` selectors in `index.js` against static settings HTML. Unmatched IDs include likely host/dynamic-dialog controls and require runtime verification.
- [x] Confirmed the manifest interceptor is assigned to `globalThis.mnemosGenerateInterceptor`.
- [x] Searched audited runtime files for external URLs: none found.
- [ ] Run JavaScript syntax checks and automated tests in a real checkout.
- [ ] Install Mnemos in a supported SillyTavern build and test fresh install, upgrade, reload, and uninstall/reinstall.
- [ ] Test with both original SummaryCeption and Mnemos present, if coexistence is intended.
- [ ] Validate all findings against real chats using disposable copies before any data migration or ghosting changes.



### Implemented during first remediation pass — 2026-12-25

- [x] Copy-only settings migration added.
- [x] Copy-only per-chat metadata migration added.
- [x] Legacy memory marker support restored.
- [x] Full Connection Profile response logging removed.
- [ ] Automated regression tests for all four changes.
- [ ] Live SillyTavern upgrade/reload validation using disposable chat copies.


### Additional confirmed finding — 2026-12-25

- [ ] **Connection Profile unexpected-response branch leaks response content.** `connectionutil.js` serializes an unexpected response object and includes a preview in both `console.warn` and `ConnectionError` text. This remained after the earlier raw-response log removal. Fix and add a regression test that asserts response content is absent from logs and error messages.

### Resolved by regression suite — 2026-12-25

- [x] Added dependency-free Node.js tests for copy-only migration semantics, source preservation, existing-Mnemos precedence, malformed legacy values, chat metadata preservation, marker recognition/stripping, runtime call-site wiring, and Connection Profile diagnostic privacy. GitHub Actions run 51742132170 passed (8 tests).
- [x] Removed unexpected Connection Profile response previews from both console warnings and thrown error messages. No raw response serialization remains in that error branch.
