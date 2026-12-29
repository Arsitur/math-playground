import DOMPurify, { type DOMPurify as DOMPurifyInstance } from 'dompurify';
import { extractFence } from './fence';

/** Maximum permitted SVG payload size (2 MiB decoded). */
export const MAX_SVG_BYTES = 2 * 1024 * 1024;

/** Conservative upper bound on raw base64 length for `MAX_SVG_BYTES`. */
const MAX_SVG_BASE64_LEN = Math.ceil((MAX_SVG_BYTES * 4) / 3) + 64;

const FORBID_TAGS = [
  'script',
  'foreignObject',
  'iframe',
  'embed',
  'object',
  'animate',
  'set',
  'feImage',
  'image',
  'use',
  'style',
  'link',
  'meta'
];

const FORBID_ATTR = ['style'];

const textEncoder = new TextEncoder();

let purifier: DOMPurifyInstance | null = null;
let purifierWindow: Window | null = null;

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).byteLength;
}

function decodeHtmlEntities(value: string): string {
  // Iterative decode catches double-encoded URI schemes (e.g. `&#38;#106;avascript:`).
  let current = value;
  const el = document.createElement('textarea');
  for (let i = 0; i < 3; i++) {
    el.innerHTML = current;
    const next = el.value;
    if (next === current) break;
    current = next;
  }
  return current;
}

function getPurifier(): DOMPurifyInstance {
  if (typeof window === 'undefined') {
    throw new Error('SVG sanitization requires a DOM environment.');
  }
  // Create a dedicated instance per window so our hook never leaks onto Mermaid's DOMPurify.
  if (!purifier || purifierWindow !== window) {
    const instance = (DOMPurify as unknown as (win: Window) => DOMPurifyInstance)(window);
    if (!instance.isSupported) {
      throw new Error('SVG sanitization is not supported in this environment.');
    }
    instance.addHook('uponSanitizeAttribute', (_node, data) => {
      const name = data.attrName.toLowerCase();
      if (name.startsWith('on') || name === 'style') {
        data.keepAttr = false;
        return;
      }
      if (name === 'href' || name === 'xlink:href' || name.endsWith(':href')) {
        const raw = data.attrValue.trim();
        const decoded = decodeHtmlEntities(data.attrValue).trim();
        if (!raw.startsWith('#') || !decoded.startsWith('#')) {
          data.keepAttr = false;
        }
      }
    });
    purifier = instance;
    purifierWindow = window;
  }
  return purifier;
}

/** Sanitizes an SVG string using a DOMPurify SVG allowlist and guarantees `xmlns`, `width`, and `height`. */
export function sanitizeSvg(svg: string): string {
  if (utf8ByteLength(svg) > MAX_SVG_BYTES) {
    throw new Error('This SVG diagram is too large (max 2 MiB).');
  }
  const instance = getPurifier();
  let clean = instance.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS,
    FORBID_ATTR
  });

  const openTag = /<svg\b([^>]*)>/i.exec(clean);
  if (!openTag) return clean;
  let attrs = openTag[1];
  if (!/\bxmlns\s*=/i.test(attrs)) {
    attrs += ' xmlns="http://www.w3.org/2000/svg"';
  }
  const { width, height } = svgDimensions(clean);
  if (!/\bwidth\s*=/i.test(attrs)) attrs += ` width="${width}"`;
  if (!/\bheight\s*=/i.test(attrs)) attrs += ` height="${height}"`;
  clean = clean.replace(openTag[0], `<svg${attrs}>`);
  return clean;
}

/** Extracts numeric pixel width/height from an `<svg>` opening tag or its `viewBox`. */
export function svgDimensions(svg: string): { width: number; height: number } {
  const openTag = /<svg\b([^>]*)>/i.exec(svg);
  const attrs = openTag?.[1] ?? '';
  const num = (name: string): number | null => {
    const m = new RegExp(`\\b${name}\\s*=\\s*["']?([0-9]+(?:\\.[0-9]+)?)`, 'i').exec(attrs);
    if (!m) return null;
    const v = Number(m[1]);
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  let width = num('width');
  let height = num('height');
  const viewBox = /\bviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(
    attrs
  );
  if (viewBox) {
    const vw = Number(viewBox[1]);
    const vh = Number(viewBox[2]);
    if (vw > 0 && vh > 0) {
      if (!width && !height) {
        width = vw;
        height = vh;
      } else if (width && !height) {
        height = (width * vh) / vw;
      } else if (!width && height) {
        width = (height * vw) / vh;
      }
    }
  }
  return {
    width: Math.max(1, Math.round(width ?? 800)),
    height: Math.max(1, Math.round(height ?? 600))
  };
}

/** Extracts and sanitizes an SVG from bare markup, fenced code blocks, or SVG data URIs. */
export function extractSvg(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  if (/^data:image\/svg\+xml/i.test(trimmed)) {
    const comma = trimmed.indexOf(',');
    if (comma < 0) return null;
    const meta = trimmed.slice(0, comma).toLowerCase();
    const body = trimmed.slice(comma + 1);
    const isBase64 = meta.includes(';base64');

    // Guard raw encoded length BEFORE calling atob() or decodeURIComponent().
    if (isBase64) {
      if (body.length > MAX_SVG_BASE64_LEN) return null;
    } else if (utf8ByteLength(body) > MAX_SVG_BYTES * 3) {
      return null;
    }

    try {
      const decoded = isBase64 ? atob(body) : decodeURIComponent(body);
      if (utf8ByteLength(decoded) > MAX_SVG_BYTES) return null;
      if (!/<svg\b[\s\S]*<\/svg>/i.test(decoded)) return null;
      const clean = sanitizeSvg(decoded);
      return /<svg\b[\s\S]*<\/svg>/i.test(clean) ? clean : null;
    } catch {
      return null;
    }
  }

  const inner = extractFence(trimmed, ['svg', 'xml']) ?? trimmed;
  if (utf8ByteLength(inner) > MAX_SVG_BYTES) return null;
  const match = /<svg\b[\s\S]*<\/svg>/i.exec(inner);
  if (!match) return null;
  // Require the text to be essentially just the SVG so random prose mentioning `<svg>` isn't hijacked.
  if (inner.length - match[0].length > 160) return null;
  const clean = sanitizeSvg(match[0]);
  return /<svg\b[\s\S]*<\/svg>/i.test(clean) ? clean : null;
}

/** Adds a subtle matching background rect inside an SVG so transparent Mermaid diagrams stay crisp. */
export function withBackground(svg: string, fill: string): string {
  const openTag = /<svg\b([^>]*)>/i.exec(svg);
  if (!openTag) return svg;
  const safeFill = /^#[0-9a-fA-F]{3,8}$/.test(fill.trim()) ? fill.trim() : '#ffffff';
  return svg.replace(
    openTag[0],
    `${openTag[0]}<rect width="100%" height="100%" rx="8" fill="${safeFill}"/>`
  );
}
