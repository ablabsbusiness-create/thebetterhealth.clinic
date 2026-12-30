import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(new URL('../emr/kid/package.json', import.meta.url));
const { jsPDF } = require('jspdf');
const html = readFileSync(new URL('../emr/kid/preview.html', import.meta.url), 'utf8');
const extract = (start, end) => {
  const from = html.indexOf(start);
  const to = html.indexOf(end, from);
  assert.ok(from >= 0 && to > from);
  return html.slice(from, to);
};
const builder = extract('function buildVectorPdf(', 'function buildPdfFromCanvas(');
const cleaner = extract('function printableDoctorDetails(', '\n    function ');

function render(alignment, notes) {
  const texts = [];
  function TrackedPdf(options) {
    const pdf = new jsPDF(options);
    const original = pdf.text.bind(pdf);
    pdf.text = (...args) => { texts.push(args); return original(...args); };
    return pdf;
  }
  const context = {
    jsPDF: TrackedPdf, console, printWithHeaderEnabled: true,
    normalizePrescriptionLayout: () => ({
      prescriptionFontSize: 12, prescriptionFontFamily: 'Arial',
      prescriptionFooterAlignment: alignment, prescriptionFrequencyFormat: 'text',
      prescriptionMarginsCm: { top: 1, bottom: 1, left: 1, right: 1 }
    }),
    getPdfFontName: () => 'helvetica',
    formatPrescriptionAge: () => '5 years', formatShortDate: () => 'Today',
    formatAllergyText: () => '', formatDetailedSelections: () => '',
    formatInstructionLines: () => [], getMedicineRows: () => [],
    chartTitle: () => 'Growth'
  };
  vm.createContext(context);
  vm.runInContext(cleaner + '\n' + builder + '\nthis.build = buildVectorPdf;', context);
  const pdf = context.build({
    draft: { notes, sections: {} }, chartRecord: { childName: 'Test patient' }, patientId: 'TEST',
    branding: { clinicTitle: 'Clinic', doctorName: 'Doctor', doctorDetails: 'MBBS, DCH, DNB - Paediatrics, PGDDN, FPEM\n71826', footerText: 'Footer address' }
  });
  return { pdf, texts };
}

for (const alignment of ['left', 'right']) {
  test('single A4 page and ' + alignment + ' footer for a long prescription', () => {
    const { pdf, texts } = render(alignment, 'Clinical note '.repeat(1800));
    assert.equal(pdf.getNumberOfPages(), 1);
    assert.ok(pdf.output('arraybuffer').byteLength > 1000);
    const footer = texts.find(args => args[0] === 'Footer address');
    assert.ok(footer);
    assert.ok(Math.abs(footer[1] - (alignment === 'right' ? 200 : 10)) < 0.01);
    assert.equal(footer[3].align, alignment);
    assert.ok(!texts.some(args => String(args[0]).includes('PGDDN')));
    assert.ok(texts.filter(args => typeof args[2] === 'number').every(args => args[2] <= 287));
  });
}
