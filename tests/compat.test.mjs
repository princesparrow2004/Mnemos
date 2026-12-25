import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { copyLegacyNamespace, hasMemoryMacroText, stripMemoryMacroText } from '../compat.mjs';

test('settings migration deep-copies legacy data and retains the source', () => {
    const legacy = { enabled: false, nested: { prompt: 'keep me' } };
    const state = { summaryception: legacy };
    assert.equal(copyLegacyNamespace(state, 'summaryception', 'mnemos'), true);
    assert.deepEqual(state.mnemos, legacy);
    assert.notEqual(state.mnemos, legacy);
    assert.notEqual(state.mnemos.nested, legacy.nested);
    state.mnemos.nested.prompt = 'changed';
    assert.equal(state.summaryception.nested.prompt, 'keep me');
});

test('existing Mnemos namespace wins without merging or overwriting', () => {
    const current = { enabled: true, onlyCurrent: 1 };
    const legacy = { enabled: false, onlyLegacy: 2 };
    const state = { mnemos: current, summaryception: legacy };
    assert.equal(copyLegacyNamespace(state, 'summaryception', 'mnemos'), false);
    assert.equal(state.mnemos, current);
    assert.deepEqual(state.mnemos, { enabled: true, onlyCurrent: 1 });
    assert.deepEqual(state.summaryception, legacy);
});

test('fresh installs and malformed legacy values do not migrate', () => {
    for (const state of [{}, { summaryception: null }, { summaryception: 'bad' }, null]) {
        assert.equal(copyLegacyNamespace(state, 'summaryception', 'mnemos'), false);
    }
});

test('chat metadata copy preserves layers, archive, lineage and ghost markers', () => {
    const legacy = {
        layers: [[{ id: 's1', text: 'summary', turnRange: [0, 4] }]],
        archive: { old: { id: 'old', text: 'archived' } },
        lineage: 3, summarizedUpTo: 4, ghostedIndices: [1, 3],
    };
    const metadata = { summaryception: legacy };
    assert.equal(copyLegacyNamespace(metadata, 'summaryception', 'mnemos'), true);
    assert.deepEqual(metadata.mnemos, legacy);
    assert.deepEqual(metadata.summaryception, legacy);
    assert.notEqual(metadata.mnemos.layers, legacy.layers);
});

test('both current and legacy markers are recognized', () => {
    for (const marker of ['{{mnemos}}', '{{summaryception}}', '{{ MNEMOS }}', '{{ SummaryCeption }}']) {
        assert.equal(hasMemoryMacroText('before ' + marker + ' after'), true, marker);
    }
    assert.equal(hasMemoryMacroText('ordinary text'), false);
});

test('all markers are stripped while surrounding text is preserved', () => {
    assert.equal(stripMemoryMacroText('A {{mnemos}} B {{summaryception}} C {{ MNEMOS }} D'), 'A  B  C  D');
    assert.equal(stripMemoryMacroText('nothing to remove'), 'nothing to remove');
    assert.equal(stripMemoryMacroText(null), '');
});

