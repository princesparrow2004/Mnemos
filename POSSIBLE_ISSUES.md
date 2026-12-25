# Mnemos — Possible Issues & Investigation Backlog

This file contains **only open, actionable issues, suspected problems, and questions that still need investigation**. It is not a history of completed work.

## Mandatory issue-list maintenance rule

- **Remove an entry completely once the issue is confirmed fixed and its relevant regression test or verification has passed. Do not leave it in this file with a checked box, a “resolved” label, or in a resolved/archive section.**
- Never treat a checked item in this file as an open issue or as permission to redo the work. Keeping fixed items here can cause duplicate or conflicting changes.
- If a previously fixed problem appears again, add it as a **new open entry** with fresh evidence, reproduction steps, affected version, and a reference to the earlier fix if useful. Do not restore an old checked entry.
- Keep historical implementation notes and completed work in commit history, the development checklist work log, or release notes—not in this open-issues backlog.
- Before adding or changing an entry, scan the current code and tests. Remove stale, disproven, duplicate, and already-fixed entries.
- Entries that are still open must remain unchecked. Do not use checkboxes to mark “confirmed” status; describe evidence and status in the entry instead.

Entries are not automatically confirmed bugs. Verify each against the current code and reproduce it before changing behavior. Add evidence, affected versions, severity, and regression tests as findings are confirmed.

## High priority — data and upgrade compatibility

- [ ] **Ghosted-message recovery during upgrade.** Verify that messages hidden by the original extension remain correctly tracked and can be unhidden/repaired after the metadata namespace changes. This must be tested on a copied chat before any migration is released.

## High priority — update ownership and attribution

- [ ] **Native auto-update behavior.** Confirm how SillyTavern resolves `homePage` and `auto_update` for this extension, and verify a real installed Mnemos copy checks/downloads only from `princesparrow2004/Mnemos`. A repository homepage alone is not sufficient proof of update ownership.
- [ ] **Release asset and version flow.** Determine whether Mnemos releases/tags and manifest version changes are sufficient for SillyTavern's updater. Test the complete update path without involving the upstream repository.
- [ ] **Attribution and license completeness.** Review the retained AGPL-3.0 license, upstream copyright notices, and any required source/derivative-work notices. Keep the repository description identifying Mnemos as a SummaryCeption fork.

## High priority — Force Summarize backlog count and batch sizing

- [ ] **Force Summarize reported `Processing: 0 / 1 batches` for a 2,140-message chat.** Device evidence (2026-12-25): user reports 2,140 unhidden raw messages, `Every N turns`, and 10 turns per batch. Source review confirms raw message count is not assistant-turn count: an alternating chat normally has about 1,070 assistant turns. The old progress calculation also did not reconcile the `summarizedUpTo` pointer with the batch worker's eligible-turn filter. The batch worker does cap each request to `turnsPerSummary` assistant turns, so source does not support the theory that it sent all 2,140 messages as one batch. Implemented on `dev`: shared pointer-aware catch-up planner, per-loop plan recalculation, progress diagnostics showing raw message count/live assistant turns/`summarizedUpTo`/saved snippet count, and a guard that stops without hiding messages when `summarizedUpTo` claims coverage but no summary snippets exist. Synthetic regression expects 1,055 overflow assistant turns and 106 batches (10 each, final 5) for 2,140 alternating messages with 15 kept. Exact device cause remains unconfirmed without its chat metadata. The former fixed request-input ceiling has been removed. Multi-turn batches still shrink adaptively after explicit provider context-window errors, and the progress denominator is recalculated. Remaining work: validate live hidden/system/ghosted fixtures and actual provider payload sizes on the user's chat; the character-based estimate is a conservative guard, not the provider's exact tokenizer.


## High priority — oversized first catch-up passage and Regex expansion

- [ ] **Large catch-up request despite a small eligible assistant-turn count.** Device evidence (2026-12-25): a chat with about 2,147 raw messages displayed approximately 445,287 estimated tokens, 17 live assistant turns, 2 eligible turns, `summarizedUpTo = -1`, and zero saved snippets. Source review confirms the catch-up worker builds a contiguous raw-message passage from `summarizedUpTo + 1` through the last selected eligible assistant message; therefore a small assistant-turn count does not guarantee a small passage when the range contains many user/system/hidden/other messages. `buildPassageFromRange()` applies SillyTavern Regex scripts marked Alter Outgoing Prompt by default, so expansion may further increase the payload. The prior assumption that the batch necessarily starts at message zero and sends the entire chat is not proven: the actual end index and transformed passage size must be measured. Implemented and merged into `main`: numeric pre/post-Regex passage diagnostics (no message contents logged); no fixed Mnemos token ceiling; explicit provider context-window errors trigger adaptive batch reduction and raw-message-boundary splitting, with each successful prefix persisted before replanning the suffix. If even a single-message passage plus all saved context exceeds the provider's actual limit, Mnemos stops without advancing coverage or ghosting. Regression tests and CI passed; live copied-chat validation across different provider context windows remains pending. Preserve metadata; do not reset `summarizedUpTo`, snippets, or chat data.

