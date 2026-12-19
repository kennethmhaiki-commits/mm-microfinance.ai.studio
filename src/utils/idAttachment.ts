export type SafeIdAttachmentResult = {
  fileName: string;
  dataUrl: string;
  isPdf: boolean;
  width?: number;
  height?: number;
  approxKb?: number;
};

export interface ImageCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CropIdImageOptions {
  sourceUrl: string;
  fileName: string;
  crop: ImageCropRect;
  rotationDeg: 0 | 90 | 180 | 270;
  enhanceClarity?: boolean;
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB maximum raw file size
const MAX_ATTACHMENT_DATA_URL_LEN = 340_000;
const MAX_PDF_BYTES = 220_000;

export function isSafeAttachmentDataUrl(url?: string): boolean {
  if (!url) return false;
  return (
    url.startsWith('data:image/jpeg;base64,') ||
    url.startsWith('data:image/png;base64,') ||
    url.startsWith('data:image/webp;base64,') ||
    url.startsWith('data:application/pdf;base64,')
  );
}

export function isPdfAttachmentDataUrl(url?: string): boolean {
  return Boolean(url && url.startsWith('data:application/pdf;base64,'));
}

export function isImageFileCandidate(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  return mime.startsWith('image/') || /\.(jpe?g|png|webp|bmp|heic|heif)$/i.test(name);
}

export function validateIdFileSize(file: File): void {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      'Faili la kitambulisho lisizidi 5MB. Tafadhali chagua picha au faili lisilozidi 5MB.',
    );
  }
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Imeshindwa kusoma faili ulilochagua.'));
      }
    };
    reader.onerror = () => reject(new Error('Imeshindwa kusoma faili ulilochagua.'));
    reader.readAsDataURL(file);
  });
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Picha ya kitambulisho haijasomeka. Jaribu picha nyingine.'));
    img.src = src;
  });
}

function encodeCanvasWithinLimit(canvas: HTMLCanvasElement): {
  dataUrl: string;
  width: number;
  height: number;
} {
  const qualities = [0.85, 0.72, 0.58, 0.44, 0.34];
  for (const q of qualities) {
    const encoded = canvas.toDataURL('image/jpeg', q);
    if (encoded.length <= MAX_ATTACHMENT_DATA_URL_LEN) {
      return { dataUrl: encoded, width: canvas.width, height: canvas.height };
    }
  }

  const fallbackScales = [0.7, 0.48, 0.35];
  for (const scaleFactor of fallbackScales) {
    const resized = document.createElement('canvas');
    resized.width = Math.max(1, Math.round(canvas.width * scaleFactor));
    resized.height = Math.max(1, Math.round(canvas.height * scaleFactor));
    const rCtx = resized.getContext('2d');
    if (!rCtx) continue;
    rCtx.fillStyle = '#ffffff';
    rCtx.fillRect(0, 0, resized.width, resized.height);
    rCtx.drawImage(canvas, 0, 0, resized.width, resized.height);
    const encoded = resized.toDataURL('image/jpeg', 0.5);
    if (encoded.length <= MAX_ATTACHMENT_DATA_URL_LEN) {
      return { dataUrl: encoded, width: resized.width, height: resized.height };
    }
  }

  throw new Error('Picha ni kubwa sana kuhifadhiwa. Tafadhali kata sehemu ya kitambulisho pekee au chagua picha ndogo zaidi.');
}

