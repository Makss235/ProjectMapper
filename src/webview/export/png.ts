// FR-D1.3 — PNG: SVG → Image → canvas (×2) → toBlob('image/png') → base64.
export const PNG_SCALE = 2;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

export function textToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

export async function svgToPngBase64(svg: string, scale = PNG_SCALE): Promise<string> {
  const viewBox = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg);
  const width = viewBox ? Number(viewBox[3]) : 800;
  const height = viewBox ? Number(viewBox[4]) : 600;
  const img = new Image();
  img.decoding = 'async';
  img.src = `data:image/svg+xml;base64,${textToBase64(svg)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context is not available');
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('PNG encoding failed');
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}
