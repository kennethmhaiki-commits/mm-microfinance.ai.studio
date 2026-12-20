import bundledCompanyLogoUrl from '../assets/images/mm_microfinance_logo.jpg';
import { readFileAsDataUrl } from './idAttachment';

export const DEFAULT_COMPANY_LOGO_PATH = bundledCompanyLogoUrl;
export const DEFAULT_COMPANY_LOGO_NAME = 'MM-MICROFINANCE-Logo.jpg';

const MAX_LOGO_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_LOGO_DATA_URL_LEN = 110_000;

export interface ProcessedCompanyLogo {
  fileName: string;
  dataUrl: string;
  approxKb: number;
}

let cachedDefaultLogoDataUrl: string | null = null;
let defaultLogoLoadPromise: Promise<string | null> | null = null;

export function isSafeCompanyLogoDataUrl(url?: string): boolean {
  if (!url || typeof url !== 'string' || url.length > 200_000) return false;
  return (
    url.startsWith('data:image/png;base64,') ||
    url.startsWith('data:image/jpeg;base64,') ||
    url.startsWith('data:image/webp;base64,')
  );
}

/**
 * Returns the custom uploaded logo data URL when valid, otherwise falls back
 * to the bundled official MM Microfinance logo path for immediate UI display.
 */
export function getEffectiveCompanyLogoSrc(logoDataUrl?: string): string {
  if (isSafeCompanyLogoDataUrl(logoDataUrl) && logoDataUrl) {
    return logoDataUrl;
  }
  return DEFAULT_COMPANY_LOGO_PATH;
}

export function getCachedDefaultCompanyLogoDataUrl(): string | null {
  return cachedDefaultLogoDataUrl;
}

/**
 * Preloads the official default logo as a compact JPEG data URL so jsPDF
 * documents and standalone downloaded HTML files always embed the logo reliably.
 */
export function preloadDefaultCompanyLogoDataUrl(): Promise<string | null> {
  if (cachedDefaultLogoDataUrl) {
    return Promise.resolve(cachedDefaultLogoDataUrl);
  }
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  if (defaultLogoLoadPromise) {
    return defaultLogoLoadPromise;
  }
  defaultLogoLoadPromise = new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (value: string | null, resetPromise = false) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (resetPromise) {
        defaultLogoLoadPromise = null;
      }
      resolve(value);
    };
    const timer = window.setTimeout(() => {
      finish(null, true);
    }, 4000);
    const img = new Image();
    img.onload = () => {
      try {
        const size = 360;
        const srcW = Math.max(1, img.naturalWidth || img.width || size);
        const srcH = Math.max(1, img.naturalHeight || img.height || size);
        const scale = Math.min(1, size / Math.max(srcW, srcH));
        const width = Math.max(1, Math.round(srcW * scale));
        const height = Math.max(1, Math.round(srcH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null, true);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
        if (isSafeCompanyLogoDataUrl(dataUrl)) {
          cachedDefaultLogoDataUrl = dataUrl;
          finish(dataUrl);
          return;
        }
        finish(null, true);
      } catch {
        finish(null, true);
      }
    };
    img.onerror = () => {
      finish(null, true);
    };
    img.src = DEFAULT_COMPANY_LOGO_PATH;
  });
  return defaultLogoLoadPromise;
}

/**
 * Resolves a safe PNG/JPEG data URL for jsPDF rendering, always falling back
 * to the bundled official MM Microfinance logo when no custom logo is stored.
 */
export async function resolveEffectivePdfLogoDataUrl(
  logoDataUrl?: string,
): Promise<string | null> {
  if (getPdfImageFormatFromDataUrl(logoDataUrl) && logoDataUrl) {
    return logoDataUrl;
  }
  return preloadDefaultCompanyLogoDataUrl();
}

/**
 * Returns an image src suitable for downloaded standalone HTML receipts and
 * contracts (embedded data URL when available, or full URL fallback).
 */
