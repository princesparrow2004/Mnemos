import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
    buildOpenAIEndpoint,
    classifyConnectionError,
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
    assert.match(source, /classifyConnectionError\(error\)/);
    assert.match(source, /redactCredentials\(proxyError\.message\)/);
    assert.match(source, /redactCredentials\(directError\.message\)/);
    assert.match(source, /redactCredentials\(error\?\.message \|\| error\)/);
    assert.doesNotMatch(source, /request failed \(\$\{response\.status\}\): \$\{errorText\}/);
    assert.doesNotMatch(source, /Original error: \$\{msg\}/);
});
