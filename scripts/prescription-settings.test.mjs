import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

for (const clinic of ['kid', 'lungs']) {
  const readPage = name => readFileSync(new URL(`../emr/${clinic}/${name}.html`, import.meta.url), 'utf8');

  test(`${clinic}: print works independently of module imports`, () => {
    const html = readPage('preview');
    const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .map(match => match[1]).find(body => body.includes("window.print()"));
    assert.ok(script);
    const handlers = {};
    let printed = 0;
    let copies = 0;
    const root = { setAttribute() {}, replaceChildren() { copies++; }, remove() {} };
    const sheet = { cloneNode() { return { removeAttribute() {}, querySelectorAll() { return []; } }; } };
    const button = { addEventListener(type, fn) { handlers[type] = fn; } };
    const document = {
      getElementById(id) {
        if (id === 'rx-sheet') return sheet;
        if (id === 'prescription-print-root') return root;
        if (id === 'print-btn' || id === 'print-pdf-btn') return button;
        return null;
      },
      body: { classList: { toggle() {}, remove() {} } },
      documentElement: { style: { setProperty() {} } }
    };
    vm.runInNewContext(script, {
      document,
      window: { addEventListener(type, fn) { handlers[type] = fn; }, print() { printed++; } },
      localStorage: { getItem() { return null; } }
    });
    handlers.click();
    assert.equal(printed, 1);
    if (clinic === 'kid') assert.equal(copies, 1);
    handlers.beforeprint();
    handlers.afterprint();
  });

  test(`${clinic}: settings preview carries layout without saving it`, () => {
    const settings = readPage('settings');
    const preview = readPage('preview');
    assert.match(settings, /url\.hash = encodeURIComponent\(JSON\.stringify\(collectPrescriptionLayoutForm\(\)\)\)/);
    assert.match(settings, /updateTypographySample/);
    assert.match(preview, /decodeURIComponent\(window\.location\.hash\.slice\(1\)\)/);
    assert.match(preview, /childName: 'Sample patient'/);
    assert.match(preview, /setPreviewStatus\('Settings preview'\);\s*return;/);
  });
}
