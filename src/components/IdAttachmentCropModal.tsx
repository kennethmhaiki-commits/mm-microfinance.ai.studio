import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crop,
  Maximize2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  cropAndCompressIdImage,
  ImageCropRect,
  loadImageElement,
  SafeIdAttachmentResult,
} from '../utils/idAttachment';

interface IdAttachmentCropModalProps {
  sourceUrl: string;
  fileName: string;
  onConfirm: (result: SafeIdAttachmentResult) => void;
  onCancel: () => void;
}

type AspectPreset = 'free' | 'id_card' | 'doc_4_3';
type DragHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

const MIN_CROP_SIZE = 0.08;
const DEFAULT_CROP: ImageCropRect = {
  x: 0.05,
  y: 0.06,
  width: 0.9,
  height: 0.88,
};

function getPresetTargetRatio(preset: AspectPreset): number | null {
  if (preset === 'id_card') return 85.6 / 53.98; // Standard ISO ID-1 / NIDA card (~1.586:1)
  if (preset === 'doc_4_3') return 4 / 3;
  return null;
}

function buildCenteredRatioCrop(
  imgWidth: number,
  imgHeight: number,
  targetPixelRatio: number,
): ImageCropRect {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const margin = 0.92;
  const maxBoxW = safeW * margin;
  const maxBoxH = safeH * margin;

  let boxPxW = maxBoxW;
  let boxPxH = boxPxW / targetPixelRatio;
  if (boxPxH > maxBoxH) {
    boxPxH = maxBoxH;
    boxPxW = boxPxH * targetPixelRatio;
  }

  const width = Math.max(MIN_CROP_SIZE, Math.min(1, boxPxW / safeW));
  const height = Math.max(MIN_CROP_SIZE, Math.min(1, boxPxH / safeH));
  return {
    x: (1 - width) / 2,
    y: (1 - height) / 2,
    width,
    height,
  };
}

