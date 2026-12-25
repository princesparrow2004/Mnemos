# Mnemos Development Checklist

This is the project roadmap and the source of truth for planned work. Keep it current as decisions are made and work is completed.

## Working rules

- [ ] Before proposing, planning, implementing, reviewing, or deciding on any change, read this checklist first.
- [ ] Check the current code and tests before assuming a feature is missing or needs replacement.
- [ ] Add newly agreed work here before implementing it; update or remove items when priorities change.
- [ ] Do not silently discard, rewrite, or migrate user data. Preserve existing chat data and settings; make migrations explicit, safe, and reversible where practical.
- [ ] Keep clear attribution to SummaryCeption and its original author. Mnemos is a fork; rebranding must not imply original authorship.
- [ ] Keep all update checks and update links pointed to `princesparrow2004/Mnemos`, never the upstream repository.
- [ ] Work on `dev`; only promote tested, reviewed changes to `main` deliberately.
- [ ] Add regression tests for fixes and new behavior, and run the relevant test suite before merging.
- [ ] **Permanent UI/documentation parity rule:** Whenever runtime behavior, defaults, constraints, or feature scope changes, search and update every related settings label, helper text, tooltip, dialog, notification, and user-facing document in the same change. Before marking work complete or merging, compare the user-visible copy against the actual implementation and add regression coverage for important contractual wording. Never leave descriptions that claim disabled behavior is still active.


## Agreed change — raise catch-up per-request input ceiling to 100,000 tokens

- [x] Raised the estimated per-request input ceiling from 30,000 to 100,000 tokens. The estimate includes the Regex-transformed passage, all saved summary context, and Mnemos's system/user prompts.
- [x] Preserved adaptive batch sizing and message-boundary splitting; refuse a single-message segment only when its complete estimated request still exceeds 100,000 tokens, without advancing `summarizedUpTo` or ghosting it.
- [x] Preserved provider retry/quota handling. The per-request ceiling is independent of Google's input-tokens-per-minute quota and must not be described as a provider quota.
- [x] Added regression coverage for the 100,000-token threshold and values immediately above it. CI is running; merge remains gated on a passing result.
- [ ] Validate on a copied large SillyTavern chat with Gemini 3.5 Flash Lite; automated estimates do not replace actual provider-token and quota validation.

## Agreed investigation — oversized first catch-up passage and Regex expansion

- [x] Corrected the source diagnosis: the worker sends the contiguous range from `summarizedUpTo + 1` through the selected assistant turn, not necessarily the entire chat; a sparse assistant-turn list can nevertheless create a very large passage. Added numeric source-range and raw/post-Regex character diagnostics without logging message contents.
- [x] Added raw and post-Regex character measurements. The existing estimated-input ceiling evaluates the transformed passage plus saved summary context and summarizer prompts, so Regex expansion is included in the refusal/splitting decision.
- [x] Implemented recursive message-boundary segmentation for oversized one-turn ranges. Each prefix is summarized and persisted before the catch-up loop replans the suffix; `summarizedUpTo` and ghosting advance only after a non-empty summary. A one-message segment that still exceeds budget is refused without advancing coverage.
- [x] Oversized single-message ranges retain the existing safe refusal path; no pointer advancement or ghosting occurs.
- [x] Added regression checks for message-boundary splitting, save-before-pointer ordering, the 30,000-token guard, and numeric pre/post-Regex diagnostics. CI pending.
- [ ] Validate on a copied large SillyTavern chat with Regex both enabled and disabled; no live device result is claimed from automated tests alone.

## Agreed change — summary-only summarizer context (surgical revert of PR #12)

- [x] Removed the Recent Raw History Window setting and all raw-history prompt placeholders, prompt-section guidance, and raw previous-batch reads.
- [x] Restored the original two-part summarizer contract: saved summary context followed by the current passage. Normal and catch-up summarization both use `buildFullContext(0)` and the current batch only.
- [x] Kept metadata-only turn discovery, strict sequential processing, save-before-next-batch ordering, failed/incomplete batch isolation, and the 100,000-token estimated-input ceiling.
- [x] Kept conservative source-range repair/remapping and completed-range persistence safeguards; no chat metadata or saved memories are reset or migrated.
- [x] Updated regression tests to enforce summary-only context, the two-section prompt, sequential persistence, token budgeting, and conservative range handling.
- [x] GitHub Actions PR run #246 passed: all three runtime syntax checks and 54/54 Node tests; PR #13 merged into dev (merge commit `5b9757338137e9e646c201be201f04455e7e4148`).
- [x] GitHub Actions main-targeted PR run #249 passed: all three runtime syntax checks and 54/54 Node tests; PR #14 merged into main (merge commit `3f26556e6d9f9d10a1bfbb952430ab1979b93d9b`).
- [ ] Validate on the user's large SillyTavern chat with Gemini 3.5 Flash Lite; automated tests do not replace live provider/device validation.

