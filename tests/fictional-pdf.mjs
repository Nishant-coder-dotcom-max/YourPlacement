export function resumePdf() {
  const content = 'BT /F1 16 Tf 30 200 Td (Python Java certification) Tj ET'
  let out = '%PDF-1.4\n',
    offsets = []
  for (const object of [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
  ]) {
    offsets.push(out.length)
    out += offsets.length + ' 0 obj\n' + object + '\nendobj\n'
  }
  return Buffer.from(
    out +
      'xref\n0 6\n0000000000 65535 f \n' +
      offsets.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('') +
      'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' +
      out.length +
      '\n%%EOF\n',
  )
}
