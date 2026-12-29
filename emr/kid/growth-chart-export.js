// Render the chart sheet using its browser layout, including borders and dividers.
export async function renderChartSheet(sheet) {
  await document.fonts.ready;
  await Promise.all([...sheet.querySelectorAll('img')].map(image => image.decode()));
  const bounds = sheet.getBoundingClientRect();
  const scale = 3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bounds.width * scale);
  canvas.height = Math.round(bounds.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx || !bounds.width || !bounds.height) throw new Error('Chart sheet could not be rendered.');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, bounds.width, bounds.height);
  const originX = bounds.left;
  const originY = bounds.top;
  function paintText(node, style) {
    if (!node.textContent.trim()) return;
    const range = document.createRange();
    const value = node.textContent;
    ctx.font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(' ');
    ctx.fillStyle = style.color;
    ctx.textBaseline = 'alphabetic';
    let start = 0;
    let lineTop = null;
    function drawLine(end) {
      if (end <= start) return;
      range.setStart(node, start);
      range.setEnd(node, end);
      const rect = range.getBoundingClientRect();
      const text = value.slice(start, end).replace(/\s+/g, ' ');
      const metrics = ctx.measureText(text);
      const ascent = metrics.fontBoundingBoxAscent ?? parseFloat(style.fontSize) * 0.9;
      const descent = metrics.fontBoundingBoxDescent ?? parseFloat(style.fontSize) * 0.25;
      const baseline = rect.top - originY + (rect.height - ascent - descent) / 2 + ascent;
      ctx.fillText(text, rect.left - originX, baseline);
    }
    for (let i = 0; i < value.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rect = range.getBoundingClientRect();
      if (!rect.height) continue;
      if (lineTop !== null && Math.abs(rect.top - lineTop) > 1) {
        drawLine(i);
        start = i;
      }
      lineTop = rect.top;
    }
    drawLine(value.length);
  }
  function paintElement(element) {
    const style = getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const rect = element.getBoundingClientRect();
    const x = rect.left - originX;
    const y = rect.top - originY;
    const w = rect.width;
    const h = rect.height;
    if (style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent') {
      ctx.fillStyle = style.backgroundColor;
      ctx.beginPath();
      const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, w / 2, h / 2);
      ctx.roundRect(x, y, w, h, radius);
      ctx.fill();
    }
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const thickness = parseFloat(style['border' + side + 'Width']) || 0;
      if (!thickness || style['border' + side + 'Style'] === 'none') continue;
      ctx.fillStyle = style['border' + side + 'Color'];
      if (side === 'Top') ctx.fillRect(x, y, w, thickness);
      if (side === 'Bottom') ctx.fillRect(x, y + h - thickness, w, thickness);
      if (side === 'Left') ctx.fillRect(x, y, thickness, h);
      if (side === 'Right') ctx.fillRect(x + w - thickness, y, thickness, h);
    }
    if (element instanceof HTMLImageElement) {
      const ratio = Math.min(w / element.naturalWidth, h / element.naturalHeight);
      const iw = element.naturalWidth * ratio;
      const ih = element.naturalHeight * ratio;
      ctx.drawImage(element, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
      return;
    }
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) paintText(child, style);
      else if (child.nodeType === Node.ELEMENT_NODE) paintElement(child);
    }
  }
  paintElement(sheet);
  return canvas;
}

// A single landscape A4 PDF containing the rendered sheet.
export function chartCanvasToPdf(canvas) {
  const jpeg = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', 0.98).split(',')[1]), c => c.charCodeAt(0));
  const encoder = new TextEncoder();
  const parts = [];
  const offsets = [0];
  let length = 0;
  function append(data) {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    parts.push(bytes);
    length += bytes.length;
  }
  function object(number, content) {
    offsets[number] = length;
    append(number + ' 0 obj\n' + content + '\nendobj\n');
  }
  const pageW = 297 * 72 / 25.4;
  const pageH = 210 * 72 / 25.4;
  const margin = 8 * 72 / 25.4;
  const scale = Math.min((pageW - 2 * margin) / canvas.width, (pageH - 2 * margin) / canvas.height);
  const w = canvas.width * scale;
  const h = canvas.height * scale;
  const command = 'q ' + w.toFixed(3) + ' 0 0 ' + h.toFixed(3) + ' ' + ((pageW - w) / 2).toFixed(3) + ' ' + ((pageH - h) / 2).toFixed(3) + ' cm /Im0 Do Q';
  append('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW.toFixed(3) + ' ' + pageH.toFixed(3) + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
  offsets[4] = length;
  append('4 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + canvas.width + ' /Height ' + canvas.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n');
  append(jpeg);
  append('\nendstream\nendobj\n');
  object(5, '<< /Length ' + encoder.encode(command).length + ' >>\nstream\n' + command + '\nendstream');
  const xref = length;
  append('xref\n0 6\n0000000000 65535 f \n');
  for (let i = 1; i <= 5; i++) append(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  append('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return new Blob(parts, { type: 'application/pdf' });
}