## High priority — provider quota and catch-up reliability

- [ ] **Wrapped Gemini quota errors are misclassified.** Device evidence (2026-12-25, Android/SillyTavern, Mnemos Connection Profile → Google → `gemini-3.5-flash-lite`): Google AI Studio returns HTTP 429 `RESOURCE_EXHAUSTED` with a free-tier input-token-per-minute quota message and a retry delay of about 38 seconds. SillyTavern wraps the provider response in an ordinary error message; Mnemos currently classifies only structured status/code fields, so the error is surfaced as `Connection Profile request failed` with no status and is treated as non-retryable. Reproduce with a wrapped error fixture; parse only explicit status/quota markers, never arbitrary prose, and keep provider response bodies out of logs/UI.
- [ ] **Catch-up repeats a non-retryable failed batch.** Source evidence: `runCatchup()` increments `consecutiveFailures` and continues until the three-failure threshold even when `lastSummarizerFailure` is a non-retryable ConnectionError. Stop immediately on non-retryable failures; do not advance summary coverage; report that the batch remains pending for a later trigger.

## Medium priority — runtime and SillyTavern compatibility


- [ ] **Extension template path.** Verify `renderExtensionTemplateAsync('third-party/Mnemos', 'settings', {})` matches the actual installed folder name and loads settings successfully.
- [ ] **Generate-interceptor registration.** Verify the manifest's `mnemosGenerateInterceptor` name is registered and called by SillyTavern on supported versions.
- [ ] **SillyTavern API version assumptions.** Review the connection utility's minimum-version/error messages against the APIs it actually calls; document the real minimum supported version.
- [ ] **Regex engine import fallback.** Test both module import paths on supported SillyTavern layouts and confirm summarization degrades safely if neither path exists.
- [ ] **Connection source behavior.** Exercise SillyTavern profiles, OpenAI-compatible endpoints, and Ollama, including proxy fallback, HTTP errors, timeouts, and malformed responses.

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

## Triage rules

- Keep this file limited to unresolved, actionable issues; remove fixed entries completely after verification.
- Reproduce before labelling an item a confirmed bug.
- Record exact SillyTavern version, browser/device, and steps when relevant.
- Link open findings to the corresponding item in `DEVELOPMENT_CHECKLIST.md` and planned regression coverage.
- If a previously fixed problem recurs, create a fresh unchecked entry with new evidence; do not restore a completed entry.
- Scan this file and `DEVELOPMENT_CHECKLIST.md` before new work; the main checklist remains the project roadmap.

## Full static audit — 2026-12-25

Scope: current `dev` snapshot of `manifest.json`, `index.js` (4,851 lines), `connectionutil.js` (713 lines), `settings.html` (692 lines), `style.css` (535 lines), `LICENSE`, and the two project planning files. This was a source/static audit through GitHub file contents; it was **not** a live SillyTavern run, browser test, or full automated test suite. Findings below are evidence-based risks and verification tasks, not all confirmed runtime defects.

### Confirmed from source — high priority


### Confirmed from source — medium priority


- [ ] **Token-count fallback accuracy.** Character-ratio estimates can diverge from provider tokenization when SillyTavern tokenization is unavailable; validate fallback pacing and multimodal/long-message behavior.
- [ ] **Credential exposure outside connection error paths.** Complete the audit of exported diagnostics and saved settings for API keys and authorization headers; the connection request/error/log paths now have targeted redaction coverage.

