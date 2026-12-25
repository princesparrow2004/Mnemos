import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
    buildOpenAIEndpoint,
    classifyConnectionError,
    extractRetryAfterMs,
    isContextWindowError,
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

test('Gemini safety modes apply all four supported categories independently of reasoning', () => {
    const categories = [
        'HARM_CATEGORY_HARASSMENT',
        'HARM_CATEGORY_HATE_SPEECH',
        'HARM_CATEGORY_SEXUALLY_EXPLICIT',
        'HARM_CATEGORY_DANGEROUS_CONTENT',
    ];
    const base = { profileReasoningMode: 'high', profileGeminiSafetyMode: 'default' };
    for (const [mode, quickMode, threshold] of [
        ['block-none', 'gemini-block-none', 'BLOCK_NONE'],
        ['off', 'gemini-off', 'OFF'],
    ]) {
        const next = applyProfileQuickMode(base, quickMode);
        assert.equal(next.profileGeminiSafetyMode, mode);
        assert.equal(next.profileReasoningMode, 'high');
        const { overridePayload } = buildProfileGenerationConfig({
            profileGenerationParamsEnabled: true,
            profileReasoningMode: next.profileReasoningMode,
            profileGeminiSafetyMode: next.profileGeminiSafetyMode,
        });
        assert.deepEqual(overridePayload.safetySettings, categories.map(category => ({ category, threshold })));
        assert.equal(overridePayload.reasoning_effort, 'high');
        assert.equal(Object.hasOwn(overridePayload, 'thinkingBudget'), false);
    }
    const auto = buildProfileGenerationConfig({
        profileGenerationParamsEnabled: true,
        profileReasoningMode: 'high',
        profileGeminiSafetyMode: 'default',
    }).overridePayload;
    assert.equal(Object.hasOwn(auto, 'safetySettings'), false);
    assert.equal(auto.reasoning_effort, 'high');
    assert.equal(categories.includes('HARM_CATEGORY_CIVIC_INTEGRITY'), false);
});

test('legacy Gemini No-Think setting no longer emits thinkingBudget', () => {
    const { overridePayload } = buildProfileGenerationConfig({
        profileGenerationParamsEnabled: true,
        profileReasoningMode: 'gemini-no-think',
    });
    assert.equal(overridePayload.reasoning_effort, '');
    assert.equal(Object.hasOwn(overridePayload, 'thinkingBudget'), false);
    assert.equal(Object.hasOwn(overridePayload, 'safetySettings'), false);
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
        'mnemos_profile_gemini_safety_mode',
        'mnemos_profile_gemini_block_none',
        'mnemos_profile_gemini_off',
        'mnemos_profile_reasoning_none',
    ]) {
        assert.ok(settings.includes('id="' + id + '"'), 'missing settings control: ' + id);
    }
    assert.match(settings, /Gemini Safety Filters/);
    assert.match(settings, /Auto uses provider defaults/);
    assert.match(settings, /BLOCK_NONE disables automated blocking but retains safety ratings/);
    assert.match(settings, /OFF disables configurable filtering and omits safety-rating metadata/);
    assert.match(runtime, /s\(\)\.profileGeminiSafetyMode = next\.profileGeminiSafetyMode/);
    assert.doesNotMatch(settings, /Gemini No-Think|thinkingBudget: 0|mnemos_profile_gemini_no_think/);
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


test('provider context-window errors are distinguished from quota and generic request failures', () => {
    assert.equal(isContextWindowError(new Error('maximum context length is 131072 tokens')), true);
    assert.equal(isContextWindowError(new Error('HTTP 400: prompt is too long for this model')), true);
    assert.equal(isContextWindowError(new Error('Request entity too large')), true);
    assert.equal(isContextWindowError(new Error('HTTP 429 RESOURCE_EXHAUSTED: quota exceeded')), false);
    assert.equal(isContextWindowError(new Error('HTTP 400: invalid API key')), false);
    const wrapped = new Error('API request failed', { cause: new Error('input tokens exceed the model context window') });
    assert.equal(isContextWindowError(wrapped), true);
});

