export type GraphExportFormat = 'png' | 'jpg' | 'webp' | 'pdf';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] ?? '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildCompositeCanvas(
  container: HTMLElement,
  title: string,
  subtitle: string,
): HTMLCanvasElement {
  const canvases = Array.from(container.querySelectorAll('canvas'));
  if (canvases.length === 0) {
    throw new Error('No rendered graph canvas found');
  }

  const padding = 24;
  const headerHeight = 48;
  const gap = 20;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const maxWidth = Math.max(...canvases.map((c) => c.clientWidth || c.width));
  const totalChartsHeight = canvases.reduce((sum, c, idx) => {
    const h = c.clientHeight || c.height;
    return sum + h + (idx > 0 ? gap : 0);
  }, 0);

  const logicalWidth = maxWidth + padding * 2;
  const logicalHeight = headerHeight + totalChartsHeight + padding * 2;

  const out = document.createElement('canvas');
  out.width = Math.round(logicalWidth * dpr);
  out.height = Math.round(logicalHeight * dpr);

  const ctx = out.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize export canvas');
  }

  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#141518';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  // Header
  ctx.fillStyle = '#ededed';
  ctx.font = '500 16px "Ayphr Sans", system-ui, sans-serif';
  ctx.fillText(title, padding, padding + 16);

  ctx.fillStyle = '#a1a1a6';
  ctx.font = '400 12px "JetBrains Mono", monospace';
  ctx.fillText(subtitle, padding, padding + 34);

  let y = padding + headerHeight;
  for (const canvas of canvases) {
    const w = canvas.clientWidth || canvas.width;
    const h = canvas.clientHeight || canvas.height;
    ctx.drawImage(canvas, padding, y, w, h);
    y += h + gap;
  }

  return out;
}

function createPdfFromJpeg(jpegBytes: Uint8Array, widthPx: number, heightPx: number): Blob {
  // Fit into landscape/portrait page in points (72 dpi, max 842pt)
  const maxDim = 842;
  const scale = Math.min(1, maxDim / Math.max(widthPx, heightPx));
  const pageW = Math.round(widthPx * scale);
  const pageH = Math.round(heightPx * scale);

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLength = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteLength += bytes.length;
  };
  const pushText = (text: string) => pushBytes(encoder.encode(text));

  pushText('%PDF-1.4\n');

  const startObj = (id: number) => {
    offsets[id] = byteLength;
    pushText(`${id} 0 obj\n`);
  };

  // 1: Catalog
  startObj(1);
  pushText('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages
  startObj(2);
  pushText('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // 3: Page
  startObj(3);
  pushText(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  // 4: Image XObject
  startObj(4);
  pushText(
    `<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushText('\nendstream\nendobj\n');

  // 5: Page content stream
  const contentStream = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im0 Do Q`;
  startObj(5);
  pushText(`<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`);

  const xrefOffset = byteLength;
  pushText('xref\n0 6\n0000000000 65535 f \n');
  for (let id = 1; id <= 5; id += 1) {
    pushText(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  const merged = new Uint8Array(byteLength);
  let pos = 0;
  for (const chunk of chunks) {
    merged.set(chunk, pos);
    pos += chunk.length;
  }
  return new Blob([merged], { type: 'application/pdf' });
}

export async function exportGraph(options: {
  container: HTMLElement;
  format: GraphExportFormat;
  filenameBase: string;
  title: string;
  subtitle: string;
}): Promise<void> {
  const { container, format, filenameBase, title, subtitle } = options;
  const composite = buildCompositeCanvas(container, title, subtitle);

  if (format === 'pdf') {
    const jpegUrl = composite.toDataURL('image/jpeg', 0.95);
    const jpegBytes = dataUrlToBytes(jpegUrl);
    const pdfBlob = createPdfFromJpeg(jpegBytes, composite.width, composite.height);
    triggerDownload(pdfBlob, `${filenameBase}.pdf`);
    return;
  }

  const mime =
    format === 'png'
      ? 'image/png'
      : format === 'jpg'
        ? 'image/jpeg'
        : 'image/webp';
  const quality = format === 'png' ? undefined : 0.92;

  const blob = await new Promise<Blob>((resolve, reject) => {
    composite.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error(`Failed to export ${format.toUpperCase()}`));
      },
      mime,
      quality,
    );
  });

  triggerDownload(blob, `${filenameBase}.${format}`);
}
