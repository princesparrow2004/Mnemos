import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
    buildOpenAIEndpoint,
    classifyConnectionError,
    estimateInputTokens,
    extractRetryAfterMs,
    planCatchupBatches,
    redactCredentials,
    textTokenCacheKey,
    waitForRetry,
} from '../runtime-helpers.mjs';

test('OpenAI endpoint builder preserves custom base paths and existing completion paths', () => {
    assert.equal(buildOpenAIEndpoint('https://api.example.com'), 'https://api.example.com/v1/chat/completions');
    assert.equal(buildOpenAIEndpoint('https://host.example/proxy/llm/v1/'), 'https://host.example/proxy/llm/v1/chat/completions');
    assert.equal(buildOpenAIEndpoint('https://host.example/custom/chat/completions?x=1'), 'https://host.example/custom/chat/completions?x=1');
    assert.equal(buildOpenAIEndpoint('http://localhost:1234/v1'), 'http://localhost:1234/v1/chat/completions');
    assert.throws(() => buildOpenAIEndpoint('file:///etc/passwd'), /HTTP or HTTPS/);
    assert.throws(() => buildOpenAIEndpoint('not a url'), /valid.*URL/);
});

test('connection error classification uses structured status and code, not misleading prose', () => {
    assert.deepEqual(classifyConnectionError({ status: 401, message: 'temporary network issue' }), { status: 401, kind: 'auth', retryable: false });
    assert.equal(classifyConnectionError({ response: { status: 429 } }).retryable, true);
    assert.equal(classifyConnectionError({ statusCode: 503 }).retryable, true);
    assert.equal(classifyConnectionError({ status: 404, message: 'server overloaded' }).kind, 'not_found');
    assert.equal(classifyConnectionError({ status: 400, message: 'timeout' }).retryable, false);
    assert.equal(classifyConnectionError({ code: 'ECONNRESET' }).retryable, true);
});

test('credential redaction removes configured secrets, bearer tokens, URL credentials and query secrets', () => {
    const input = 'key=explicit-secret Bearer abc.def https://user:pass@example.test/x?api_key=xyz';
    const safe = redactCredentials(input, ['explicit-secret']);
    for (const secret of ['explicit-secret', 'abc.def', 'user:pass', 'xyz']) assert.equal(safe.includes(secret), false);
    assert.match(safe, /\[REDACTED\]/);
});

test('retry wait removes its abort listener after timer resolution and abort', async () => {
    const controller = new AbortController();
    const added = [];
    const removed = [];
    const signal = {
        get aborted() { return controller.signal.aborted; },
        addEventListener(type, fn, options) { added.push({ type, fn, options }); controller.signal.addEventListener(type, fn, options); },
        removeEventListener(type, fn) { removed.push({ type, fn }); controller.signal.removeEventListener(type, fn); },
    };
    await waitForRetry(0, signal);
    assert.equal(added.length, 1);
    assert.equal(removed.length, 1);
    assert.equal(added[0].fn, removed[0].fn);

    const second = new AbortController();
    const secondRemoved = [];
    const secondSignal = {
        get aborted() { return second.signal.aborted; },
        addEventListener(type, fn, options) { second.signal.addEventListener(type, fn, options); this.listener = fn; },
        removeEventListener(type, fn) { secondRemoved.push(fn); second.signal.removeEventListener(type, fn); },
    };
    const waiting = waitForRetry(10000, secondSignal);
    second.abort();
    await waiting;
    assert.deepEqual(secondRemoved, [secondSignal.listener]);
});

test('text token cache identity changes with tokenizer and model', () => {
    const base = textTokenCacheKey('same text', 'tok-a', 'model-a');
    assert.notEqual(base, textTokenCacheKey('same text', 'tok-b', 'model-a'));
    assert.notEqual(base, textTokenCacheKey('same text', 'tok-a', 'model-b'));
    assert.equal(base, textTokenCacheKey('same text', 'tok-a', 'model-a'));
});

test('runtime wires safe retry, token identity and version source; manifest version matches', async () => {
    const [runtime, manifestText, version] = await Promise.all([
        readFile(new URL('../index.js', import.meta.url), 'utf8'),
        readFile(new URL('../manifest.json', import.meta.url), 'utf8'),
        readFile(new URL('../version.mjs', import.meta.url), 'utf8'),
    ]);
    const manifest = JSON.parse(manifestText);
    const versionValue = version.match(/MNEMOS_VERSION = '([^']+)'/)?.[1];
    assert.equal(versionValue, manifest.version);
    assert.match(runtime, /await waitForRetry\(delay, signal\)/);
    assert.match(runtime, /return classifyConnectionError\(error\)\.retryable/);
    assert.match(runtime, /textTokenCacheKey\(str, tokenizerIdentity, modelIdentity\)/);
    assert.match(runtime, /MNEMOS_VERSION/);
});