- [ ] **Settings and chat storage use the same renamed key but separate persistence paths.** Extension preferences use ST's `saveSettingsDebounced()`; chat state uses `saveMetadata()`. Verify migrations and critical operations await or otherwise safely sequence the correct persistence path, especially during chat switching, rapid edits, and interrupted summarization.
- [ ] **Migration runs as a side effect of reading chat state.** `getChatStore()` calls `migrateLineage(store)` when lineage differs and also repairs missing arrays/archive fields. Audit all call sites to ensure these mutations are eventually persisted; test opening a chat and immediately closing/reloading it.
- [ ] **Several HTML control IDs retain the old `sc_` prefix.** The settings page has many `sc_*` IDs/classes while the module and visible title are Mnemos. This is not inherently a runtime bug, but it leaves internal naming inconsistent and increases risk of collisions with the upstream extension if both are installed. Decide whether to namespace all DOM hooks under `mnemos_`; if retained, document the compatibility reason and test coexistence.
- [ ] **The memory metadata uses `sc_` fields.** Prompt/chat message metadata includes keys such as `extra.sc_ghosted` and `extra.sc_memory`. Check collisions if SummaryCeption and Mnemos are installed together and define whether coexistence is supported. Do not rename persisted keys without a migration.
- [ ] **The default prompt settings and UI need a round-trip audit.** The code includes multiple prompt presets, per-layer prompts, custom prompt slots/import/export, and reset behavior. Verify all settings survive save/reload, import/export, and reset, especially when migrating old namespace data.
- [ ] **Prompt macro insertion and interceptor behavior need live integration tests.** The manifest names `mnemosGenerateInterceptor`, and the runtime assigns it to `globalThis`. Confirm ST discovers the global hook on every supported version and that dry runs, group chats, continue, swipe, and prompt preview do not duplicate or mutate the live chat.
- [ ] **The CORS helper falls back from proxy to direct fetch.** Verify this is expected for local and remote endpoints, that abort signals are respected in both paths, and that errors never expose credentials. Test proxy-disabled responses, CORS failures, HTTP errors, and redirects.
- [ ] **Remaining fire-and-forget async paths.** Continue auditing background promises outside the now-guarded summarization, branch/deletion repair, prompt-measure, edit-check, and pacing callbacks; ensure every rejection is caught and surfaced.
- [ ] **The UI selector scan found IDs that are not in settings.html.** Some are likely SillyTavern host controls or dynamically generated catch-up dialog controls (for example `sc_catchup_full`, `sc_catchup_skip`, and `sc_catchup_partial`). Confirm each is created before binding and that missing host controls degrade safely; avoid treating this static scan alone as a bug.
- [ ] **No interval timers were found in index.js, but multiple delayed/background callbacks exist.** Test cleanup and stale-callback guards when switching chats, disabling Mnemos, stopping summarization, or unloading/reloading the extension.

### Branding, packaging, and repository checks

- [ ] **Manifest/update ownership needs end-to-end validation.** The manifest currently has `homePage: https://github.com/princesparrow2004/Mnemos` and `auto_update: true`, and no external repository URL was found in the audited runtime files. Confirm ST's updater uses this metadata as expected and test an actual update from a tagged Mnemos release.
- [ ] **No explicit package/build metadata was present in the audited root inventory.** Confirm whether this extension is intentionally a no-build, three-runtime-file package and document the exact install folder name expected by the template loader.
- [ ] **License and attribution need a human review.** The repository includes AGPL-3.0 text. Verify the upstream copyright/attribution notices and source redistribution obligations are preserved in the fork; do not replace the license with a claim of original authorship.
- [ ] **Branding scan was limited to the fetched source files.** The five runtime files had no remaining literal `Summaryception`, `Lodactio`, or `Extension-Summaryception` references at the prior verification point. Re-run a repository-wide search after future docs/assets are added; preserve explicit attribution in repository metadata and license notices.

### Static checks performed

- [ ] Install Mnemos in a supported SillyTavern build and test fresh install, upgrade, reload, and uninstall/reinstall.
- [ ] Test with both original SummaryCeption and Mnemos present, if coexistence is intended.
- [ ] Validate all findings against real chats using disposable copies before any data migration or ghosting changes.


## High priority — Memory drawer freezes on open

- [ ] **Opening the nested Memory drawer freezes the SillyTavern UI.** User reports on 2026-12-25 that it gets stuck every time the Mnemos Memory dropdown is opened. Source review found updateUI() eagerly calls updateSnippetBrowser() even when the nested drawer is closed; that function serializes every active snippet and recursively renders archived source trees through renderSourceTree(). This causes repeated hidden DOM generation during routine UI updates and potentially large synchronous DOM insertion on opening. Implemented on dev: updateUI() skips Snippet Browser generation while Memory is closed, marks it dirty, and refreshes it when the user opens the drawer. Archived lineage descendants render one level at a time when expanded. Regression tests added; live Android/SillyTavern validation with the user's large archive remains pending. UI-only change; stored memory data is untouched.


## High priority — large-chat load lag even with no memories

- [x] Implemented an empty-store fast path in `updateInjection()`: when there are no snippets, it skips `memoryPlacedInMessage()` and the full-chat macro scan, while clearing any previously injected block. The generation interceptor's populated-memory path remains intact.
- [x] Replaced routine full-chat ghost counting in `updateUI()` with the maintained `ghostedIndices` metadata count. Existing ghost/unghost/import/branch-remap/reset paths continue maintaining it.
- [x] Added source-contract regression tests that check the fast paths and verify populated-memory macro placement still calls the existing extraction/injection functions.
- [x] Removed `updatePassagePreview()` from routine `updateUI()` calls. It previously ran `planNextBatch()` and traversed/transformed the full chat history during ordinary UI refreshes. The existing Refresh button still runs it on demand.
- [ ] Remaining suspects: delayed `onChatChanged()` reconciliation and `refreshPinButtons()` still need profiling. This new optimization is not yet proven to eliminate the user's reported dropdown lag.
- [ ] Full CI and real Android/SillyTavern validation required; no live-device result is claimed. No chat messages or saved memories were modified.