export const IdAttachmentCropModal: React.FC<IdAttachmentCropModalProps> = ({
  sourceUrl,
  fileName,
  onConfirm,
  onCancel,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    handle: DragHandle;
    startClientX: number;
    startClientY: number;
    startCrop: ImageCropRect;
    stageWidth: number;
    stageHeight: number;
  } | null>(null);

  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>('free');
  const [crop, setCrop] = useState<ImageCropRect>(DEFAULT_CROP);
  const [enhanceClarity, setEnhanceClarity] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewDims, setPreviewDims] = useState<{ w: number; h: number }>({ w: 800, h: 600 });
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cropError, setCropError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoadingPreview(true);
    setCropError('');

    void loadImageElement(sourceUrl)
      .then((img) => {
        if (cancelled) return;
        const srcW = Math.max(1, img.naturalWidth || img.width || 800);
        const srcH = Math.max(1, img.naturalHeight || img.height || 600);
        const workScale = Math.min(1, 1400 / Math.max(srcW, srcH));
        const drawW = Math.max(1, Math.round(srcW * workScale));
        const drawH = Math.max(1, Math.round(srcH * workScale));
        const swapped = rotationDeg === 90 || rotationDeg === 270;

        const canvas = document.createElement('canvas');
        canvas.width = swapped ? drawH : drawW;
        canvas.height = swapped ? drawW : drawH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setPreviewUrl(sourceUrl);
          setPreviewDims({ w: swapped ? srcH : srcW, h: swapped ? srcW : srcH });
          setLoadingPreview(false);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((rotationDeg * Math.PI) / 180);
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();

        setPreviewUrl(canvas.toDataURL('image/jpeg', 0.9));
        setPreviewDims({ w: canvas.width, h: canvas.height });
        setLoadingPreview(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setCropError(err instanceof Error ? err.message : 'Imeshindwa kupakia picha kwa ajili ya kukata.');
        setLoadingPreview(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sourceUrl, rotationDeg]);

  const handleSelectAspect = (preset: AspectPreset) => {
    setAspectPreset(preset);
    const ratio = getPresetTargetRatio(preset);
    if (ratio) {
      setCrop(buildCenteredRatioCrop(previewDims.w, previewDims.h, ratio));
    } else {
      setCrop(DEFAULT_CROP);
    }
  };

  const handleRotate = (delta: 90 | -90) => {
    setRotationDeg((prev) => (((prev + delta + 360) % 360) as 0 | 90 | 180 | 270));
    const ratio = getPresetTargetRatio(aspectPreset);
    if (ratio) {
      // Preview dimensions swap on 90° rotation
      setCrop(buildCenteredRatioCrop(previewDims.h, previewDims.w, ratio));
    } else {
      setCrop(DEFAULT_CROP);
    }
  };

  const handleResetCrop = () => {
    const ratio = getPresetTargetRatio(aspectPreset);
    if (ratio) {
      setCrop(buildCenteredRatioCrop(previewDims.w, previewDims.h, ratio));
    } else {
      setCrop(DEFAULT_CROP);
    }
  };

  const beginDrag = (handle: DragHandle, e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 10 || rect.height < 10) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Fallback if pointer capture unsupported
    }

    dragRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCrop: { ...crop },
      stageWidth: rect.width,
      stageHeight: rect.height,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;

    const dx = (e.clientX - drag.startClientX) / drag.stageWidth;
    const dy = (e.clientY - drag.startClientY) / drag.stageHeight;
    const s = drag.startCrop;
    const targetPixelRatio = getPresetTargetRatio(aspectPreset);
    // Normalized ratio factor: (normW / normH) = targetPixelRatio * (previewH / previewW)
    const normRatio = targetPixelRatio
      ? (targetPixelRatio * Math.max(1, previewDims.h)) / Math.max(1, previewDims.w)
      : null;

    if (drag.handle === 'move') {
      const nextX = Math.max(0, Math.min(1 - s.width, s.x + dx));
      const nextY = Math.max(0, Math.min(1 - s.height, s.y + dy));
      setCrop({ ...s, x: nextX, y: nextY });
      return;
    }

    let left = s.x;
    let right = s.x + s.width;
    let top = s.y;
    let bottom = s.y + s.height;

    if (drag.handle.includes('w')) {
      left = Math.max(0, Math.min(right - MIN_CROP_SIZE, s.x + dx));
    }
    if (drag.handle.includes('e')) {
      right = Math.min(1, Math.max(left + MIN_CROP_SIZE, s.x + s.width + dx));
    }
    if (drag.handle.includes('n')) {
      top = Math.max(0, Math.min(bottom - MIN_CROP_SIZE, s.y + dy));
    }
    if (drag.handle.includes('s')) {
      bottom = Math.min(1, Math.max(top + MIN_CROP_SIZE, s.y + s.height + dy));
    }

    if (normRatio) {
      const anchorLeft = !drag.handle.includes('w');
      const anchorTop = !drag.handle.includes('n');
      let w = right - left;
      let h = bottom - top;

      if (drag.handle === 'n' || drag.handle === 's') {
        w = h * normRatio;
        const cx = (left + right) / 2;
        left = Math.max(0, cx - w / 2);
        right = Math.min(1, left + w);
        w = right - left;
        h = w / normRatio;
        if (drag.handle === 'n') top = Math.max(0, bottom - h);
        else bottom = Math.min(1, top + h);
      } else if (drag.handle === 'e' || drag.handle === 'w') {
        h = w / normRatio;
        const cy = (top + bottom) / 2;
        top = Math.max(0, cy - h / 2);
        bottom = Math.min(1, top + h);
        h = bottom - top;
        w = h * normRatio;
        if (drag.handle === 'w') left = Math.max(0, right - w);
        else right = Math.min(1, left + w);
      } else {
        // Corner drag with locked ratio
        if (Math.abs(dx) >= Math.abs(dy)) {
          h = w / normRatio;
        } else {
          w = h * normRatio;
        }

        if (anchorLeft) {
          right = Math.min(1, left + w);
          w = right - left;
          h = w / normRatio;
        } else {
          left = Math.max(0, right - w);
          w = right - left;
          h = w / normRatio;
        }

        if (anchorTop) {
          if (top + h > 1) {
            h = 1 - top;
            w = h * normRatio;
            if (anchorLeft) right = Math.min(1, left + w);
            else left = Math.max(0, right - w);
          }
          bottom = top + h;
        } else {
          if (bottom - h < 0) {
            h = bottom;
            w = h * normRatio;
            if (anchorLeft) right = Math.min(1, left + w);
            else left = Math.max(0, right - w);
          }
          top = bottom - h;
        }
      }
    }

    const finalW = Math.max(MIN_CROP_SIZE, Math.min(1, right - left));
    const finalH = Math.max(MIN_CROP_SIZE, Math.min(1, bottom - top));
    setCrop({
      x: Math.max(0, Math.min(1 - finalW, left)),
      y: Math.max(0, Math.min(1 - finalH, top)),
      width: finalW,
      height: finalH,
    });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const estimatedOutputDims = useMemo(() => {
    const rawW = Math.max(1, Math.round(crop.width * previewDims.w));
    const rawH = Math.max(1, Math.round(crop.height * previewDims.h));
    const scale = Math.min(1, 1200 / Math.max(rawW, rawH));
    return {
      w: Math.max(1, Math.round(rawW * scale)),
      h: Math.max(1, Math.round(rawH * scale)),
    };
  }, [crop, previewDims]);

  const handleSaveCropped = async () => {
    setSaving(true);
    setCropError('');
    try {
      const result = await cropAndCompressIdImage({
        sourceUrl,
        fileName,
        crop,
        rotationDeg,
        enhanceClarity,
      });
      onConfirm(result);
    } catch (err) {
      setCropError(
        err instanceof Error ? err.message : 'Imeshindwa kukata na kuhifadhi picha ya kitambulisho.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Kata na Rekebisha Picha ya Kitambulisho"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full overflow-hidden shadow-2xl my-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Crop className="w-4 h-4 text-emerald-700 shrink-0" />
              <span className="truncate">Kata Picha ya Kitambulisho (Pande Zote)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Vuta kingo au pembe 4 kuondoa sehemu zisizohitajika na kukiweka kitambulisho sawa.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            aria-label="Funga"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Toolbar: Aspect Ratio & Rotation */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => handleSelectAspect('free')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                aspectPreset === 'free'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Huru (Pande Zote)
            </button>
            <button
              type="button"
              onClick={() => handleSelectAspect('id_card')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                aspectPreset === 'id_card'
                  ? 'bg-white text-emerald-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Kadi ya NIDA (1.59:1)
            </button>
            <button
              type="button"
              onClick={() => handleSelectAspect('doc_4_3')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                aspectPreset === 'doc_4_3'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Karatasi (4:3)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleRotate(-90)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
              title="Zungusha Kushoto 90°"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>-90°</span>
            </button>
            <button
              type="button"
              onClick={() => handleRotate(90)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
              title="Zungusha Kulia 90°"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>+90°</span>
            </button>
            <button
              type="button"
              onClick={() => setEnhanceClarity((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 ${
                enhanceClarity
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
              title="Boresha mwangaza na ukali wa maandishi ya kitambulisho"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Angaza Maandishi</span>
            </button>
            <button
              type="button"
              onClick={handleResetCrop}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
              title="Rejesha ukubwa wa mwanzo"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Weka Upya</span>
            </button>
          </div>
        </div>

        {/* Interactive Crop Stage */}
        <div
          className="p-4 sm:p-5 bg-slate-900 flex items-center justify-center min-h-[300px] sm:min-h-[380px] max-h-[60vh] overflow-hidden select-none"
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {loadingPreview ? (
            <div className="text-xs text-slate-300">Inapakia picha kwa ajili ya kukata...</div>
          ) : !previewUrl ? (
            <div className="text-xs text-red-300">Imeshindwa kufungua picha.</div>
          ) : (
            <div
              ref={stageRef}
              className="relative inline-block overflow-hidden rounded border border-slate-700 touch-none"
            >
              <img
                src={previewUrl}
                alt="Picha ya kitambulisho kwa ajili ya kukata"
                draggable={false}
                className="block max-h-[52vh] max-w-full w-auto h-auto object-contain pointer-events-none"
                style={
                  enhanceClarity
                    ? { filter: 'contrast(1.12) brightness(1.04) saturate(1.05)' }
                    : undefined
                }
              />

              {/* Active Crop Frame + Outer Scrim */}
              <div
                onPointerDown={(e) => beginDrag('move', e)}
                className="absolute border-2 border-emerald-400 cursor-move touch-none"
                style={{
                  left: `${crop.x * 100}%`,
                  top: `${crop.y * 100}%`,
                  width: `${crop.width * 100}%`,
                  height: `${crop.height * 100}%`,
                  boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.64)',
                }}
              >
                {/* Rule-of-thirds alignment grid */}
                <div className="absolute inset-0 pointer-events-none">
                  <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/30" />
                  <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/30" />
                  <div className="absolute top-1/3 left-0 right-0 h-px bg-white/30" />
                  <div className="absolute top-2/3 left-0 right-0 h-px bg-white/30" />
                </div>

                {/* Top Edge Handle */}
                <div
                  onPointerDown={(e) => beginDrag('n', e)}
                  className="absolute -top-3 left-4 right-4 h-6 flex items-center justify-center cursor-ns-resize touch-none"
                  title="Vuta juu/chini kukata upande wa juu"
                >
                  <div className="w-10 h-1.5 bg-white rounded-full shadow border border-slate-700/40" />
                </div>

                {/* Bottom Edge Handle */}
                <div
                  onPointerDown={(e) => beginDrag('s', e)}
                  className="absolute -bottom-3 left-4 right-4 h-6 flex items-center justify-center cursor-ns-resize touch-none"
                  title="Vuta juu/chini kukata upande wa chini"
                >
                  <div className="w-10 h-1.5 bg-white rounded-full shadow border border-slate-700/40" />
                </div>

                {/* Left Edge Handle */}
                <div
                  onPointerDown={(e) => beginDrag('w', e)}
                  className="absolute top-4 bottom-4 -left-3 w-6 flex items-center justify-center cursor-ew-resize touch-none"
                  title="Vuta kushoto/kulia kukata upande wa kushoto"
                >
                  <div className="w-1.5 h-10 bg-white rounded-full shadow border border-slate-700/40" />
                </div>

                {/* Right Edge Handle */}
                <div
                  onPointerDown={(e) => beginDrag('e', e)}
                  className="absolute top-4 bottom-4 -right-3 w-6 flex items-center justify-center cursor-ew-resize touch-none"
                  title="Vuta kushoto/kulia kukata upande wa kulia"
                >
                  <div className="w-1.5 h-10 bg-white rounded-full shadow border border-slate-700/40" />
                </div>

                {/* 4 Corner Handles (44px-class touch targets) */}
                <div
                  onPointerDown={(e) => beginDrag('nw', e)}
                  className="absolute -top-4 -left-4 w-9 h-9 flex items-center justify-center cursor-nwse-resize touch-none"
                  title="Pembe ya Juu Kushoto"
                >
                  <div className="w-4 h-4 border-t-[3px] border-l-[3px] border-emerald-300 bg-slate-900/50 rounded-tl-sm" />
                </div>

                <div
                  onPointerDown={(e) => beginDrag('ne', e)}
                  className="absolute -top-4 -right-4 w-9 h-9 flex items-center justify-center cursor-nesw-resize touch-none"
                  title="Pembe ya Juu Kulia"
                >
                  <div className="w-4 h-4 border-t-[3px] border-r-[3px] border-emerald-300 bg-slate-900/50 rounded-tr-sm" />
                </div>

                <div
                  onPointerDown={(e) => beginDrag('sw', e)}
                  className="absolute -bottom-4 -left-4 w-9 h-9 flex items-center justify-center cursor-nesw-resize touch-none"
                  title="Pembe ya Chini Kushoto"
                >
                  <div className="w-4 h-4 border-b-[3px] border-l-[3px] border-emerald-300 bg-slate-900/50 rounded-bl-sm" />
                </div>

                <div
                  onPointerDown={(e) => beginDrag('se', e)}
                  className="absolute -bottom-4 -right-4 w-9 h-9 flex items-center justify-center cursor-nwse-resize touch-none"
                  title="Pembe ya Chini Kulia"
                >
                  <div className="w-4 h-4 border-b-[3px] border-r-[3px] border-emerald-300 bg-slate-900/50 rounded-br-sm" />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Info & Save Action */}
        <div className="px-5 py-3.5 bg-white border-t border-slate-200 space-y-2.5">
          {cropError && (
            <div className="p-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {cropError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 tabular-nums">
              <span>Ukubwa wa Picha: </span>
              <strong className="font-mono text-slate-900">
                {estimatedOutputDims.w} × {estimatedOutputDims.h} px
              </strong>
              <span className="mx-1.5 text-slate-400">·</span>
              <span>Mzunguko: {rotationDeg}°</span>
            </div>

            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={onCancel}
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                Ghairi
              </button>
              <button
                type="button"
                disabled={saving || loadingPreview || !previewUrl}
                onClick={() => void handleSaveCropped()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Check className="w-4 h-4" />
                <span>{saving ? 'Inakata na Kuhifadhi...' : 'Kata na Hifadhi Kitambulisho'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
