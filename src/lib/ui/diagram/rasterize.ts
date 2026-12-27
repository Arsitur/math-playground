import { newId } from '../../board/ids';
import { LONGEST } from '../../board/pictures';
import { theme } from '../../theme/theme.svelte';
import { sanitizeSvg, svgDimensions, withBackground } from './sanitize-svg';

/** Rasterizes a sanitized SVG string to a crisp PNG Blob (2× DPI, clamped to `LONGEST`). */
export async function svgToPngBlob(svg: string, scale = 2): Promise<Blob> {
  const clean = sanitizeSvg(svg);
  const { width, height } = svgDimensions(clean);
  const targetScale = Math.min(scale, LONGEST / Math.max(width, height));
  const pxW = Math.max(1, Math.round(width * targetScale));
  const pxH = Math.max(1, Math.round(height * targetScale));

  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}`;
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    throw new Error('This SVG diagram could not be rendered.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = pxW;
  canvas.height = pxH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare a canvas for this diagram.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, pxW, pxH);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error('This diagram could not be converted to PNG.');
  return blob;
}

let mermaidInitializedFor: 'night' | 'paper' | null = null;

/** Lazily imports Mermaid, renders with `securityLevel: 'strict'`, and sanitizes the output SVG. */
export async function renderMermaidToSvg(source: string): Promise<string> {
  const { default: mermaid } = await import('mermaid');
  const paper = theme.name;
  if (mermaidInitializedFor !== paper) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: paper === 'night' ? 'dark' : 'default',
      fontFamily: 'Instrument Sans, system-ui, sans-serif'
    });
    mermaidInitializedFor = paper;
  }
  const id = `mp-${newId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { svg } = await mermaid.render(id, source);
  const bg = paper === 'night' ? '#161a20' : '#ffffff';
  return withBackground(sanitizeSvg(svg), bg);
}