test('connection runtime uses hardened URL builder and does not surface provider error bodies', async () => {
    const source = await readFile(new URL('../connectionutil.js', import.meta.url), 'utf8');
    assert.match(source, /buildOpenAIEndpoint\(url\)/);
    assert.match(source, /classifyConnectionError\(rootError\)/);
    assert.match(source, /redactCredentials\(proxyError\.message\)/);
    assert.match(source, /redactCredentials\(directError\.message\)/);
    assert.match(source, /redactCredentials\(error\?\.message \|\| error\)/);
    assert.doesNotMatch(source, /request failed \(\$\{response\.status\}\): \$\{errorText\}/);
    assert.doesNotMatch(source, /Original error: \$\{msg\}/);
});

import {
    applyProfileQuickMode,
    assembleSummaryBlock,
    buildProfileGenerationConfig,
    canRunAutomaticSummarization,
    createAsyncWorkGuard,
    estimateContextOverflow,
    replaceMemoryMacros,
    resolveInjectionPlacement,
    collectNonOverlappingSummaryText,
    selectRecentBatchRanges,
    snippetOverlapsRanges,
} from '../runtime-helpers.mjs';

test('summary assembly is deterministic and appending preserves the prior serialized prefix', () => {
    const template = '<memory>\n{{summary}}\n</memory>';
    const first = assembleSummaryBlock([{ text: 'Earlier event' }, { text: 'Second event' }], template);
    const appended = assembleSummaryBlock([{ text: 'Earlier event' }, { text: 'Second event' }, { text: 'New event' }], template);
    assert.equal(assembleSummaryBlock([{ text: 'Earlier event' }, { text: 'Second event' }], template), first);
    assert.ok(appended.startsWith(first.slice(0, first.indexOf('\n</memory>'))));
    assert.ok(appended.includes('  3. New event'));
    assert.equal(assembleSummaryBlock([], template), '');
});

test('summary merge changes only the replaced summary segment while retaining earlier prefix', () => {
    const template = 'HEADER\n{{summary}}\nFOOTER';
    const before = assembleSummaryBlock(['A', 'B', 'C'], template);
    const after = assembleSummaryBlock(['A', 'B+C merged'], template);
    assert.ok(after.startsWith('HEADER\n  1. A\n'));
    assert.ok(before.startsWith('HEADER\n  1. A\n'));
    assert.ok(after.endsWith('\nFOOTER'));
    assert.ok(after.includes('2. B+C merged'));
});

test('injection placement resolves role, scan and depth without moving chat-top injection', () => {
    const positions = { after_main: 0, in_chat: 1, chat_top: 1, before_main: 2 };
    const roles = { system: 0, user: 1, assistant: 2 };
    const defaults = { injectionPosition: 'chat_top', injectionDepth: 12, injectionRole: 'user' };
    assert.deepEqual(resolveInjectionPlacement(
        { injectionPosition: 'chat_top', injectionDepth: 4, injectionRole: 'system', injectionScan: true },
        positions, roles, defaults, { topDepth: 10000, maxDepth: 100 }
    ), { position: 1, depth: 10000, role: 0, scan: true });
    assert.deepEqual(resolveInjectionPlacement(
        { injectionPosition: 'in_chat', injectionDepth: 999, injectionRole: 'assistant' },
        positions, roles, defaults, { topDepth: 10000, maxDepth: 100 }
    ), { position: 1, depth: 100, role: 2, scan: false });
});

test('macro insertion fills only the first marker and removes duplicates and legacy aliases', () => {
    const original = [
        { mes: 'Before {{mnemos}} after', name: 'User' },
        { mes: '{{summaryception}}', name: 'Assistant' },
        { mes: 'Keep this message', name: 'User' },
    ];
    const output = replaceMemoryMacros(original, 'MEMORY BLOCK');
    assert.deepEqual(output, [
        { mes: 'Before MEMORY BLOCK after', name: 'User' },
        { mes: 'Keep this message', name: 'User' },
    ]);
    assert.equal(original.length, 3, 'input prompt array is not mutated');
    assert.equal(replaceMemoryMacros([{ mes: '{{mnemos}}' }], '').length, 0);
});

test('async work guard invalidates callbacks on chat switch, disable and re-enable', () => {
    let chatId = 'chat-A';
    let enabled = true;
    const guard = createAsyncWorkGuard({ getChatId: () => chatId, isEnabled: () => enabled });
    const first = guard.capture();
    assert.equal(guard.isCurrent(first), true);
    chatId = 'chat-B';
    assert.equal(guard.isCurrent(first), false);
    const second = guard.capture();
    enabled = false;
    assert.equal(guard.isCurrent(second), false);
    enabled = true;
    guard.invalidate();
    assert.equal(guard.isCurrent(second), false);
    const third = guard.capture();
    assert.equal(guard.isCurrent(third), true);
});