## Agreed next change — correct Connection Profile settings descriptions

- [x] Updated every Connection Profile description to state that the profile supplies provider, endpoint, API key, and model only; Mnemos sends only its own summarization instructions and chat history, with SillyTavern preset and instruct injection disabled.
- [x] Added regression tests that reject stale claims about active presets, prompt formatting, or instruct templates and check the accurate UI contract. GitHub Actions run #84 passed all syntax checks and the complete Node test suite.

## Agreed next change — strict Connection Profile prompt isolation

- [x] In Connection Profile mode, disable SillyTavern preset and instruct injection entirely (`includePreset: false`, `includeInstruct: false`). The only message content sent is Mnemos's own summarization system prompt and the selected chat-history user prompt. The Connection Profile is used solely for provider, endpoint, credentials, and model routing.
- [x] Added regression tests proving both host prompt-injection flags are false and only Mnemos's two explicit prompt messages are constructed.
- [x] GitHub Actions run #76 passed: all three runtime syntax checks and the complete Node test suite; the prompt-isolation regression passed.

## Phase 0 — Upgrade safety (do before feature work)

- [x] Implemented a one-time, copy-only migration from `extensionSettings.summaryception` to `extensionSettings.mnemos`; legacy settings remain intact. Copy semantics and runtime call-site wiring are covered by automated regression tests; live SillyTavern upgrade validation remains pending.
- [x] Implemented a per-chat, copy-only migration from `chatMetadata.summaryception` to `chatMetadata.mnemos`; original metadata remains intact and the copied store is persisted. Copy semantics and runtime call-site wiring are covered by automated regression tests; live SillyTavern upgrade validation remains pending.
- [x] Restored compatibility with both `{{summaryception}}` and `{{mnemos}}` memory markers. Recognition and stripping behavior are covered by automated regression tests; live prompt construction validation remains pending.
- [x] Removed the full Connection Profile response log to prevent chat/provider response contents from being written to the console.
- [x] Added automated regression tests for settings/chat namespace copy behavior, collision handling, malformed legacy data, macro recognition/stripping, runtime helper wiring, and connection-log privacy. GitHub Actions passed on 2026-12-25 (8 tests).
- [x] Established a minimal Node.js built-in test runner without adding runtime dependencies; keep test-only tooling out of the SillyTavern runtime path.

## Phase 1 — Baseline and identity

- [ ] Audit the current fork against its upstream baseline; document what is already changed and what behavior must be preserved.
- [ ] Verify Mnemos branding across the manifest, settings UI, dialogs, notifications, logs, exported filenames, CSS, and documentation.
- [ ] Verify the SillyTavern extension template path and generate-interceptor registration work under the Mnemos identity.
- [ ] Preserve third-party attribution and applicable license notices.
- [ ] Confirm the repository description clearly identifies Mnemos as a SummaryCeption fork.

## Phase 2 — Update and release ownership

- [ ] Audit every update check, manifest URL, release URL, repository link, and auto-update path.
- [ ] Ensure future update checks and downloads use only `princesparrow2004/Mnemos`.
- [ ] Verify update behavior from an installed Mnemos copy; ensure it cannot silently switch back to upstream.
- [ ] Document the release and versioning process.

## Phase 3 — Core behavior and data safety

