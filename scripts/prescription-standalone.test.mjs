import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

for (const clinic of ['kid', 'lungs']) {
  const readPage = name => readFileSync(new URL(`../emr/${clinic}/${name}.html`, import.meta.url), 'utf8');

  test(`${clinic}: preview back link preserves the patient and returns to settings`, () => {
    const html = readPage('preview');
    const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .map(match => match[1]).find(body => body.includes("getElementById('preview-back-link')"));
    assert.ok(script);
    function run(search, referrer = '') {
      const link = {
        href: `https://example.com/emr/${clinic}/prescription`,
        addEventListener(type, handler) { this.handler = handler; }
      };
      let backs = 0;
      vm.runInNewContext(script, {
        URL, URLSearchParams,
        location: { search, origin: 'https://example.com' },
        document: { referrer, getElementById() { return link; } },
        history: { back() { backs++; } }
      });
      return { link, backs: () => backs };
    }
    const normal = run('?patientId=123&editId=abc');
    assert.equal(new URL(normal.link.href).searchParams.get('patientId'), '123');
    if (clinic === 'kid') assert.equal(new URL(normal.link.href).searchParams.get('editId'), 'abc');
    const settings = run('?settingsPreview=1', `https://example.com/emr/${clinic}/settings`);
    assert.equal(new URL(settings.link.href, 'https://example.com').pathname, `/emr/${clinic}/settings`);
    settings.link.handler({ preventDefault() {} });
    assert.equal(settings.backs(), 1);
  });

  test(`${clinic}: unconfirmed settings survive a cloud read on preview`, async () => {
    const html = readPage('preview');
    const start = html.indexOf('async function loadPrescriptionBranding()');
    const end = html.indexOf('\n    function ', start);
    assert.ok(start >= 0 && end > start);
    const source = html.slice(start, end);
    let reads = 0;
    const cached = { prescriptionFontSize: 18 };
    const context = {
      URLSearchParams, window: { location: { search: '' } },
      getPrescriptionBranding: () => cached, cachePrescriptionBranding: x => x,
      localStorage: { getItem: () => 'pending', setItem() {} },
      PRESCRIPTION_BRANDING_PENDING_KEY: 'pending', db: {},
      PRESCRIPTION_BRANDING_CACHED_AT_KEY: 'cachedAt',
      CLINIC_SETTINGS_DOC_PATH: [], PRESCRIPTION_BRANDING_DOC_PATH: [],
      getDoc: async () => { reads++; return { exists: () => true, data: () => ({ prescriptionFontSize: 8 }) }; },
      doc: () => ({}), console
    };
    const load = vm.runInNewContext(`(${source})`, context);
    assert.equal((await load()).prescriptionFontSize, 18);
    assert.equal(reads, 0);
    context.localStorage.getItem = () => null;
    assert.equal((await load()).prescriptionFontSize, 8);
    assert.equal(reads, 1);
  });
}