test('runtime wires prompt helpers and guards delayed callbacks with rejection handling', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.match(source, /formatSummaryBlock\(orderedActiveSnippets\(store\), s\.injectionTemplate\)/);
    assert.match(source, /resolveInjectionPlacement\(s, INJECTION_POSITIONS/);
    assert.match(source, /replaceMemoryMacros\(promptChat, block\)/);
    assert.match(source, /createAsyncWorkGuard\(/);
    assert.match(source, /resummarizeStaleSnippets\(token\)/);
    assert.match(source, /Scheduled summarization failed:/);
    assert.match(source, /Delayed deletion repair failed:/);
    assert.match(source, /pacingStatus\(\)\.then\(t => \{/);
    assert.match(source, /if \(!asyncWorkGuard\.isCurrent\(token\)\) return;/);
});


test('Cache Maximizer fallback triggers when prompt measurement is missing or stale', () => {
    const missingMeasurement = estimateContextOverflow({
        chatTokens: 8000, budget: 10000, nextUserTokens: 100,
    });
    assert.equal(missingMeasurement.estimated, true);
    assert.equal(missingMeasurement.willOverflow, true);
    assert.equal(missingMeasurement.last, 8000);

    const belowThreshold = estimateContextOverflow({
        chatTokens: 6000, budget: 10000, nextUserTokens: 100,
    });
    assert.equal(belowThreshold.willOverflow, false);

    const zeroBudget = estimateContextOverflow({
        chatTokens: 500, budget: 0, nextUserTokens: 50,
    });
    assert.equal(zeroBudget.willOverflow, true);
});

test('automatic summarization pause gate blocks while paused and resumes when unpaused', () => {
    assert.equal(canRunAutomaticSummarization({ enabled: true, paused: false, isSummarizing: false }), true);
    assert.equal(canRunAutomaticSummarization({ enabled: true, paused: true, isSummarizing: false }), false);
    assert.equal(canRunAutomaticSummarization({ enabled: false, paused: false, isSummarizing: false }), false);
    assert.equal(canRunAutomaticSummarization({ enabled: true, paused: false, isSummarizing: true }), false);
});

test('runtime uses the missing/stale prompt-measure fallback and schedules a check on resume', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.match(source, /estimateContextOverflow\(/);
    assert.match(source, /const usableMeasurement = m && m\.chatId === currentChatId\(\) && !m\.stale/);
    assert.match(source, /canRunAutomaticSummarization\(\{ enabled: s\.enabled, paused: s\.pauseSummarization, isSummarizing \}\)/);
    assert.match(source, /Summarization resumed\. Checking the current chat for pending turns\.[\s\S]*?scheduleSummarization\(\)/);
    assert.match(source, /eventSource\.on\(event_types\.MESSAGE_RECEIVED, onMessageReceived\)/);
});


test('Connection Profile generation parameters override preset sampling but not profile routing', () => {
    const result = buildProfileGenerationConfig({
        profileGenerationParamsEnabled: true,
        profileTemperature: 0.2,
        profileMaxTokens: 600,
        profileTopP: 1,
        profileFrequencyPenalty: 0,
        profilePresencePenalty: 0,
        profileReasoningMode: 'auto',
    });
    assert.equal(result.maxTokens, 600);
    assert.deepEqual(result.overridePayload, {
        temperature: 0.2,
        top_p: 1,
        frequency_penalty: 0,
        presence_penalty: 0,
        reasoning_effort: '',
    });
    for (const field of ['model', 'chat_completion_source', 'custom_url', 'secret_id', 'api_server', 'api_type']) {
        assert.equal(Object.hasOwn(result.overridePayload, field), false, field + ' must remain profile-owned');
    }
});

test('Connection Profile generation toggle enables dedicated settings and restores legacy behavior when disabled', () => {
    const enabled = buildProfileGenerationConfig({
        profileGenerationParamsEnabled: true,
        profileMaxTokens: 600,
        profileTemperature: 0.2,
    });
    assert.equal(enabled.maxTokens, 600);
    assert.equal(enabled.overridePayload.temperature, 0.2);

    const disabled = buildProfileGenerationConfig({
        profileGenerationParamsEnabled: false,
        summarizerResponseLength: 1200,
        profileMaxTokens: 600,
        profileTemperature: 0.2,
    });
    assert.equal(disabled.maxTokens, 1200);
    assert.deepEqual(disabled.overridePayload, {});

    assert.equal(buildProfileGenerationConfig({ profileGenerationParamsEnabled: false }).maxTokens, 4096);
});

test('Gemini No-Think quick apply sets thinkingBudget to zero', () => {
    const next = applyProfileQuickMode({ profileReasoningMode: 'high' }, 'gemini-no-think');
    assert.equal(next.profileReasoningMode, 'gemini-no-think');
    const { overridePayload } = buildProfileGenerationConfig({
        profileGenerationParamsEnabled: true,
        profileReasoningMode: next.profileReasoningMode,
    });
    assert.equal(overridePayload.thinkingBudget, 0);
    assert.equal(Object.hasOwn(overridePayload, 'reasoning_effort'), false);
});

test('Reasoning None quick apply sends reasoning_effort none', () => {
    const next = applyProfileQuickMode({ profileReasoningMode: 'high' }, 'reasoning-none');
    assert.equal(next.profileReasoningMode, 'none');
    const { overridePayload } = buildProfileGenerationConfig({
        profileGenerationParamsEnabled: true,
        profileReasoningMode: next.profileReasoningMode,
    });
    assert.equal(overridePayload.reasoning_effort, 'none');
    assert.equal(Object.hasOwn(overridePayload, 'thinkingBudget'), false);
});

test('Connection Profile request excludes all SillyTavern preset and instruct prompts', async () => {
    const [connection, runtime, settings] = await Promise.all([
        readFile(new URL('../connectionutil.js', import.meta.url), 'utf8'),
        readFile(new URL('../index.js', import.meta.url), 'utf8'),
        readFile(new URL('../settings.html', import.meta.url), 'utf8'),
    ]);
    assert.match(connection, /buildProfileGenerationConfig\(settings\)/);
    assert.match(connection, /includePreset: false, includeInstruct: false/);
    assert.doesNotMatch(connection, /includePreset: true|includeInstruct: true/);
    assert.ok(connection.includes("const messages = ["));
    assert.ok(connection.includes("{ role: 'system', content: systemPrompt }"));
    assert.ok(connection.includes("{ role: 'user', content: userPrompt }"));
    assert.match(connection, /service\.sendRequest\([\s\S]*?overridePayload/);
    assert.match(runtime, /profileGenerationParamsEnabled: true/);
    assert.match(runtime, /applyProfileQuickMode\(s\(\), mode\)/);
    assert.match(runtime, /updateProfileGenerationUI\(\)/);
    for (const id of [
        'mnemos_profile_generation_enabled',
        'mnemos_profile_temperature',
        'mnemos_profile_max_tokens',
        'mnemos_profile_top_p',
        'mnemos_profile_frequency_penalty',
        'mnemos_profile_presence_penalty',
        'mnemos_profile_reasoning_mode',
        'mnemos_profile_gemini_no_think',
        'mnemos_profile_reasoning_none',
    ]) {
        assert.ok(settings.includes('id="' + id + '"'), 'missing settings control: ' + id);
    }
    assert.match(settings, /Connection Profile for provider, endpoint, API key, and model routing only/);
    assert.match(settings, /SillyTavern preset prompts and instruct templates are excluded/);
    assert.match(settings, /only its provider, URL, API key, and model/);
    assert.doesNotMatch(settings, /profile's prompt formatting and instruct template remain active/i);
    assert.doesNotMatch(settings, /profile still supplies[^<]*prompt formatting/i);
});


test('wrapped Gemini quota errors recover 429 status and retry delay', () => {
    const wrapped = new Error('Google AI Studio API returned error: 429 Too Many Requests\\nRESOURCE_EXHAUSTED\\nPlease retry in 38.34363369s.');
    assert.deepEqual(classifyConnectionError(wrapped), { status: 429, kind: 'transient', retryable: true });
    assert.equal(Math.round(extractRetryAfterMs(wrapped)), 38344);
    const structured = new Error('quota exceeded');
    structured.code = 'RESOURCE_EXHAUSTED';
    assert.equal(classifyConnectionError(structured).status, 429);
    assert.equal(classifyConnectionError(structured).retryable, true);
});

test('wrapped provider errors without explicit status remain non-retryable', () => {
    assert.equal(classifyConnectionError(new Error('Connection Profile configuration is invalid')).retryable, false);
    assert.equal(classifyConnectionError(new Error('The word 429 appears in this unrelated description')).retryable, false);
});

test('catch-up stops after the first failed batch and leaves source coverage unchanged', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.match(source, /Catch-up paused after a failed batch[\s\S]*?No messages were marked summarized/);
    assert.match(source, /if \(lastSummarizerFailure\) \{[\s\S]*?break;/);
    assert.match(source, /store\.summarizedUpTo = Math\.max\(store\.summarizedUpTo, endIdx\)/);
});


test('catch-up plan counts assistant turns, not raw alternating chat messages', () => {
    const chat = Array.from({ length: 2140 }, (_, index) => ({
        index,
        is_user: index % 2 === 0,
        mes: 'message ' + index,
    }));
    const assistantTurns = chat
        .filter(message => !message.is_user)
        .map(message => ({ index: message.index, mes: message.mes }));
    const plan = planCatchupBatches({
        turns: assistantTurns,
        summarizedUpTo: -1,
        keepTurns: 15,
        turnsPerBatch: 10,
    });
    assert.equal(plan.eligibleCount, 1070);
    assert.equal(plan.overflow, 1055);
    assert.equal(plan.totalBatches, 106);
    assert.deepEqual(plan.batchSizes.slice(0, 3), [10, 10, 10]);
    assert.equal(plan.batchSizes.at(-1), 5);
    assert.equal(plan.batchSizes.reduce((sum, size) => sum + size, 0), 1055);
});

test('catch-up plan excludes already-covered assistant indices and clamps invalid batch sizes', () => {
    const turns = Array.from({ length: 30 }, (_, index) => ({ index: index * 2, mes: 'turn ' + index }));
    const plan = planCatchupBatches({ turns, summarizedUpTo: 19, keepTurns: 5, turnsPerBatch: 10 });
    assert.equal(plan.eligibleCount, 20);
    assert.equal(plan.overflow, 15);
    assert.equal(plan.totalBatches, 2);
    assert.deepEqual(plan.batchSizes, [10, 5]);
    assert.equal(planCatchupBatches({ turns, keepTurns: 0, turnsPerBatch: 0 }).batchSize, 1);
});

test('catch-up runtime plans and loop both use pointer-aware eligible-turn counts', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.match(source, /planCatchupBatches\(\{ turns: visibleTurns, summarizedUpTo: initialStore\.summarizedUpTo/);
    assert.match(source, /planCatchupBatches\(\{ turns: currentVisible, summarizedUpTo: getChatStore\(\)\.summarizedUpTo/);
    assert.match(source, /if \(currentPlan\.overflow <= 0\)/);
    assert.match(source, /return BATCH_EMPTY_SKIP;/);
});


test('inconsistent coverage without saved summaries stops without ghosting messages', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.match(source, /store\.summarizedUpTo >= 0 && countSnippets\(store\.layers\) === 0/);
    assert.match(source, /return BATCH_NO_ELIGIBLE;/);
    assert.match(source, /Catch-up stopped safely:[^']*no saved summary snippets exist/);
    assert.match(source, /Mnemos metadata marks messages through index/);
});


test('conservative input estimate catches oversized 100k-token passages', () => {
    assert.equal(estimateInputTokens('x'.repeat(300000), 3), 100000);
    assert.equal(estimateInputTokens('x'.repeat(90000), 3), 30000);
    assert.equal(estimateInputTokens('', 3), 0);
    assert.equal(estimateInputTokens('漢字', 3), 2);
});

test('catch-up enforces a 30k estimated input ceiling and reduces multi-turn batches', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.match(source, /maxBatchInputTokens:\s+30_000/);
    assert.match(source, /estimateInputTokens\(summarizerInput, 3\)/);
    assert.match(source, /if \(batch\.length > 1\)[\s\S]*?reducedSize = batch\.length - 1/);
    assert.match(source, /onBatchSizeReduced\(reducedSize\)/);
    assert.match(source, /totalBatches = Math\.max\(alreadyProcessed \+ 1, alreadyProcessed \+ Math\.ceil\(currentPlan\.overflow \/ reducedBatchSize\)\)/);
    assert.match(source, /one-turn passage plus its context is too large[\s\S]*?It was not sent/);
    assert.match(source, /result === BATCH_INPUT_TOO_LARGE/);
});


test('Memory drawer defers snippet browser rendering until the nested drawer opens', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.match(source, /if \(isMemoryDrawerOpen\(\)\)\s*\{\s*updateSnippetBrowser\(\);/);
    assert.match(source, /snippetBrowserDirty = true;/);
    assert.match(source, /\.sc-group > \.inline-drawer-toggle/);
    assert.match(source, /if \(isMemoryDrawerOpen\(\) && snippetBrowserDirty\)/);
});

test('snippet lineage descendants are rendered only after an individual source tree is expanded', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    const renderStart = source.indexOf('function renderSourceTree(store, sn, depth = 0)');
    const renderEnd = source.indexOf('function renderSourceTreeContents', renderStart);
    assert.ok(renderStart >= 0 && renderEnd > renderStart);
    const initialRenderer = source.slice(renderStart, renderEnd);
    assert.match(initialRenderer, /data-source-tree-id/);
    assert.doesNotMatch(initialRenderer, /renderSourceTree\(store, child/);
    assert.match(source, /\.sc-tree > summary/);
    assert.match(source, /renderSourceTreeContents\(store, source, depth\)/);
});


test('Connection Profile uses the SillyTavern 1.20.1 sendRequest argument contract and exposes wrapped client errors', async () => {
    const [connection, helpers] = await Promise.all([
        readFile(new URL('../connectionutil.js', import.meta.url), 'utf8'),
        readFile(new URL('../runtime-helpers.mjs', import.meta.url), 'utf8'),
    ]);
    assert.match(connection, /service\.sendRequest\([\s\S]*?profileId,[\s\S]*?messages,[\s\S]*?maxTokens,[\s\S]*?includePreset: false, includeInstruct: false[\s\S]*?overridePayload/);
    assert.match(connection, /function getUnderlyingError\(error\)/);
    assert.match(connection, /const rootError = getUnderlyingError\(error\)/);
    assert.match(connection, /redactCredentials\(rootError\?\.message/);
    assert.match(connection, /Connection Profile request failed[^\n]*\$\{detail\}/);
    assert.doesNotMatch(helpers, /presence_penalty: numberOr\(settings\.profilePresencePenalty, 0\.0\),\s*max_tokens:/);
    assert.match(connection, /maxTokens is the sole owner of max_tokens/);
});

test('SillyTavern wrapped Connection Profile errors retain their actionable cause text', async () => {
    const source = await readFile(new URL('../connectionutil.js', import.meta.url), 'utf8');
    assert.match(source, /SillyTavern 1\.20\.1 wraps most Connection Profile processing failures/);
    assert.match(source, /current = current\.cause/);
    assert.match(source, /const detail = redactCredentials\(rootError\?\.message/);
});


test('catch-up estimates actual summarizer text instead of the numeric character count', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.match(source, /let summarizerInput = \[[\s\S]*?contextStr,[\s\S]*?recentRawHistoryStr,[\s\S]*?storyTxt,[\s\S]*?summarizerSystemPrompt[\s\S]*?summarizerUserPrompt[\s\S]*?\]\.join\('\\n'\)/);
    assert.match(source, /estimateInputTokens\(summarizerInput, 3\)/);
    assert.doesNotMatch(source, /estimateInputTokens\(promptChars, 3\)/);
    // The previous bug estimated the digits in a numeric length (e.g. "300000"),
    // not the 300,000 characters represented by that length.
    assert.equal(estimateInputTokens('x'.repeat(300000), 3), 100000);
    assert.ok(estimateInputTokens('x'.repeat(300000), 3) > 30000);
});


test('nested Connection Profile causes classify Gemini quota exhaustion as retryable', () => {
    const provider = new Error('You exceeded your current quota. RESOURCE_EXHAUSTED: Generate content input tokens per minute limit exceeded.');
    provider.code = 'RESOURCE_EXHAUSTED';
    const adapter = new Error('Connection Profile request failed', { cause: provider });
    const outer = new Error('Summarizer rejected request', { cause: adapter });
    assert.deepEqual(classifyConnectionError(outer), { status: 429, kind: 'transient', retryable: true });
});

test('nested quota cause honors Google Please retry in seconds', () => {
    const provider = new Error('Quota exceeded. RESOURCE_EXHAUSTED. Please retry in 45.256512999s.');
    const adapter = new Error('Connection Profile request failed', { cause: provider });
    const outer = new Error('Summarizer rejected request', { cause: adapter });
    assert.equal(extractRetryAfterMs(outer), 45256.512999);
    assert.equal(classifyConnectionError(outer).retryable, true);
});

test('nested quota wording is retryable even without a structured status code', () => {
    const wrapped = new Error('Connection Profile request failed', {
        cause: new Error('Quota exceeded for metric: generate_content_input_token_count'),
    });
    assert.equal(classifyConnectionError(wrapped).retryable, true);
    assert.equal(classifyConnectionError(wrapped).status, 429);
});


test('catch-up turn discovery is metadata-only and does not read future message text', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    const start = source.indexOf('function getAssistantTurns(chat)');
    const end = source.indexOf('function getVisibleAssistantTurns(chat)', start);
    assert.ok(start >= 0 && end > start);
    const discovery = source.slice(start, end);
    assert.match(discovery, /turns\.push\(\{ index: i \}\)/);
    assert.doesNotMatch(discovery.replace(/\/\/.*$/gm, ''), /\.mes\b|\.name\b/);

    const liveStart = source.indexOf('function isLiveTurn(chat, idx)');
    const liveEnd = source.indexOf('function getAssistantTurns(chat)', liveStart);
    assert.ok(liveStart >= 0 && liveEnd > liveStart);
    const liveFilter = source.slice(liveStart, liveEnd);
    const liveCode = liveFilter.replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(liveCode, /\.mes\b|isPinned\(/);
    assert.match(liveCode, /idx <= summarizedUpTo && \(m\.extra\?\.sc_pinned === true \|\| hasMemoryMacro\(m\)\)/);

    const visibleStart = end;
    const visibleEnd = source.indexOf('\n}', visibleStart) + 2;
    const visibleDiscovery = source.slice(visibleStart, visibleEnd);
    assert.match(visibleDiscovery, /turns\.push\(\{ index: i \}\)/);
    assert.doesNotMatch(visibleDiscovery, /\.mes\b|\.name\b/);
});

test('summarizer context contains saved summaries only, not raw chat or pinned messages', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    const start = source.indexOf('function buildFullContext(downToLayer = 0, excludedRanges = [])');
    const end = source.indexOf('// ─── Prompt Toggle Management', start);
    assert.ok(start >= 0 && end > start);
    const builder = source.slice(start, end);
    assert.match(builder, /store\.layers/);
    assert.match(builder, /collectNonOverlappingSummaryText\(sn, store\.archive, excludedRanges, seen\)/);
    assert.doesNotMatch(builder, /SillyTavern\.getContext|chat\[|buildPassageFromRange/);
    assert.match(source, /function buildFullContext\(downToLayer = 0, excludedRanges = \[\]\)/);
    assert.match(source, /collectNonOverlappingSummaryText\(sn, store\.archive, excludedRanges, seen\)/);
    assert.doesNotMatch(source, /const contextStr = withPinnedContext\(buildFullContext\(0\)/);
});

test('catch-up awaits and persists one bounded batch before discovering the next batch text', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    const workerStart = source.indexOf('async function summarizeOneBatchFromTurns(');
    const workerEnd = source.indexOf('// ─── Core: Catchup Processing', workerStart);
    assert.ok(workerStart >= 0 && workerEnd > workerStart);
    const worker = source.slice(workerStart, workerEnd);
    assert.match(worker, /buildPassageFromRange\(chat, passageStart, endIdx\)/);
    assert.match(worker, /let summarizerInput = \[[\s\S]*?contextStr,[\s\S]*?recentRawHistoryStr,[\s\S]*?storyTxt,[\s\S]*?\]\.join\(/);
    assert.ok(worker.includes(".join('\\n')"));
    assert.match(worker, /await callSummarizer\(storyTxt, contextStr, '', recentRawHistoryStr\)/);
    const snippetPush = worker.indexOf('store.layers[0].push');
    const firstPersistAfterPush = worker.indexOf('await saveChatStore()', snippetPush);
    const completedRangeCommit = worker.indexOf('await recordCompletedBatchRange(store, passageStart, endIdx)');
    assert.ok(worker.indexOf("await callSummarizer(storyTxt, contextStr, '', recentRawHistoryStr)") < snippetPush);
    assert.ok(snippetPush >= 0 && firstPersistAfterPush > snippetPush);
    assert.ok(completedRangeCommit > worker.lastIndexOf('await saveChatStore()'));
    assert.ok(completedRangeCommit > worker.indexOf('if (!summary)'));
    assert.match(worker, /if \(!summary\)[\s\S]*?return false/);
    assert.match(worker, /await recordCompletedBatchRange\(store, passageStart, endIdx\)/);
    assert.ok(snippetPush >= 0 && firstPersistAfterPush > snippetPush);
    assert.match(worker, /await saveChatStore\(\);[\s\S]*?await ghostMessagesUpTo\(endIdx, passageStart\)[\s\S]*?await saveChatStore\(\);[\s\S]*?return true/);

    const loopStart = source.indexOf('async function runCatchup(');
    const loopEnd = source.indexOf('// ─── Catch-Up Dialog', loopStart);
    assert.ok(loopStart >= 0 && loopEnd > loopStart);
    const loop = source.slice(loopStart, loopEnd);
    assert.match(loop, /const allAssistantTurns = getAssistantTurns\(chat\)/);
    assert.match(loop, /await summarizeOneBatchFromTurns\(currentVisible/);
    assert.ok(loop.indexOf('await summarizeOneBatchFromTurns(currentVisible') > loop.indexOf('const allAssistantTurns = getAssistantTurns(chat)'));
});


test('recent raw history selects only the newest committed batches strictly before the active passage', () => {
    const completed = [[0, 8], [9, 17], [18, 26], [27, 35]];
    assert.deepEqual(selectRecentBatchRanges(completed, 36, 1), [[27, 35]]);
    assert.deepEqual(selectRecentBatchRanges(completed, 36, 2), [[18, 26], [27, 35]]);
    assert.deepEqual(selectRecentBatchRanges(completed, 36, 0), []);
    assert.deepEqual(selectRecentBatchRanges(completed, 27, 5), [[0, 8], [9, 17], [18, 26]]);
    assert.deepEqual(selectRecentBatchRanges([...completed, [36, 44]], 36, 99), completed);
    const sixCompleted = [[0, 5], [6, 11], [12, 17], [18, 23], [24, 29], [30, 35]];
    assert.deepEqual(selectRecentBatchRanges(sixCompleted, 36, 99), sixCompleted.slice(-5));
});

test('long-term summaries overlapping the recent raw window are excluded', () => {
    const recent = [[20, 29]];
    assert.equal(snippetOverlapsRanges({ span: [0, 19] }, recent), false);
    assert.equal(snippetOverlapsRanges({ turnRange: [20, 29] }, recent), true);
    assert.equal(snippetOverlapsRanges({ span: [0, 35] }, recent), true);
    assert.equal(snippetOverlapsRanges({ span: [30, 40] }, recent), false);
    assert.equal(snippetOverlapsRanges({ text: 'legacy summary without range' }, recent), false);
});

test('Recent Raw History Window defaults to one and is configurable from zero to five in Summarization Pacing', async () => {
    const [runtime, settings] = await Promise.all([
        readFile(new URL('../index.js', import.meta.url), 'utf8'),
        readFile(new URL('../settings.html', import.meta.url), 'utf8'),
    ]);
    assert.match(runtime, /recentRawHistoryWindow: 1/);
    assert.match(runtime, /recentRawHistoryWindow \?\? 1/);
    assert.match(runtime, /recordCompletedBatchRange\(store, passageStart, endIdx\)/);
    assert.match(runtime, /selectRecentBatchRanges\(store\.recentBatchRanges, currentStartIdx, requestedWindow\)/);
    assert.match(runtime, /collectNonOverlappingSummaryText\(sn, store\.archive, excludedRanges, seen\)/);
    assert.match(settings, /Recent Raw History Window/);
    assert.match(settings, /id="sc_recent_raw_history_window" min="0" max="5"/);
    assert.match(settings, /Default 1 includes only the immediately preceding batch; 0 disables it/);
    assert.match(runtime, /while \(estimatedInputTokens > TUNING\.maxBatchInputTokens && historyWindow > 0\)/);
    assert.match(runtime, /survivors\.length !== b - a \+ 1/);
    assert.match(runtime, /end - start \+ 1 === survivors\.length/);
    assert.match(runtime, /end < chatLength/);
});

test('three-section summarizer prompt separates older summaries, completed raw history, and current passage', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.match(source, /<long_term_summary_context>[\s\S]*?\{\{context_str\}\}[\s\S]*?<\/long_term_summary_context>/);
    assert.match(source, /<recent_raw_history>[\s\S]*?\{\{recent_raw_history\}\}[\s\S]*?<\/recent_raw_history>/);
    assert.match(source, /<current_passage>[\s\S]*?\{\{story_txt\}\}[\s\S]*?<\/current_passage>/);
    assert.match(source, /use it for nuance, continuity, voice, and relationships, but do not summarize those events again/);
    assert.match(source, /SUMMARIZER_SECTION_GUIDANCE/);
    assert.match(source, /prompt \+= `\\n\\n\$\{SUMMARIZER_SECTION_GUIDANCE\}`/);
    assert.equal((source.match(/SUMMARIZER_SECTION_GUIDANCE\]\.join/g) || []).length, 4);
    assert.match(source, /recordCompletedBatchRange\(store, passageStart, endIdx\)[\s\S]*?await saveChatStore\(\)/);
});


test('a merged long-term summary is decomposed to retain older children without duplicating the raw-history batch', () => {
    const archive = {
        oldA: { id: 'oldA', text: 'Earlier setup', turnRange: [0, 9], span: [0, 9] },
        oldB: { id: 'oldB', text: 'Earlier relationship shift', turnRange: [10, 19], span: [10, 19] },
        recent: { id: 'recent', text: 'Compressed previous batch', turnRange: [20, 29], span: [20, 29] },
    };
    const merged = {
        id: 'meta',
        text: 'Combined old and recent events',
        span: [0, 29],
        sources: ['oldA', 'oldB', 'recent'],
    };
    assert.deepEqual(
        collectNonOverlappingSummaryText(merged, archive, [[20, 29]]),
        ['Earlier setup', 'Earlier relationship shift'],
    );
});
