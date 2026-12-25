import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('catch-up dialog stays within mobile viewport and remains scrollable', async () => {
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    const overlayStart = css.indexOf('.sc-catchup-overlay {');
    const modalStart = css.indexOf('.sc-catchup-modal {', overlayStart);
    const modalEnd = css.indexOf('\n}', modalStart) + 2;
    assert.ok(overlayStart >= 0, 'catch-up overlay styles exist');
    assert.ok(modalStart > overlayStart, 'catch-up modal styles follow the overlay');
    const overlay = css.slice(overlayStart, modalStart);
    const modal = css.slice(modalStart, modalEnd);

    assert.match(overlay, /position:\s*fixed/);
    assert.match(overlay, /inset:\s*0/);
    assert.match(overlay, /height:\s*100dvh/);
    assert.match(overlay, /overflow-y:\s*auto/);
    assert.match(overlay, /env\(safe-area-inset-top\)/);
    assert.match(overlay, /env\(safe-area-inset-bottom\)/);
    assert.match(modal, /max-height:\s*calc\(100vh\s*-\s*24px\)/);
    assert.match(modal, /max-height:\s*calc\(100dvh\s*-\s*24px\)/);
    assert.match(modal, /overflow-y:\s*auto/);
    assert.match(modal, /-webkit-overflow-scrolling:\s*touch/);
});