test('Connection Profile diagnostics never expose raw provider response content', async () => {
    const source = await readFile(new URL('../connectionutil.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /Profile sendRequest returned:/i);
    assert.doesNotMatch(source, /console\.(?:log|warn|error)\([^\n]*\braw\b/i);
    assert.doesNotMatch(source, /JSON\.stringify\(raw\)/);
    assert.doesNotMatch(source, /logPreviewLength|Preview:/i);
});

test('runtime uses the tested migration and marker helpers at both storage boundaries', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    assert.match(source, /copyLegacyNamespace\(extensionSettings,\s*'summaryception',\s*MODULE_NAME\)/);
    assert.match(source, /copyLegacyNamespace\(chatMetadata,\s*'summaryception',\s*MODULE_NAME\)/);
    assert.match(source, /saveSettingsDebounced\(\)/);
    assert.match(source, /ctx\.saveMetadata\(\)/);
    assert.match(source, /hasMemoryMacroText\(m\?\.mes\)/);
    assert.match(source, /stripMemoryMacroText\(text\)/);
});


test('empty-store injection fast path avoids chat-wide macro detection but preserves populated-memory placement', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    const injection = source.slice(source.indexOf('function updateInjection()'), source.indexOf('// ─── Generation Interceptor'));
    assert.ok(injection.indexOf("const summaryBlock = assembleSummaryBlock() || '';") < injection.indexOf('memoryPlacedInMessage()'));
    assert.match(injection, /if \(!summaryBlock\)[\s\S]*?_lastPlacementKey = placementKey;[\s\S]*?return;/);
    assert.match(injection, /const inMessage = memoryPlacedInMessage\(\);[\s\S]*?const blockToInject = inMessage \? '' : summaryBlock;/);
    const interceptor = source.slice(source.indexOf('globalThis.mnemosGenerateInterceptor'), source.indexOf('// ─── Event Handlers'));
    assert.match(interceptor, /memoryPlacedInMessage\(\)/);
    assert.match(interceptor, /assembleSummaryBlock\(\)/);
    assert.match(interceptor, /fillMemoryMacro\(chat, block\)/);
});

test('routine UI refresh uses maintained ghost metadata instead of scanning the chat', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    const ui = source.slice(source.indexOf('function updateUI()'), source.indexOf('// ───', source.indexOf('function updateUI()') + 20));
    assert.match(ui, /const ghostedCount = store\.ghostedIndices\.length;/);
    assert.doesNotMatch(ui, /chat\.filter\(m => m\.extra\?\.sc_ghosted\)/);
});


test('routine UI refresh does not build the full-history Next Turn preview', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    const uiStart = source.indexOf('function updateUI()');
    const uiEnd = source.indexOf('\nfunction ', uiStart + 20);
    const ui = source.slice(uiStart, uiEnd > 0 ? uiEnd : source.length);
    assert.doesNotMatch(ui, /updatePassagePreview\(\)/);
    const events = source.slice(source.indexOf('function bindUIEvents()'), source.indexOf('// ─── Initialization'));
    assert.match(events, /#sc_refresh_passage_preview[^\n]*updatePassagePreview\(\)/);
});


test('catch-up splits an oversized sparse-turn source range sequentially at message boundaries', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    const workerStart = source.indexOf('async function summarizeOneBatchFromTurns(');
    const workerEnd = source.indexOf('// ─── Core: Catchup Processing', workerStart);
    const worker = source.slice(workerStart, workerEnd);
    assert.match(worker, /rangeEndOverride = null/);
    assert.match(worker, /naturalEndIdx = batch\[batch\.length - 1\]\.index/);
    assert.match(worker, /const passageStart = store\.summarizedUpTo < 0 \? 0 : store\.summarizedUpTo \+ 1/);
    assert.match(worker, /if \(endIdx > passageStart\)[\s\S]*?Math\.floor\(\(passageStart \+ endIdx\) \/ 2\)[\s\S]*?summarizeOneBatchFromTurns\(visibleTurns, 1, onBatchSizeReduced, splitEndIdx\)/);
    assert.match(worker, /store\.summarizedUpTo = Math\.max\(store\.summarizedUpTo, endIdx\)/);
    assert.ok(worker.indexOf('const summary = await callSummarizer(storyTxt, contextStr)') < worker.lastIndexOf('store.summarizedUpTo = Math.max(store.summarizedUpTo, endIdx)'));
    assert.match(worker, /if \(estimatedInputTokens > TUNING\.maxBatchInputTokens\)/);
});

test('passage diagnostics measure raw and post-regex text without logging message content', async () => {
    const source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    const passageStart = source.indexOf('function buildPassageFromRange(');
    const passageEnd = source.indexOf('\nfunction ', passageStart + 20);
    const passage = source.slice(passageStart, passageEnd);
    assert.match(passage, /stats\.rawChars \+= rawText\.length/);
    assert.match(passage, /stats\.transformedChars \+= text\.length/);
    assert.match(source, /rawChars: passageStats\.rawChars, transformedChars: passageStats\.transformedChars/);
    assert.doesNotMatch(source, /trace\([^\n]*(?:storyTxt|rawText)\.slice/);
});