export function getEffectiveExportLogoSrc(logoDataUrl?: string): string {
  if (isSafeCompanyLogoDataUrl(logoDataUrl) && logoDataUrl) {
    return logoDataUrl;
  }
  if (cachedDefaultLogoDataUrl) {
    return cachedDefaultLogoDataUrl;
  }
  if (
    DEFAULT_COMPANY_LOGO_PATH.startsWith('data:') ||
    DEFAULT_COMPANY_LOGO_PATH.startsWith('http://') ||
    DEFAULT_COMPANY_LOGO_PATH.startsWith('https://')
  ) {
    return DEFAULT_COMPANY_LOGO_PATH;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${DEFAULT_COMPANY_LOGO_PATH}`;
  }
  return DEFAULT_COMPANY_LOGO_PATH;
}

if (typeof window !== 'undefined') {
  void preloadDefaultCompanyLogoDataUrl();
}

export function getPdfImageFormatFromDataUrl(url?: string): 'PNG' | 'JPEG' | null {
  if (!isSafeCompanyLogoDataUrl(url) || !url) return null;
  if (url.startsWith('data:image/png;base64,')) return 'PNG';
  if (url.startsWith('data:image/jpeg;base64,')) return 'JPEG';
  return null;
}

function isSvgCandidate(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  return mime === 'image/svg+xml' || /\.svg$/i.test(name);
}

function isSupportedLogoCandidate(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (mime.startsWith('image/') && mime !== 'image/tiff') {
    return true;
  }
  return /\.(png|jpe?g|webp|svg|gif|bmp|avif|ico)$/i.test(name);
}

function loadLogoImageFromUrl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(
        new Error(
          'Picha ya logo haijasomeka. Tafadhali chagua picha halisi ya PNG, JPG, WEBP au SVG.',
        ),
      );
    img.src = src;
  });
}

async function prepareSvgObjectUrl(file: File): Promise<{
  url: string;
  fallbackW: number;
  fallbackH: number;
}> {
  const rawText = await file.text();
  let svgText = rawText.trim();
  const svgStart = svgText.search(/<svg[\s>]/i);
  if (svgStart < 0) {
    throw new Error('Faili la SVG haliko sahihi. Tafadhali pakia PNG, JPG au SVG halisi.');
  }
  svgText = svgText.slice(svgStart);

  const openTagMatch = svgText.match(/^<svg\b([^>]*)>/i);
  let fallbackW = 400;
  let fallbackH = 400;

  if (openTagMatch) {
    const attrs = openTagMatch[1] || '';
    const viewBoxMatch = attrs.match(/viewBox\s*=\s*["']\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)\s*["']/i);
    if (viewBoxMatch) {
      const vbW = Number(viewBoxMatch[3]);
      const vbH = Number(viewBoxMatch[4]);
      if (Number.isFinite(vbW) && vbW > 0 && Number.isFinite(vbH) && vbH > 0) {
        const scale = 400 / Math.max(vbW, vbH);
        fallbackW = Math.max(1, Math.round(vbW * scale));
        fallbackH = Math.max(1, Math.round(vbH * scale));
      }
    }

    let updatedAttrs = attrs;
    if (!/\bxmlns\s*=/.test(attrs)) {
      updatedAttrs += ' xmlns="http://www.w3.org/2000/svg"';
    }
    if (!/\bwidth\s*=/.test(attrs) || !/\bheight\s*=/.test(attrs)) {
      if (!/\bwidth\s*=/.test(attrs)) updatedAttrs += ` width="${fallbackW}"`;
      if (!/\bheight\s*=/.test(attrs)) updatedAttrs += ` height="${fallbackH}"`;
    }
    svgText = svgText.replace(/^<svg\b([^>]*)>/i, `<svg${updatedAttrs}>`);
  }

  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  return {
    url: URL.createObjectURL(blob),
    fallbackW,
    fallbackH,
  };
}

function renderToCanvas(
  img: HTMLImageElement,
  maxSide: number,
  fillWhite: boolean,
  fallbackW = 400,
  fallbackH = 400,
): HTMLCanvasElement {
  const srcW = Math.max(1, img.naturalWidth || img.width || fallbackW);
  const srcH = Math.max(1, img.naturalHeight || img.height || fallbackH);
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Kivinjari kimeshindwa kuchakata picha ya logo.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (fillWhite) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
  return canvas;
}

export async function processCompanyLogoFile(file: File): Promise<ProcessedCompanyLogo> {
  if (!isSupportedLogoCandidate(file)) {
    throw new Error(
      'Aina ya faili haikubaliki. Tafadhali chagua picha ya PNG, JPG, WEBP au SVG.',
    );
  }
  if (file.size === 0) {
    throw new Error('Faili ulilochagua ni tupu. Tafadhali chagua picha nyingine.');
  }
  if (file.size > MAX_LOGO_UPLOAD_BYTES) {
    throw new Error('Faili la logo lisizidi 5MB. Tafadhali chagua picha ndogo zaidi.');
  }

  let objectUrlToRevoke: string | null = null;
  let fallbackW = 400;
  let fallbackH = 400;
  let img: HTMLImageElement;

  try {
    if (isSvgCandidate(file)) {
      const svgPrepared = await prepareSvgObjectUrl(file);
      objectUrlToRevoke = svgPrepared.url;
      fallbackW = svgPrepared.fallbackW;
      fallbackH = svgPrepared.fallbackH;
      img = await loadLogoImageFromUrl(svgPrepared.url);
    } else if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      objectUrlToRevoke = URL.createObjectURL(file);
      try {
        img = await loadLogoImageFromUrl(objectUrlToRevoke);
      } catch {
        const rawDataUrl = await readFileAsDataUrl(file);
        img = await loadLogoImageFromUrl(rawDataUrl);
      }
    } else {
      const rawDataUrl = await readFileAsDataUrl(file);
      img = await loadLogoImageFromUrl(rawDataUrl);
    }
  } finally {
    if (objectUrlToRevoke) {
      URL.revokeObjectURL(objectUrlToRevoke);
    }
  }

  let chosenUrl: string | null = null;
  try {
    // Try PNG first to preserve transparent backgrounds and crisp wordmark/vector logos
    for (const maxSide of [360, 260, 200]) {
      const canvas = renderToCanvas(img, maxSide, false, fallbackW, fallbackH);
      const pngUrl = canvas.toDataURL('image/png');
      if (pngUrl.length <= MAX_LOGO_DATA_URL_LEN && isSafeCompanyLogoDataUrl(pngUrl)) {
        chosenUrl = pngUrl;
        break;
      }
    }

    // Fallback to JPEG compression for photographic or dense images
    if (!chosenUrl) {
      for (const maxSide of [360, 260]) {
        const jpegCanvas = renderToCanvas(img, maxSide, true, fallbackW, fallbackH);
        for (const quality of [0.85, 0.72, 0.56, 0.42]) {
          const jpegUrl = jpegCanvas.toDataURL('image/jpeg', quality);
          if (jpegUrl.length <= MAX_LOGO_DATA_URL_LEN && isSafeCompanyLogoDataUrl(jpegUrl)) {
            chosenUrl = jpegUrl;
            break;
          }
        }
        if (chosenUrl) break;
      }
    }
  } catch {
    throw new Error(
      'Imeshindwa kubadilisha faili hili kuwa logo. Tafadhali pakia picha ya PNG au JPG.',
    );
  }

  if (!chosenUrl) {
    throw new Error('Logo ni kubwa sana kuhifadhiwa. Tafadhali chagua picha ndogo zaidi.');
  }

  const cleanName = (file.name || 'company_logo')
    .replace(/[^\w.\-\s()]/g, '_')
    .slice(0, 150);
  const approxKb = Math.max(1, Math.round((chosenUrl.length * 3) / 4 / 1024));

  return {
    fileName: cleanName,
    dataUrl: chosenUrl,
    approxKb,
  };
}