async function compressImageFile(file: File): Promise<string> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const maxSide = 1200;
  const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round((img.width || 800) * scale));
  const height = Math.max(1, Math.round((img.height || 600) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Kivinjari kimeshindwa kuchakata picha ya kitambulisho.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  return encodeCanvasWithinLimit(canvas).dataUrl;
}

export async function cropAndCompressIdImage(
  options: CropIdImageOptions,
): Promise<SafeIdAttachmentResult> {
  const img = await loadImageElement(options.sourceUrl);
  const srcW = Math.max(1, img.naturalWidth || img.width || 800);
  const srcH = Math.max(1, img.naturalHeight || img.height || 600);

  // Cap intermediate working bitmap at 2200px so high-MP phone camera photos process fast without memory spikes
  const workScale = Math.min(1, 2200 / Math.max(srcW, srcH));
  const drawW = Math.max(1, Math.round(srcW * workScale));
  const drawH = Math.max(1, Math.round(srcH * workScale));
  const rotated90or270 = options.rotationDeg === 90 || options.rotationDeg === 270;

  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = rotated90or270 ? drawH : drawW;
  rotCanvas.height = rotated90or270 ? drawW : drawH;
  const rotCtx = rotCanvas.getContext('2d');
  if (!rotCtx) {
    throw new Error('Kivinjari kimeshindwa kuchakata picha ya kitambulisho.');
  }

  rotCtx.fillStyle = '#ffffff';
  rotCtx.fillRect(0, 0, rotCanvas.width, rotCanvas.height);
  rotCtx.save();
  rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
  rotCtx.rotate((options.rotationDeg * Math.PI) / 180);
  rotCtx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  rotCtx.restore();

  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const normX = clamp01(options.crop.x);
  const normY = clamp01(options.crop.y);
  const normW = Math.max(0.05, Math.min(1 - normX, options.crop.width));
  const normH = Math.max(0.05, Math.min(1 - normY, options.crop.height));

  const sx = Math.floor(normX * rotCanvas.width);
  const sy = Math.floor(normY * rotCanvas.height);
  const sw = Math.max(20, Math.round(normW * rotCanvas.width));
  const sh = Math.max(20, Math.round(normH * rotCanvas.height));

  const maxOutSide = 1200;
  const outScale = Math.min(1, maxOutSide / Math.max(sw, sh));
  const outW = Math.max(1, Math.round(sw * outScale));
  const outH = Math.max(1, Math.round(sh * outScale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('Kivinjari kimeshindwa kukata picha ya kitambulisho.');
  }
  outCtx.fillStyle = '#ffffff';
  outCtx.fillRect(0, 0, outW, outH);
  if (options.enhanceClarity) {
    outCtx.filter = 'contrast(1.12) brightness(1.04) saturate(1.05)';
  }
  outCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
  outCtx.filter = 'none';

  const result = encodeCanvasWithinLimit(outCanvas);
  const safeBase = (options.fileName || 'kitambulisho')
    .replace(/[^\w.\-\s()]/g, '_')
    .replace(/\.[^.]+$/, '')
    .slice(0, 130);

  const approxKb = Math.max(1, Math.round((result.dataUrl.length * 3) / 4 / 1024));
  return {
    fileName: `${safeBase || 'kitambulisho'}_cropped.jpg`,
    dataUrl: result.dataUrl,
    isPdf: false,
    width: result.width,
    height: result.height,
    approxKb,
  };
}

export async function processIdAttachmentFile(
  file: File,
): Promise<SafeIdAttachmentResult> {
  validateIdFileSize(file);

  const mime = (file.type || '').toLowerCase();
  const safeName = (file.name || 'kitambulisho').replace(/[^\w.\-\s()]/g, '_').slice(0, 150);

  if (mime === 'application/pdf' || safeName.toLowerCase().endsWith('.pdf')) {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error(
        'Faili la PDF limezidi uwezo wa kuhifadhi moja kwa moja (PDF isizidi 220KB, picha hadi 5MB). Tafadhali pakia picha (JPG/PNG) ya kitambulisho.',
      );
    }
    const dataUrl = await readFileAsDataUrl(file);
    if (!dataUrl.startsWith('data:application/pdf;base64,')) {
      throw new Error('Faili la PDF haliko sahihi.');
    }
    if (dataUrl.length > MAX_ATTACHMENT_DATA_URL_LEN) {
      throw new Error('Faili la PDF limezidi kikomo cha ukubwa. Tafadhali tumia picha (JPG/PNG hadi 5MB).');
    }
    return {
      fileName: safeName,
      dataUrl,
      isPdf: true,
    };
  }

  if (isImageFileCandidate(file)) {
    const compressedUrl = await compressImageFile(file);
    return {
      fileName: safeName,
      dataUrl: compressedUrl,
      isPdf: false,
    };
  }

  throw new Error(
    'Aina ya faili haikubaliki. Tafadhali chagua picha (JPG, PNG, WEBP) au PDF ya kitambulisho.',
  );
}