test('catch-up has no fixed estimated-token ceiling and adapts only after provider context rejection', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /maxBatchInputTokens|BATCH_INPUT_TOO_LARGE|estimateInputTokens\(summarizerInput/);
    assert.match(source, /if \(isContextWindowError\(lastSummarizerFailure\)\)/);
    assert.match(source, /Provider context limit rejected batch[\s\S]*?reducedSize = batch\.length - 1/);
    assert.match(source, /Provider context limit rejected source range[\s\S]*?splitEndIdx/);
    assert.match(source, /No source coverage was advanced and no messages were hidden/);
    assert.match(source, /totalBatches = Math\.max\(alreadyProcessed \+ 1, alreadyProcessed \+ Math\.ceil\(currentPlan\.overflow \/ reducedBatchSize\)\)/);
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
    assert.match(source, /const summarizerInput = \[[\s\S]*?contextStr,[\s\S]*?storyTxt,[\s\S]*?summarizerSystemPrompt[\s\S]*?summarizerUserPrompt[\s\S]*?\]\.join\('\\n'\)/);
    assert.match(source, /estimateInputTokens\(summarizerInput, 3\)/);
    assert.doesNotMatch(source, /estimateInputTokens\(promptChars, 3\)/);
    // The previous bug estimated the digits in a numeric length (e.g. "300000"),
    // not the 300,000 characters represented by that length.
    assert.equal(estimateInputTokens('x'.repeat(300000), 3), 100000);
    assert.ok(estimateInputTokens('x'.repeat(300003), 3) > 100000);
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
    const start = source.indexOf('function buildFullContext(downToLayer = 0)');
    const end = source.indexOf('// ─── Prompt Toggle Management', start);
    assert.ok(start >= 0 && end > start);
    const builder = source.slice(start, end);
    assert.match(builder, /store\.layers/);
    assert.match(builder, /parts\.push\(sn\.text\)/);
    assert.doesNotMatch(builder, /SillyTavern\.getContext|chat\[|buildPassageFromRange/);
    assert.equal((source.match(/const contextStr = buildFullContext\(0\); \/\/ Saved summary snippets only; never raw chat history\./g) || []).length, 2);
    assert.doesNotMatch(source, /const contextStr = withPinnedContext\(buildFullContext\(0\)/);
});

test('catch-up awaits and persists one bounded batch before discovering the next batch text', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    const workerStart = source.indexOf('async function summarizeOneBatchFromTurns(');
    const workerEnd = source.indexOf('// ─── Core: Catchup Processing', workerStart);
    assert.ok(workerStart >= 0 && workerEnd > workerStart);
    const worker = source.slice(workerStart, workerEnd);
    assert.match(worker, /buildPassageFromRange\(chat, passageStart, endIdx, passageStats\)/);
    assert.ok(worker.includes("const summarizerInput = [contextStr, storyTxt"));
    assert.ok(worker.includes(".join('\\n')"));
    assert.match(worker, /await callSummarizer\(storyTxt, contextStr\)/);
    const snippetPush = worker.indexOf('store.layers[0].push');
    const firstPersistAfterPush = worker.indexOf('await saveChatStore()', snippetPush);
    assert.ok(worker.indexOf('await callSummarizer(storyTxt, contextStr)') < snippetPush);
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


test('summarizer prompt uses two clear sections: saved summary context and current passage', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    const start = source.indexOf('const NARRATIVE_FACT_EXTRACTOR_PROMPT');
    const end = source.indexOf('const defaultSettings', start);
    const prompt = source.slice(start, end);
    assert.ok(prompt.includes('<prior_context>'));
    assert.ok(prompt.includes('{{context_str}}'));
    assert.ok(prompt.indexOf('<prior_context>') < prompt.indexOf('{{context_str}}'));
    assert.ok(prompt.includes('</prior_context>'));
    assert.ok(prompt.includes('<passage_in_question>'));
    assert.ok(prompt.includes('{{story_txt}}'));
    assert.ok(prompt.indexOf('<passage_in_question>') < prompt.indexOf('{{story_txt}}'));
    assert.ok(prompt.includes('</passage_in_question>'));
    assert.ok(!source.includes('recent_raw_history'));
    assert.ok(!source.includes('long_term_summary_context'));
    assert.ok(!source.includes('current_passage'));
    assert.ok(!source.includes('SUMMARIZER_SECTION_GUIDANCE'));
    assert.ok(source.includes('const prompt = (promptOverride || s.summarizerUserPrompt)'));
});

test('completed source ranges remain committed and conservatively remapped', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.ok(source.includes('async function recordCompletedBatchRange(store, startIdx, endIdx)'));
    assert.ok(source.includes('store.recentBatchRanges = previous'));
    assert.ok(source.includes('end < chatLength'));
    assert.ok(source.includes('survivors.length !== b - a + 1'));
    assert.ok(source.includes('end - start + 1 === survivors.length'));
});
