/**
 * Small, dependency-free compatibility helpers shared by Mnemos runtime and tests.
 * Keep migrations copy-only: legacy data remains available for rollback.
 */
export function copyLegacyNamespace(container, legacyKey, currentKey) {
    if (!container || typeof container !== 'object') return false;
    if (container[currentKey]) return false;
    const legacy = container[legacyKey];
    if (!legacy || typeof legacy !== 'object') return false;
    container[currentKey] = structuredClone(legacy);
    return true;
}

// Character classes make literal braces unambiguous in a RegExp literal.
const MEMORY_MARKER = /[{][{]\s*(?:mnemos|summaryception)\s*[}][}]/i;
const MEMORY_MARKERS_GLOBAL = /[{][{]\s*(?:mnemos|summaryception)\s*[}][}]/gi;

export function hasMemoryMacroText(text) {
    return typeof text === 'string' && MEMORY_MARKER.test(text);
}

export function stripMemoryMacroText(text) {
    return String(text ?? '').replace(MEMORY_MARKERS_GLOBAL, '');
}
