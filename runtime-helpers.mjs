/** Dependency-free helpers for connection/retry behavior; imported by runtime and Node tests. */

export function buildOpenAIEndpoint(input) {
    let parsed;
    try { parsed = new URL(String(input).trim()); }
    catch { throw new TypeError('Enter a valid OpenAI-compatible HTTP(S) URL.'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
        throw new TypeError('OpenAI-compatible URL must use HTTP or HTTPS.');
    }
    let path = parsed.pathname.replace(/\/+$/, '');
    if (!/\/chat\/completions$/i.test(path)) {
        path = /\/v1$/i.test(path) ? path + '/chat/completions' : path + '/v1/chat/completions';
    }
    parsed.pathname = path || '/v1/chat/completions';
    return parsed.toString();
}

export function classifyConnectionError(error) {
    const status = Number(error?.status ?? error?.statusCode ?? error?.response?.status) || null;
    const code = String(error?.code ?? error?.cause?.code ?? '').toUpperCase();
    if (status === 401 || status === 403) return { status, kind: 'auth', retryable: false };
    if (status === 404) return { status, kind: 'not_found', retryable: false };
    if (status === 408 || status === 425 || status === 429 || (status >= 500 && status <= 599)) {
        return { status, kind: 'transient', retryable: true };
    }
    if (status) return { status, kind: 'request', retryable: false };
    if (['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND'].includes(code)
        || error?.name === 'TypeError') return { status: null, kind: 'network', retryable: true };
    return { status: null, kind: 'unknown', retryable: false };
}

export function redactCredentials(value, secrets = []) {
    let text = String(value ?? '');
    for (const secret of secrets.filter(v => typeof v === 'string' && v.length >= 3)) {
        text = text.split(secret).join('[REDACTED]');
    }
    return text
        .replace(/(Bearer\s+)[^\s"'<>]+/gi, '$1[REDACTED]')
        .replace(/([?&](?:api[_-]?key|access[_-]?token|token|key)=)[^&#\s]+/gi, '$1[REDACTED]')
        .replace(/(https?:\/\/)[^/@\s]+:[^/@\s]+@/gi, '$1[REDACTED]@');
}

export function waitForRetry(delay, signal, timers = globalThis) {
    if (signal?.aborted) return Promise.resolve();
    return new Promise(resolve => {
        let settled = false;
        let timer;
        const finish = () => {
            if (settled) return;
            settled = true;
            if (timer !== undefined) timers.clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            resolve();
        };
        const onAbort = finish;
        timer = timers.setTimeout(finish, delay);
        signal?.addEventListener('abort', onAbort, { once: true });
        if (signal?.aborted) finish();
    });
}

export function textTokenCacheKey(text, tokenizerIdentity, modelIdentity) {
    const value = String(text ?? '');
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
    return [tokenizerIdentity || 'default-tokenizer', modelIdentity || 'default-model', value.length, (hash >>> 0).toString(36)].join(':');
}
