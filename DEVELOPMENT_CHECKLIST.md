## Provider-driven catch-up sizing — no Mnemos-wide token ceiling

- [x] Removed the fixed 100,000-token preflight ceiling from both normal summarization and catch-up. Mnemos no longer refuses a request based on its own approximate token estimate.
- [x] Retained adaptive assistant-turn batching. When a provider explicitly rejects a request for context-window/prompt-size reasons, catch-up reduces the batch and retries.
- [x] If a single assistant turn spans multiple raw messages, split only at raw-message boundaries and persist each successful prefix before replanning the suffix.
- [x] Never discard or truncate saved summaries to fit. If the saved context plus a single-message passage still exceeds the provider's limit, stop safely and explain that a larger-context model or deliberate context reduction is needed.
- [x] Keep quota/rate-limit failures separate from context-window failures; existing retry/backoff and provider token-per-minute protections remain unchanged.
- [x] Regression suite and CI passed on PR #21 (run 51788769112); merged into `dev`. Promotion PR #22 merged into `main` after CI passed (run 51789079734).
- [ ] Validate against at least one smaller-context and one larger-context provider using disposable chat copies; verify failed requests never advance coverage or ghost messages.

