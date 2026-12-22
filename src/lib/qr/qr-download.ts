import encodeQR from 'qr';

/** QR Code em SVG para um link (mesas, cardápio). Para imprimir, use margem de 4 módulos. */
export function qrSvg(url: string, border = 2) {
  return encodeQR(url, 'svg', { border });
}

function escapeXml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** QR com título e legenda no próprio arquivo, para não misturar as mesas depois de baixar. */
export function labeledQrSvg(url: string, title: string, caption: string) {
  // Nomes longos diminuem para caber na largura da imagem.
  const fit = (text: string, size: number) => Math.min(size, Math.floor(920 / (text.length * 0.6)));
  const text = (value: string, y: number, size: number, weight: number) =>
    `<text x="500" y="${y}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${fit(value, size)}" font-weight="${weight}" fill="#000">${escapeXml(value)}</text>`;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1200" viewBox="0 0 1000 1200">',
    '<rect width="1000" height="1200" fill="#fff"/>',
    text(title, 112, 84, 700),
    qrSvg(url, 4).replace('<svg ', '<svg x="25" y="140" width="950" height="950" '),
    text(caption, 1150, 40, 400),
    '</svg>',
  ].join('');
}

export function downloadBlob(content: BlobPart, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function safeFilename(value: string, fallback = 'qrcode') {
  return (
    value
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-|-$/g, '') || fallback
  );
}

export async function downloadQrPng(svg: string, filename: string) {
  const image = new Image();
  const source = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Não foi possível preparar a imagem.'));
      image.src = source;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = Math.round(1024 * (image.naturalHeight / image.naturalWidth || 1));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas indisponível.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Não foi possível gerar o PNG.');
    downloadBlob(blob, 'image/png', filename);
  } finally {
    URL.revokeObjectURL(source);
  }
}