- [x] Repaired automatic Cache Maximizer triggering when prompt measurements are unavailable, stale, or belong to another chat. It now uses a conservative current-chat token estimate with reserved headroom; the existing Pause Summarization control remains the single pause toggle, and unpausing immediately schedules a fresh check. Regression tests cover fallback thresholds, pause gating, resume scheduling, and event wiring (24 tests passed in GitHub Actions run #52). Live SillyTavern/provider behavior still needs device validation.
- [x] Added chat-ID/generation-token guards to delayed summarization, stale-snippet regeneration, chat-change repair, prompt-measure bookkeeping, deletion repair, and pacing UI refresh; chat switches and disabling Mnemos invalidate pending work and abort active summarization; delayed async failures are caught and logged.
- [x] Added Node regression tests for stale callback invalidation across chat switches/disable/re-enable and runtime guard wiring/rejection handling.
- [ ] Audit summary generation, recursive/layered summarization, catch-up, and backlog handling.
- [ ] Test message anchors/source tracking and ensure summaries do not silently lose source coverage.
- [ ] Test message hiding/ghosting, unhide/repair, pinning, edits, swipes, deletion, and chat switching.
- [ ] Test clear/reset and snippet edit/delete/merge flows for data-loss risks.
- [ ] Verify chat-scoped state remains isolated between chats and branches.
- [ ] Verify settings and stored memory survive extension reloads and upgrades.

## Phase 4 — Prompt injection and caching

- [x] Audited prompt assembly and placement. Extracted deterministic summary serialization, macro replacement/deduplication, and depth/position/role resolution helpers. Appending snippets preserves the serialized prefix; merges alter only the segment they replace. Existing pinned-message insertion remains anchored before the first unsummarized message.
- [x] Added Node regression tests for append/merge prefix stability, deterministic serialization, macro insertion/deduplication, and extension-prompt placement arguments.
- [ ] Audit memory injection positions, roles, depth, and macro placement.
- [ ] Verify injection remains stable between summary updates where prefix caching is expected.
- [ ] Test macro handling, pinned-message placement, and duplicate/missing injection cases.
- [ ] Verify generation interception does not mutate unrelated chat messages or prompt content.

## Agreed next investigation — Force Summarize backlog count and batch sizing

- [x] Trace the exact count path from the live SillyTavern chat array through `getAssistantTurns()`, `isLiveTurn()`, `forceKeepTarget()`, the Force Summarize `overflow`, and `runCatchup()`'s displayed `totalBatches`.
- [x] Explain the count semantics: 2,140 raw chat messages are not 2,140 assistant turns; in a normal alternating chat they represent about 1,070 assistant turns. The old denominator used visible assistant turns minus the keep window, without reconciling the saved `summarizedUpTo` pointer. The device's exact cause still requires its chat metadata; the new Force Summarize message reports raw messages, eligible assistant turns, and planned batches.
- [x] Verify in source that `summarizeOneBatchFromTurns()` selects at most `turnsPerSummary` eligible assistant turns and builds the passage only through the final selected assistant-message index. Added regression coverage for the planned batch sizes; live provider payload verification remains pending.
- [x] Calculate progress from the same pointer-aware eligible-turn plan used by the worker; recompute the plan on every loop iteration, count empty/covered skips, and log planned batch sizes. Force Summarize diagnostics now show raw message count, live assistant turns, `summarizedUpTo`, and saved snippet count.
- [ ] Add regression tests for a 2,140-message alternating user/assistant chat, hidden/system/ghosted messages, a 10-turn batch size, correct ~106-batch estimate where the live eligible-turn count warrants it, and per-request batch boundaries.
- [x] Inspect token size per batch as well as turn count; implement a conservative ~100,000-token estimated input ceiling across passage, memory context, and summarizer prompts. Oversized multi-turn batches are reduced and replanned; a one-turn passage above the ceiling is refused before the provider request.
- [x] Make assistant-turn discovery metadata-only: it records message indices without reading/copying message text or speaker names from later batches. The batch worker builds the passage only through the current batch's final index, then estimates and sends only that batch. Live-turn filtering uses metadata for future indices and limits macro-text checks to indices at/below the already-saved coverage pointer, preserving macro-pinned behavior without touching later batches.
- [x] Restrict summarizer `contextStr` to `buildFullContext(0)`, which serializes saved snippet text from `store.layers` only. Catch-up and normal batch summarization no longer wrap it with raw pinned chat messages.
- [x] Enforce strict sequential catch-up: await the current batch's provider result, append its snippet, advance coverage, persist the chat store, and finish source hiding/persistence before the loop discovers/builds the next batch. Regression tests assert metadata-only discovery, summary-only context, bounded passage construction, and save-before-next-batch ordering.
- [ ] Validate on a large real chat that Batch #2 text is not accessed until Batch #1 has completed persistence; automated source-contract tests cannot replace live SillyTavern/device validation.

## Agreed next change — provider quota errors and catch-up failure handling

- [x] Parse wrapped provider quota/rate-limit errors from Connection Profile failures (including Google Gemini `429 RESOURCE_EXHAUSTED`) without exposing provider response bodies or credentials.
- [x] Honor provider retry-after guidance, including retry delays embedded in wrapped Google error messages; keep retry waits abortable and bounded.
- [x] Stop catch-up immediately after a failed batch instead of issuing later batches; preserve source coverage and retry on a later eligible trigger.
- [x] Improve user-facing quota notifications so they distinguish provider rate limits from invalid Connection Profile configuration and explain when retry will occur.
- [x] Add regression tests for wrapped Gemini 429/quota errors, retry-delay extraction, true non-retryable profile failures, catch-up stop behavior, and safe notification text.

## Agreed next change — SillyTavern 1.20.1 Connection Profile client-side failures

- [ ] Verify the exact `ConnectionManagerRequestService.sendRequest(profileId, prompt, maxTokens, custom, overridePayload)` contract against SillyTavern 1.20.1; keep prompt-injection flags in argument four and provider overrides in argument five.
- [ ] Keep `max_tokens` controlled only by the positional `maxTokens` argument; do not duplicate it in `overridePayload`.
- [ ] Unwrap SillyTavern's `Error.cause` chain and surface the underlying client-side `Error.message` in Mnemos failure notifications, with credential redaction and no raw provider response bodies.
- [ ] Add regression tests for the argument contract, nested cause reporting, and Gemini 3.5 Flash Lite profile generation.
- [ ] Validate on the user's SillyTavern 1.20.1 + Google AI Studio Gemini 3.5 Flash Lite setup; confirm whether the failure occurs before a provider request and preserve pending batch coverage.

## Phase 5 — Connections and summarizer reliability

- [x] Fixed retry-delay abort-listener cleanup; timer completion and abort both remove the listener, covered by Node regression tests.
- [x] Hardened OpenAI-compatible endpoint URL normalization, structured connection error classification, and credential-safe connection errors/logs.
- [x] Added tokenizer/model identity to generic text-token cache keys and synchronized the startup version log with manifest.json through a shared version constant.
- [x] Added Node regression coverage for retry cleanup, endpoint building, error classification, credential redaction, token-cache identity, and version consistency; CI also syntax-checks the runtime modules.
- [ ] Test SillyTavern connection profiles and supported connection sources.
- [x] Added independent Mnemos generation parameters for Connection Profile mode (toggle, Temperature 0.2, Max Tokens 600, Top P 1.0, Frequency/Presence Penalty 0.0, and Reasoning/Thinking mode). Gemini No-Think and Reasoning: None quick-apply actions are covered by Node tests; the final request uses SillyTavern's overridePayload while retaining profile routing and prompt/instruct configuration. CI run #67 passed (29 tests, 0 failures, plus runtime syntax checks); live provider behavior remains pending device validation.
- [ ] Test OpenAI-compatible and Ollama configuration, validation, errors, and model selection.
- [ ] Verify credentials are not exposed in logs, exports, or UI text.
- [ ] Test timeout, retry, malformed response, empty response, and interrupted-generation handling.
- [x] Ensure unexpected provider response bodies/previews are never written to logs or surfaced in thrown error messages; unexpected-object diagnostics now report only a generic response-shape error.

## Phase 6 — UI, accessibility, and mobile use

- [ ] Audit all settings panels, dialogs, status displays, and controls for consistent Mnemos naming.
- [ ] Check compact/mobile layouts and theme compatibility in SillyTavern.
- [ ] Verify controls remain usable with long chats, large snippet lists, and narrow screens.
- [ ] Ensure destructive actions are clearly labelled and require confirmation where appropriate.

## Phase 7 — Compatibility, tests, and documentation

- [ ] Establish a repeatable test setup and record baseline results.
- [ ] Add regression coverage for each completed checklist item or bug fix.
- [ ] Test fresh installation, upgrade from the current fork, reload, chat switching, and uninstall/reinstall behavior.
- [ ] Test against the supported SillyTavern versions/APIs and document any minimum version.
- [ ] Write user-facing documentation for setup, settings, data storage, recovery, and troubleshooting.
- [ ] Review the full diff and run all available checks before each release.

## Change log / decisions

- Mnemos is maintained at: `https://github.com/princesparrow2004/Mnemos`.
- The repository is intentionally credited as a SummaryCeption fork.
- Development work is performed on `dev`; `main` is the release branch.

## Work log — 2026-12-25

- Implemented copy-only legacy settings migration; existing Mnemos settings take precedence and the original SummaryCeption settings are retained.
- Implemented copy-only per-chat metadata migration; original SummaryCeption metadata is retained and the new Mnemos metadata is saved.
- Restored legacy `{{summaryception}}` marker recognition alongside `{{mnemos}}`.
- Removed full Connection Profile response logging.
- Regression suite: node --test tests/*.test.mjs — 8 tests passed in GitHub Actions on 2026-12-25 (run #8; tested dev commit 2869da8).
- Removed the remaining unexpected Connection Profile response previews from console warnings and thrown errors after the deeper privacy scan found them.
- Extracted dependency-free compatibility helpers into compat.mjs; runtime migration and macro paths now use the same functions covered by tests.

## Work log — connection reliability fixes

- Replaced retry-delay abort listeners with a shared wait helper that removes listeners after either timer completion or abort.
- Added URL normalization for OpenAI-compatible endpoints while preserving custom base paths, query strings, and already-complete endpoint paths; invalid/non-HTTP(S) URLs are rejected.
- Replaced message-text heuristics with structured status/code classification for retryability and Connection Profile failures.
- Removed provider response bodies from surfaced HTTP errors; redacted bearer tokens, URL credentials, query-string credentials, and configured API keys from connection diagnostics and retry logs.
- Added tokenizer and model identity to generic text-token cache keys so counts cannot be reused across tokenizer/model changes.
- Centralized the startup version string in version.mjs and added a CI assertion that it matches manifest.json.
- Added tests/connection.test.mjs and CI syntax checks for index.js, connectionutil.js, and runtime-helpers.mjs.
- GitHub Actions run #28 passed on 2026-12-25 (runtime syntax checks and Node tests). Live SillyTavern integration tests remain deliberately deferred; no live runtime claims are made.

## Work log — prompt stability and async isolation

- Extracted deterministic summary-block serialization and wired it to runtime. Appending new snippets preserves the previous serialized prefix; replacing merged snippets changes only the portion actually replaced.
- Extracted extension-prompt placement resolution and tested chat-top depth, in-chat depth clamping, role selection, and World Info scan setting.
- Extracted prompt macro replacement for both Mnemos and legacy markers; only the first marker receives memory and duplicate markers are removed from the prompt copy without mutating the source chat.
- Added a chat-ID plus generation-token guard for delayed/background work. Chat changes invalidate pending callbacks and abort active summarization; disabling Mnemos invalidates work, clears delayed timers, and aborts active summarization.
- Guarded stale-snippet regeneration, delayed summarization, branch repair callbacks, deletion repair, delayed edit checks, prompt-measure bookkeeping, and pacing readout updates. Async failures are caught and logged rather than left as unhandled rejections.
- GitHub Actions run #45 passed on 2026-12-25: runtime syntax checks and 21 Node tests (including the final chat-switch/disable state reset). Live SillyTavern/provider prompt-cache behavior remains deferred and is not claimed as verified.

## Work log — automatic summarization reliability

- Confirmed the default Cache Maximizer could silently do nothing whenever the prompt measurement was absent, stale, or from another chat: `predictContext()` returned `null`, leaving the trigger decision false. Added a conservative current-chat token estimate with 20% headroom for non-chat prompt content and the existing 1% slack; retained the existing Pause Summarization control rather than adding a duplicate toggle. Unpausing now schedules a fresh check against pending turns.
- Added regression tests for estimated overflow/below-threshold decisions, automatic-work pause gating, resume scheduling, and MESSAGE_RECEIVED wiring. GitHub Actions run #52 passed on 2026-12-25 (24 tests; runtime syntax checks passed). Live SillyTavern functionality remains unverified until exercised in an installed client.

## Work log — Connection Profile generation isolation

- Confirmed the profile preset was supplying sampling and reasoning values because Mnemos called `ConnectionManagerRequestService.sendRequest()` without its final `overridePayload` argument.
- Added an enabled-by-default Mnemos-only generation settings group for Connection Profile requests: Temperature 0.2, Max Tokens 600, Top P 1.0, Frequency Penalty 0.0, Presence Penalty 0.0, and selectable reasoning/thinking mode. Gemini No-Think and Reasoning: None quick-apply actions are covered by Node tests; Auto explicitly neutralizes profile reasoning_effort. CI run #67 passed: 29 tests, 0 failures, plus runtime syntax checks.
- At the time of this earlier generation-parameter change, the selected Connection Profile's preset, prompt formatting, and instruct handling were still active. The later strict prompt-isolation change superseded that behavior and disabled host preset/instruct injection.


## Work log — strict Connection Profile prompt isolation

- Changed the Connection Profile request options to `includePreset: false` and `includeInstruct: false`. Mnemos now submits only its own system summarization prompt and the chat-history user prompt; the selected profile remains responsible only for provider/endpoint/credentials/model routing.
- Added regression assertions for both disabled host-injection flags and the two explicit Mnemos message payloads.
- GitHub Actions run #76 passed on 2026-12-25: `node --check` for `index.js`, `connectionutil.js`, and `runtime-helpers.mjs`, plus the full `node --test tests/*.test.mjs` suite.


## Work log — UI/documentation parity correction

- Corrected Connection Profile settings copy that still claimed presets, prompt formatting, and instruct templates were active after the runtime had disabled their injection. The profile is now accurately described as provider/endpoint/API key/model routing only; Mnemos owns all summarization prompt content.
- Updated legacy response-token helper wording to distinguish the Default source's SillyTavern preset default from Connection Profile's 4096 fallback.
- Added regression assertions for the accurate UI contract and against the stale claims.
- GitHub Actions run #84 passed on 2026-12-25: all runtime syntax checks and the complete Node test suite.
- Added a permanent working rule: every behavior change must include a same-change audit of related labels, helper text, tooltips, dialogs, notifications, and documentation, with regression coverage for important contractual wording.


## Work log — provider quota and catch-up handling

- Added explicit parsing for wrapped HTTP status markers and `RESOURCE_EXHAUSTED`; arbitrary mentions of status numbers remain non-retryable. Extracted retry delays from structured headers/fields and explicit Google `Please retry in ...s` messages, then preserved the delay across the Connection Profile error wrapper.
- Connection Profile quota failures now have a distinct, safe user-facing message. Catch-up stops after the first failed batch rather than issuing later batches; failed source ranges remain unsummarized. Added regression tests for wrapped Gemini 429 errors, retry-delay extraction, false-positive rejection, and catch-up stop behavior. CI verification pending.


### Investigation progress — Force Summarize batch count

- Source confirms the batch worker caps each provider passage at `turnsPerSummary` eligible assistant messages. For a synthetic 2,140-message alternating chat, 1,070 assistant turns minus 15 kept turns produces 1,055 turns / 106 batches at 10 per batch.
- The old progress denominator did not reconcile `summarizedUpTo` with eligible turns. The new planner and worker share the same pointer-aware count, and progress logs the eligible count, overflow, batch size, and planned batch sizes.
- Added a safety guard: if `summarizedUpTo` claims coverage but there are no saved summary snippets, Force Summarize stops without hiding or changing messages and explains the inconsistent metadata. Exact device cause remains unconfirmed until its chat metadata is inspected.
- Added a conservative 30,000-token estimated input ceiling (ASCII at 3 chars/token, non-ASCII at least one token/code point) across passage, memory context, and prompts. Multi-turn batches shrink until under the ceiling; if one turn plus context still exceeds it, the provider request is not sent. The displayed total is recalculated when token-based splitting increases the number of batches.
- Live device metadata and provider-payload verification remain open.


## Agreed next investigation — Memory drawer freeze

- [x] Trace all work performed before and during opening the nested Memory drawer, including updateUI(), updateSnippetBrowser(), and recursive snippet lineage rendering.
- [x] Avoid building the full snippet browser while its drawer is closed; render or refresh it only when the user opens Memory or explicitly refreshes it.
- [x] Make archived snippet source trees lazy so collapsed lineage does not create a large DOM tree up front.
- [x] Ensure reopening the drawer after chat changes or snippet edits displays current data without stale references; the drawer is marked dirty by routine UI updates and refreshed on opening.
- [x] Add regression tests proving hidden Memory content is not rendered during routine updateUI() calls and lineage descendants are not eagerly expanded.
- [ ] Keep all saved snippets, archives, and chat metadata unchanged; this is a UI-only performance fix.


### Memory drawer freeze — implementation notes

- `updateUI()` now defers Snippet Browser DOM generation while the nested Memory drawer is closed and marks the browser dirty. Opening Memory renders the current chat's browser once.
- Archived lineage renders one level only when each individual source-tree disclosure is expanded, avoiding eager recursive DOM creation.
- No chat metadata, active snippets, archive records, or saved settings are modified by this UI-only change.
- Automated regression tests cover the deferred rendering contract and lazy lineage expansion. Live Android/SillyTavern validation remains pending.


## Investigation — large-chat load lag with no Mnemos memories (2026-12-25)

- [ ] Reproduce and profile chat-open lifecycle with a multi-thousand-message chat whose Mnemos store is empty; compare with original SummaryCeption under the same chat.
- [x] `updateInjection()` now assembles the summary block first and exits before `memoryPlacedInMessage()` / `memoryMacroInChat()` when there are no saved snippets. If a prior injection exists, it is explicitly cleared. Populated stores still use the original macro / after-pinned placement path.
- [x] `updateUI()` now reads the maintained per-chat `ghostedIndices` metadata count instead of filtering every message on each refresh. Existing ghosting, unghosting, import, branch-remap, and reset paths continue to maintain that metadata.
- [x] Added regression checks for the empty-store injection fast path and for the populated-memory interceptor path (`memoryPlacedInMessage`, `assembleSummaryBlock`, and `fillMemoryMacro` remain wired).
- [ ] Profile the remaining delayed chat-change reconciliation and `refreshPinButtons()` work.
- [x] Removed full-history Next Turn Summary Input preview generation from routine `updateUI()` calls. The existing Refresh button remains the explicit on-demand trigger; the preview calculation itself is unchanged.
- [ ] Validate on Android/SillyTavern with a large empty-memory chat and compare against SummaryCeption before calling the lag fixed.

### Follow-up — Memory dropdown still stutters (2026-12-25)

- `updateUI()` was still calling `updatePassagePreview()` unconditionally. That calls `planNextBatch()`, which enumerates assistant turns across the entire open chat and builds/transforms the next passage. This work was happening during routine UI refreshes even when the user had not requested the preview.
- Removed that automatic call. The existing “Next Turn Summary Input” Refresh button still computes the same preview on demand.
- Added a regression test that routine `updateUI()` cannot call `updatePassagePreview()` and that the explicit Refresh button remains wired.


## Work log — Connection Profile client-side error diagnosis

- User clarified that the 429 log was from an earlier run. The later Force Summarize attempt emitted no outgoing request after local Gemma tokenizer initialization, indicating a client-side failure before Google was contacted.
- Inspected SillyTavern tag 1.20.1 `public/scripts/extensions/shared.js`: `sendRequest(profileId, prompt, maxTokens, custom, overridePayload)` places `includePreset`/`includeInstruct` in the fourth argument and applies provider overrides from the fifth. ST wraps most processing errors as a generic `API request failed` and preserves the actionable exception in `Error.cause`.
- Mnemos now unwraps that cause chain, classifies the underlying error, and includes its credential-redacted message in the failure notification. `max_tokens` is no longer duplicated in `overridePayload`; the positional `maxTokens` argument is authoritative.
- Automated regression coverage added for the ST 1.20.1 call shape and cause-chain diagnostics. Live device validation is still required; no claim is made that the user's exact Gemini client-side failure is already resolved.


## Agreed next fix — enforce catch-up input ceiling using actual text

- [x] Fix the token estimator call: pass the actual concatenated passage, prior context, system prompt, and user prompt—not the numeric character count. The previous call coerced the character count to a short digit string, bypassing the 30,000-token guard.
- [x] Add regression coverage proving a 300,000-character request is estimated above the safety ceiling and the runtime passes actual summarizer text to the estimator.
- [ ] Validate on the user's Gemini 3.5 Flash Lite chat that oversized catch-up work is split/reduced before provider submission, with no loss or advancement of source coverage on failed batches.
- [ ] Reassess catch-up pacing against provider input-tokens-per-minute limits; per-request size and aggregate per-minute quota are separate constraints.


## Agreed follow-up — retry Google quota failures inside Connection Profile causes

- [x] Inspect nested \`Error.cause\` chains (bounded and cycle-safe) when classifying Connection Profile failures.
- [x] Classify nested \`429\`, \`Quota exceeded\`, and \`RESOURCE_EXHAUSTED\` provider errors as retryable rate limits.
- [x] Extract Google \`Please retry in ...s\` delays from nested causes and use the existing retry wait/backoff path.
- [x] Add regression tests for nested cause chains, quota classification, and fractional retry delays.
- [ ] Verify PR #10 CI passes with both the token-estimation and nested quota-retry regressions, then merge the complete change into \`main\`.
- [ ] Live-test Gemini 3.5 Flash Lite catch-up and confirm retry timing and safe batch retention on-device.


## Work log — sequential catch-up batch isolation

- Verified `buildFullContext(0)` reads only saved snippet text from `store.layers`; it does not traverse the raw chat array.
- Changed both normal and catch-up summarization to pass summary-only context directly, without appending raw pinned chat messages.
- Changed assistant-turn discovery to collect indices only. Live-turn filtering never reads text at or beyond the saved `summarizedUpTo` pointer; macro-pinned behavior is retained for already-covered messages.
- The catch-up worker builds/estimates/sends only the oldest batch's bounded passage. The loop awaits the worker's provider response, summary save, coverage update, ghosting, and persistence before starting the next iteration.
- Added regression tests for the above contracts. GitHub Actions PR run #172 passed: 52 tests, 0 failures; runtime syntax checks for `index.js`, `connectionutil.js`, and `runtime-helpers.mjs` passed.
- Live validation on the user's large SillyTavern chat remains pending; no real-device result is claimed.


## Work log — three-section summarizer context and recent raw history

- Added the Recent Raw History Window setting under Summarization Pacing (default 1 completed batch; 0 disables; selectable up to 5).
- Chat metadata retains a bounded tail of completed source ranges. A range is recorded only after the summarizer returns a non-empty result; catch-up persists the summary, coverage pointer, and range before the next batch is allowed to run.
- Each summarizer request now separates older saved summaries, raw messages from the selected completed preceding batch window, and the active passage. Any saved snippet whose source span overlaps the raw window is omitted from long-term context, preventing the previous batch from appearing twice as both raw dialogue and summary.
- The request budget includes recent raw history. If the request exceeds 30,000 estimated tokens, the oldest raw-history batch is dropped first; only then is the active multi-turn batch reduced. An oversized one-turn request is not sent.
- Regression coverage added for range selection, overlap exclusion, setting defaults/UI, three-section prompt labels, and sequential persistence. CI verification pending.


- Follow-up hardening: recent batch ranges are remapped on message deletion and clipped on branch repair. Raw-history rendering includes pinned source messages and bypasses outgoing regex rewrites, while retaining speaker labels and internal memory-marker stripping.
- Completed batch ranges are persisted only after the summary/coverage and ghosting metadata have been saved. If the range metadata save fails, the in-memory range list is restored so that batch cannot be reused as history.
- Final implementation CI: GitHub Actions run #206 passed 56/56 tests and all three runtime syntax checks.


- Further prompt hardening: legacy and custom user prompts receive the same explicit three-section boundary instructions; those instructions are included in the 30,000-token estimate.
- When a promoted summary overlaps recent raw history, Mnemos recursively uses its archived child summaries and retains only non-overlapping older children. This preserves older context without presenting the recent batch twice.
- Recent history is included as source text without outgoing regex rewrites and includes pinned messages as continuity context. Chat-index reconciliation keeps only complete contiguous ranges; deleted, inserted-through, or branch-truncated batch ranges are discarded rather than widened over messages that were not part of the completed batch.
- Final CI on dev commit 7c1f6bfb9ba34fa5815bd58c59b3c44eb39b6042: GitHub Actions run #233 passed all three runtime syntax checks and 57/57 Node tests.


## Work log — surgical revert of Recent Raw History (2026-12-25)

- Removed the configurable Recent Raw History Window, its UI binding, and the three-section prompt split from the default, built-in preset, legacy, and custom prompt paths.
- Restored summary-only context followed by the current passage; no preceding raw chat messages are assembled for summarizer requests.
- Preserved strict sequential catch-up, metadata-only future-turn discovery, completed-batch persistence ordering, failed-batch isolation, the 30,000-token input ceiling, and conservative source-range remapping safeguards.
- Replaced raw-history-specific tests with regression checks for the two-section prompt and summary-only context; retained coverage for completed-range persistence/remapping.
- GitHub Actions PR run #246 passed: `node --check` for `index.js`, `connectionutil.js`, and `runtime-helpers.mjs`; `node --test tests/*.test.mjs` passed 54/54 (0 failures). PR #13 merged into `dev` as `5b9757338137e9e646c201be201f04455e7e4148`. Main-targeted PR #14 CI run #249 passed all three runtime syntax checks and 54/54 Node tests; PR #14 merged into `main` as `3f26556e6d9f9d10a1bfbb952430ab1979b93d9b`. `dev` was fast-forwarded to the same merge commit.


## Agreed fix — catch-up dialog clipped on mobile screens (2026-12-25)

- [x] Make the catch-up choice dialog fit within the visible mobile viewport, including device safe areas and browser dynamic viewport sizing.
- [x] Keep all choices reachable by allowing the dialog itself to scroll when its content exceeds the available height; preserve centered desktop presentation.
- [x] Add regression tests for viewport bounds, internal scrolling, and safe-area padding; full CI passed before merging.
- [ ] Verify on the user's Android/SillyTavern screen that the first, middle, and final choices are visible/reachable without changing summarization behavior or chat data.

- Merged PR #16 into `main` as `d3e111fb878f1871118a01ed00f323e5a075212d`; GitHub Actions run #51778668358 passed all runtime syntax checks and the complete Node test suite, including the new mobile dialog regression test. Real-device confirmation remains pending.

## Agreed change — replace Gemini No-Think with Gemini BLOCK_NONE

- [x] Removed the Gemini No-Think / `thinkingBudget: 0` mode and quick-apply control; retained the independent Reasoning: None option.
- [x] Added a separate Gemini safety mode with a one-click `Gemini BLOCK_NONE` action that sends `BLOCK_NONE` for all four configurable Gemini safety categories.
- [x] Kept safety mode independent of reasoning mode and preserved existing user settings; legacy `gemini-no-think` values now fall back to Auto and never emit `thinkingBudget`.
- [x] Updated settings copy and added regression tests for the complete safety payload, independent reasoning configuration, and absence of the old thinkingBudget behavior.
- [x] GitHub Actions PR run #274 passed all three runtime syntax checks and 58/58 Node tests. PR #17 is ready for final CI confirmation after this checklist update; merge to `main` remains pending.

## Agreed follow-up — Gemini safety threshold modes

- [x] Add a three-state Gemini safety selector: Auto (omit explicit safety overrides), BLOCK_NONE (disable automated blocking while retaining safety ratings), and OFF (disable configurable filters and omit safety-rating metadata).
- [x] Apply the selected threshold to exactly the four active configurable categories: HARASSMENT, HATE_SPEECH, SEXUALLY_EXPLICIT, and DANGEROUS_CONTENT. Do not send deprecated CIVIC_INTEGRITY.
- [x] Keep the safety selector independent of Reasoning: None; do not restore the removed Gemini No-Think behavior without a separate explicit decision and endpoint-specific implementation.
- [x] Update settings descriptions and quick actions for both BLOCK_NONE and OFF; add regression coverage for all three modes, category names, independence, and legacy setting fallback.
- [ ] Verify the SillyTavern Connection Profile provider's actual Gemini request shape and perform a live request where credentials/model access are available; automated payload tests alone do not prove endpoint acceptance.

Implementation note: source review found the original Gemini BLOCK_NONE quick-action handler did not copy `profileGeminiSafetyMode` back into saved settings or update the selector, so the button could appear to work without changing the outgoing payload. The handler now persists and reflects both safety quick actions. Regression coverage checks this wiring. CI pending; live provider acceptance remains unverified.


## Work log — 2026-12-25: catch-up request ceiling

- Agreed to raise the per-request estimated input ceiling from 30,000 to 100,000 tokens because each summarizer request includes all saved summary context as well as the current passage and Mnemos prompts.
- Keep provider input-tokens-per-minute quota handling separate; this change does not bypass, disable, or redefine provider rate limits.
- Implementation and regression/CI verification are tracked in the dedicated change section above.
