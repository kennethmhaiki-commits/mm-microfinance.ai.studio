export type SafeIdAttachmentResult = {
  fileName: string;
  dataUrl: string;
  isPdf: boolean;
};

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

function readFileAsDataUrl(file: File): Promise<string> {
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

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Picha ya kitambulisho haijasomeka. Jaribu picha nyingine.'));
    img.src = src;
  });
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

  const qualities = [0.8, 0.65, 0.5, 0.35];
  for (const q of qualities) {
    const encoded = canvas.toDataURL('image/jpeg', q);
    if (encoded.length <= MAX_ATTACHMENT_DATA_URL_LEN) {
      return encoded;
    }
  }

  // Fallback smaller resize if still too large
  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = Math.max(1, Math.round(width * 0.65));
  smallCanvas.height = Math.max(1, Math.round(height * 0.65));
  const smallCtx = smallCanvas.getContext('2d');
  if (!smallCtx) {
    throw new Error('Picha ni kubwa sana. Tafadhali punguza ukubwa wake.');
  }
  smallCtx.fillStyle = '#ffffff';
  smallCtx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
  smallCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
  const finalUrl = smallCanvas.toDataURL('image/jpeg', 0.5);
  if (finalUrl.length <= MAX_ATTACHMENT_DATA_URL_LEN) {
    return finalUrl;
  }

  // Extra compact fallback for dense photos up to 5MB
  const compactCanvas = document.createElement('canvas');
  compactCanvas.width = Math.max(1, Math.round(width * 0.45));
  compactCanvas.height = Math.max(1, Math.round(height * 0.45));
  const compactCtx = compactCanvas.getContext('2d');
  if (!compactCtx) {
    throw new Error('Picha ni kubwa sana kuhifadhiwa. Tafadhali chagua picha ndogo zaidi.');
  }
  compactCtx.fillStyle = '#ffffff';
  compactCtx.fillRect(0, 0, compactCanvas.width, compactCanvas.height);
  compactCtx.drawImage(canvas, 0, 0, compactCanvas.width, compactCanvas.height);
  const compactUrl = compactCanvas.toDataURL('image/jpeg', 0.45);
  if (compactUrl.length > MAX_ATTACHMENT_DATA_URL_LEN) {
    throw new Error('Picha ni kubwa sana kuhifadhiwa. Tafadhali chagua picha ndogo zaidi.');
  }
  return compactUrl;
}

export async function processIdAttachmentFile(
  file: File,
): Promise<SafeIdAttachmentResult> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(
      'Faili la kitambulisho lisizidi 5MB. Tafadhali chagua picha au faili lisilozidi 5MB.',
    );
  }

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

  if (
    mime.startsWith('image/') ||
    /\.(jpe?g|png|webp|bmp)$/i.test(safeName)
  ) {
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
