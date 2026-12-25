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

function errorCauseChain(error) {
    const chain = [];
    const seen = new Set();
    let current = error;
    while (current && !seen.has(current) && chain.length < 10) {
        chain.push(current);
        seen.add(current);
        current = current.cause;
    }
    return chain;
}

export function extractRetryAfterMs(error) {
    for (const item of errorCauseChain(error)) {
        const structured = item?.response?.headers?.['retry-after']
            ?? item?.retryAfter ?? item?.retryAfterMs ?? item?.data?.retry_after;
        if (structured !== undefined && structured !== null && structured !== '') {
            const seconds = Number(structured);
            if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
            const date = new Date(structured);
            if (!Number.isNaN(date.getTime())) return Math.max(0, date.getTime() - Date.now());
        }
        const message = String(item?.message ?? '');
        const delay = message.match(/retry(?:\s+in)?\s*[:=]?\s*["']?(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|seconds?)/i)
            || message.match(/"retryDelay"\s*:\s*"([\d.]+)s"/i);
        if (delay) {
            const value = Number(delay[1]);
            const unit = (delay[2] || 's').toLowerCase();
            return Math.max(0, value * (unit.startsWith('m') ? 1 : 1000));
        }
    }
    return null;
}

export function classifyConnectionError(error) {
    const chain = errorCauseChain(error);
    const messages = chain.map(item => String(item?.message ?? '')).filter(Boolean);
    const message = messages.join('\n');
    const code = chain.map(item => String(item?.code ?? item?.status ?? '').toUpperCase()).find(Boolean) || '';
    const embeddedStatus = message.match(/(?:HTTP\s+|status(?:\s+code)?\s*[:=]?\s*|returned\s+error\s*:\s*)(4\d\d|5\d\d)\b/i)
        || message.match(/\b(429|408|425|500|502|503|504)\s+(?:Too Many Requests|Request Timeout|Too Early|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b/i);
    const status = Number(chain.map(item => item?.status ?? item?.statusCode ?? item?.response?.status)
        .find(value => value !== undefined && value !== null) ?? embeddedStatus?.[1]
        ?? (chain.some(item => String(item?.code ?? '').toUpperCase() === 'RESOURCE_EXHAUSTED') ? 429 : 0)) || null;
    const quotaFailure = /\b(?:RESOURCE_EXHAUSTED|QUOTA\s+EXCEEDED|TOO MANY REQUESTS)\b/i.test(message);
    if (status === 401 || status === 403) return { status, kind: 'auth', retryable: false };
    if (status === 404) return { status, kind: 'not_found', retryable: false };
    if (quotaFailure || status === 408 || status === 425 || status === 429 || (status >= 500 && status <= 599)) {
        return { status: status || 429, kind: 'transient', retryable: true };
    }
    if (status) return { status, kind: 'request', retryable: false };
    if (['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND'].includes(code)
        || chain.some(item => item?.name === 'TypeError')) return { status: null, kind: 'network', retryable: true };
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


/** Stable, deterministic summary serialization. Appending snippets preserves the existing serialized prefix. */
export function assembleSummaryBlock(snippets, template) {
    const values = (Array.isArray(snippets) ? snippets : []).map(sn => String(sn?.text ?? sn ?? ''));
    if (!values.length) return '';
    const body = values.map((value, index) => '  ' + (index + 1) + '. ' + value).join('\n');
    return String(template ?? '{{summary}}').replace('{{summary}}', body);
}

/** Resolve ST extension-prompt placement without depending on SillyTavern globals. */
export function resolveInjectionPlacement(settings, positions, roles, defaults, limits) {
    const positionName = settings?.injectionPosition;
    const position = positions[positionName] ?? positions[defaults.injectionPosition];
    const rawDepth = parseInt(settings?.injectionDepth, 10);
    const depth = positionName === 'chat_top'
        ? limits.topDepth
        : Number.isFinite(rawDepth)
            ? Math.min(Math.max(rawDepth, 0), limits.maxDepth)
            : defaults.injectionDepth;
    const role = roles[settings?.injectionRole] ?? roles[defaults.injectionRole];
    return { position, depth, role, scan: !!settings?.injectionScan };
}

/** Pure prompt-message macro replacement; first marker receives memory, later markers are removed. */
export function replaceMemoryMacros(messages, block) {
    const pattern = /\{\{\s*(?:mnemos|summaryception)\s*\}\}/gi;
    const out = [];
    let placed = false;
    for (const message of (Array.isArray(messages) ? messages : [])) {
        const source = String(message?.mes ?? '');
        pattern.lastIndex = 0;
        if (!pattern.test(source)) { pattern.lastIndex = 0; out.push(message); continue; }
        pattern.lastIndex = 0;
        const mes = placed
            ? source.replace(pattern, '')
            : source.replace(pattern, () => { placed = true; return String(block ?? '').trim(); });
        pattern.lastIndex = 0;
        if (mes.trim()) out.push({ ...message, mes });
    }
    return out;
}

/** Chat- and enable-state-scoped invalidation for delayed/background callbacks. */
export function createAsyncWorkGuard({ getChatId, isEnabled }) {
    let generation = 0;
    return {
        invalidate() { generation++; },
        capture() { return { generation, chatId: getChatId() }; },
        isCurrent(token) {
            return !!token && token.generation === generation
                && token.chatId === getChatId() && !!isEnabled();
        },
    };
}


/** Conservative fallback when SillyTavern has not supplied a usable prompt measurement. */
export function estimateContextOverflow({ chatTokens, budget, nextUserTokens = 50, reserveRatio = 0.2, slackRatio = 0.01 }) {
    const safeBudget = Math.max(0, Number(budget) || 0);
    const history = Math.max(0, Number(chatTokens) || 0);
    const nextUser = Math.max(50, Number(nextUserTokens) || 0);
    const reserve = Math.ceil(safeBudget * Math.max(0, Number(reserveRatio) || 0));
    const slack = Math.ceil(safeBudget * Math.max(0, Number(slackRatio) || 0));
    const projected = history + nextUser + reserve + slack;
    return {
        last: history,
        next: projected,
        reserve,
        free: safeBudget - history,
        willOverflow: projected > safeBudget,
        dropped: 0,
        estimated: true,
    };
}

/** Shared gate for automatic work; manual Force Summarize intentionally bypasses pause. */
export function canRunAutomaticSummarization({ enabled, paused, isSummarizing }) {
    return !!enabled && !paused && !isSummarizing;
}


/** Build Mnemos-owned generation values for a Connection Profile request. */
export function buildProfileGenerationConfig(settings = {}) {
    if (!settings.profileGenerationParamsEnabled) {
        const requested = Number.parseInt(settings.summarizerResponseLength, 10);
        return { maxTokens: Number.isFinite(requested) && requested > 0 ? requested : 4096, overridePayload: {} };
    }
    const numberOr = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
    const parsedMax = Number.parseInt(settings.profileMaxTokens, 10);
    const maxTokens = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 600;
    const overridePayload = {
        temperature: numberOr(settings.profileTemperature, 0.2),
        top_p: numberOr(settings.profileTopP, 1.0),
        frequency_penalty: numberOr(settings.profileFrequencyPenalty, 0.0),
        presence_penalty: numberOr(settings.profilePresencePenalty, 0.0),
    };
    const mode = String(settings.profileReasoningMode || 'auto').toLowerCase();
    if (mode === 'gemini-no-think') {
        overridePayload.thinkingBudget = 0;
    } else {
        // Empty string is ST's neutral/Auto value. Include it explicitly so a
        // profile preset's reasoning_effort cannot leak into Mnemos requests.
        overridePayload.reasoning_effort = ['none', 'low', 'medium', 'high'].includes(mode) ? mode : '';
    }
    return { maxTokens, overridePayload };
}

/** Apply a profile quick mode without mutating existing settings. */
export function applyProfileQuickMode(settings = {}, mode) {
    if (mode === 'gemini-no-think') return { ...settings, profileReasoningMode: 'gemini-no-think' };
    if (mode === 'reasoning-none') return { ...settings, profileReasoningMode: 'none' };
    return { ...settings };
}


/**
 * Plan catch-up from the exact same eligible assistant-turn set consumed by
 * the batch worker. Raw chat message counts are intentionally not used:
 * each turn is one eligible assistant message, and already-covered indices
 * are excluded even if a message was manually unhidden in the UI.
 */
export function planCatchupBatches({ turns, summarizedUpTo = -1, keepTurns = 0, turnsPerBatch = 1 } = {}) {
    const pointer = Number.isInteger(summarizedUpTo) ? summarizedUpTo : -1;
    const keep = Math.max(0, Math.floor(Number(keepTurns) || 0));
    const batchSize = Math.max(1, Math.floor(Number(turnsPerBatch) || 1));
    const eligible = (Array.isArray(turns) ? turns : [])
        .filter(turn => Number.isInteger(turn?.index) && turn.index > pointer);
    const overflow = Math.max(0, eligible.length - keep);
    const batchSizes = [];
    for (let remaining = overflow; remaining > 0; remaining -= batchSize) {
        batchSizes.push(Math.min(batchSize, remaining));
    }
    return {
        eligibleCount: eligible.length,
        keepTurns: Math.min(keep, eligible.length),
        overflow,
        batchSize,
        totalBatches: batchSizes.length,
        batchSizes,
        firstEligibleIndex: eligible[0]?.index ?? null,
        lastEligibleIndex: eligible.at(-1)?.index ?? null,
    };
}


/** Conservative character-based input estimate; used as a safety ceiling, not billing. */
export function estimateInputTokens(text, charsPerToken = 3) {
    const ratio = Math.max(1, Number(charsPerToken) || 3);
    let ascii = 0;
    let nonAscii = 0;
    for (const character of String(text ?? '')) {
        if (character.codePointAt(0) <= 0x7f) ascii++;
        else nonAscii++;
    }
    // Non-ASCII code points are counted at least one token each; ASCII uses
    // a deliberately conservative ratio. This is a guard estimate, not billing.
    return Math.ceil(ascii / ratio + nonAscii);
}


/** Select the newest N committed batch ranges strictly before the active passage. */
export function selectRecentBatchRanges(completedRanges, currentStartIdx, windowSize = 1) {
    const limit = Math.max(0, Math.min(20, Math.floor(Number(windowSize) || 0)));
    if (!limit || !Number.isInteger(currentStartIdx)) return [];
    return (Array.isArray(completedRanges) ? completedRanges : [])
        .filter(range => Array.isArray(range) && Number.isInteger(range[0]) && Number.isInteger(range[1])
            && range[0] >= 0 && range[1] >= range[0] && range[1] < currentStartIdx)
        .slice(-limit).map(range => [range[0], range[1]]);
}

/** True when a saved summary's known source span overlaps any raw-history range. */
export function snippetOverlapsRanges(snippet, ranges) {
    const span = Array.isArray(snippet?.span) ? snippet.span : snippet?.turnRange;
    if (!Array.isArray(span) || !Number.isInteger(span[0]) || !Number.isInteger(span[1])) return false;
    return (Array.isArray(ranges) ? ranges : []).some(range =>
        Array.isArray(range) && Number.isInteger(range[0]) && Number.isInteger(range[1])
        && span[0] <= range[1] && range[0] <= span[1]);
}


/** Preserve older child summaries when a merged summary straddles the raw-history window. */
export function collectNonOverlappingSummaryText(snippet, archive = {}, excludedRanges = [], seen = new Set()) {
    if (!snippet) return [];
    const identity = snippet.id || snippet;
    if (seen.has(identity)) return [];
    seen.add(identity);
    const hasSources = Array.isArray(snippet.sources) && snippet.sources.length > 0;
    const hasKnownSpan = (Array.isArray(snippet.span) && snippet.span.length === 2)
        || (Array.isArray(snippet.turnRange) && snippet.turnRange.length === 2);
    if (!snippetOverlapsRanges(snippet, excludedRanges) && !(hasSources && !hasKnownSpan)) {
        return snippet.text ? [String(snippet.text)] : [];
    }
    if (!hasSources) return [];
    return snippet.sources.flatMap(id =>
        collectNonOverlappingSummaryText(archive?.[id], archive, excludedRanges, seen));
}