### Follow-up finding — automatic Next Turn preview work

- `updateUI()` called `updatePassagePreview()` unconditionally. The preview invokes `planNextBatch()`, which enumerates the entire chat and builds the next summary passage. This was unnecessary work during ordinary UI refreshes.
- The call is now removed from `updateUI()`; the user can still compute the preview with its explicit Refresh button.
- Delayed chat-change reconciliation and pin-button refresh remain under investigation; do not mark the dropdown issue fixed until validated on the affected device/chat.


## High priority — Connection Profile client-side failure is hidden by nested errors

- [ ] **Gemini 3.5 Flash Lite Force Summarize fails before any provider request, and Mnemos masks the actionable browser-side error.** User clarified that the 429 log came from an earlier 1:52 PM run; the 2:36 PM run stopped after local Gemma tokenizer initialization with no outgoing request. SillyTavern 1.20.1 wraps Connection Profile processing errors in a generic `API request failed` Error and retains the original exception in `Error.cause`. Mnemos previously classified only the wrapper and replaced its message with generic “Connection Profile request failed”. A dev fix now unwraps and redacts the cause message, and removes duplicate `max_tokens` from the fifth argument (the third positional argument owns that limit). Regression tests and live-device verification are pending. Preserve pending source coverage and do not reset chat metadata.


## High priority — catch-up must not read future batch text before the current batch is saved

- [ ] **Catch-up eagerly reads later assistant-message text before processing the oldest batch.** Confirmed source defect: `getAssistantTurns()` copied `m.mes` and `m.name` for every assistant message before the catch-up loop began. Although `summarizeOneBatchFromTurns()` selected only the oldest batch and bounded `buildPassageFromRange()` by its final index, the future batch text had already been accessed both during turn discovery and by `isLiveTurn()` calling `isPinned()` → `hasMemoryMacro()`. Turn discovery is metadata-only; live-turn filtering uses metadata for future indices and limits macro-text checks to indices at/below the already-saved coverage pointer. Passage construction is the first place future-batch text is read. The worker now discovers assistant turns using indices/metadata only; passage construction reads chat text only through the current batch's final message index. `runCatchup()` awaits the worker, and the worker saves the current summary and source coverage before returning success and allowing the loop to discover the next batch.
- [x] Verified `buildFullContext(0)` reads only saved snippet text from `store.layers`; it does not inspect the chat array. The summarizer's `contextStr` now uses that summary-only result directly, without adding raw pinned chat messages.
- [x] Automated regression tests cover metadata-only discovery, summary-only context, bounded passage construction, and save-before-next-batch sequencing. GitHub Actions PR run #172 passed all syntax checks and 52 tests (0 failures). Live large-chat/device validation remains required.
- [ ] Keep aggregate provider input-token-per-minute pacing separate from per-request context-window capacity. Mnemos has no fixed per-request token ceiling; context overflow is detected from explicit provider errors and handled by adaptive splitting.


## High priority — nested Google quota errors must remain retryable

- [x] Confirmed Connection Profile provider failures can be wrapped in \`Error.cause\`; classifying only the outer error message incorrectly marked nested Google \`429\` / \`Quota exceeded\` / \`RESOURCE_EXHAUSTED\` as non-retryable.
- [x] Updated classification and Retry-After extraction to inspect a bounded, cycle-safe cause chain; Google \`Please retry in N.Ns\` is parsed as milliseconds and passed to the existing retry scheduler.
- [ ] Validate actual SillyTavern 1.20.1 + Gemini 3.5 Flash Lite retry behavior on-device.


## Medium priority — catch-up dialog clipped on mobile

- [x] **Catch-up choice dialog can extend beyond the visible Android viewport.** Screenshot from 2026-12-25 shows the first choice partially clipped above the screen. The overlay vertically centers an unconstrained modal with fixed 20px padding but no viewport-relative maximum height or internal scrolling. Fix using dynamic viewport-aware bounds, safe-area padding, and a scrollable modal; retain desktop centering and test narrow/tall and short viewport cases. This is a presentation issue; do not alter catch-up selection, batch planning, or chat metadata.

- Resolution: PR #16 merged as `d3e111fb878f1871118a01ed00f323e5a075212d`. The overlay now uses dynamic viewport sizing and safe-area padding; the modal has a viewport-relative maximum height and touch-friendly internal scrolling. A source-contract regression test covers these requirements. CI passed; Android device confirmation remains pending.
