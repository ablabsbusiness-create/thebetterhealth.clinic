import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

for (const clinic of ['kid', 'lungs']) {
  const page = name => readFileSync(new URL(`../emr/${clinic}/${name}.html`, import.meta.url), 'utf8');

  test(`${clinic}: page scripts parse`, () => {
    for (const name of ['prescription', 'preview', 'prescription-growth-chart-dashboard']) {
      for (const match of page(name).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        if (!match[2].trim() || /\bsrc=/.test(match[1])) continue;
        if (/type=["']application\/ld\+json["']/.test(match[1])) {
          assert.doesNotThrow(() => JSON.parse(match[2]), name);
          continue;
        }
        if (/type=["']module["']/.test(match[1])) {
          const result = spawnSync(process.execPath, ['--check', '--input-type=module'], { input: match[2], encoding: 'utf8' });
          assert.equal(result.status, 0, `${name}: ${result.stderr}`);
        } else {
          assert.doesNotThrow(() => new vm.Script(match[2]), name);
        }
      }
    }
  });

  test(`${clinic}: diagnosis notes and camp reach the preview`, () => {
    const html = page('preview');
    const start = html.indexOf('function formatDetailedSelections(');
    const end = html.indexOf('\n    function ', start);
    const format = vm.runInNewContext(`(${html.slice(start, end)})`);
    assert.equal(format(['Diagnosis'], { Diagnosis: { note: 'Review in 3 days' } }, 'Diagnosis'), 'Diagnosis (Review in 3 days)');
    assert.match(html, /renderTextRow\('Diagnosis', sections\.Diagnosis, sectionDetails\.Diagnosis/);
    assert.match(html, /draft\?\.camp/);
    assert.match(page('prescription'), /data-camp-input/);
  });

  test(`${clinic}: selected medicines are not repeated in suggestions`, () => {
    const html = page('prescription');
    const start = html.indexOf('function renderBubbleButtons(');
    const end = html.indexOf('\n    function ', start);
    const context = {
      VISIBLE_CHIP_LIMIT: 12,
      normalizeLegacyMedicineTypePrefix: value => value,
      document: { createElement: () => ({ dataset: {} }) }
    };
    const render = vm.runInNewContext(`(${html.slice(start, end)})`, context);
    const children = [];
    const wrap = { innerHTML: '', appendChild: item => children.push(item) };
    const selected = new Set(['Selected syrup']);
    const items = ['Selected syrup', 'Other syrup'];
    if (clinic === 'kid') render(wrap, items, '', selected, 'Medication');
    else render(wrap, items, '', selected);
    assert.deepEqual(children.map(item => item.textContent), ['Other syrup']);
  });
}
