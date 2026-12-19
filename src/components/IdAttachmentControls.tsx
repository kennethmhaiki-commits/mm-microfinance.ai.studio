import React, { useRef, useState } from 'react';
import {
  Camera,
  Crop,
  Download,
  Eye,
  FileBadge2,
  FileText,
  IdCard,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ApplicantIdType } from '../types';
import {
  isImageFileCandidate,
  isPdfAttachmentDataUrl,
  isSafeAttachmentDataUrl,
  processIdAttachmentFile,
  readFileAsDataUrl,
  SafeIdAttachmentResult,
  validateIdFileSize,
} from '../utils/idAttachment';
import { IdAttachmentCropModal } from './IdAttachmentCropModal';

export function getIdTypeLabel(idType?: ApplicantIdType): string {
  if (idType === 'nida') return 'Kitambulisho cha Taifa (NIDA)';
  if (idType === 'employee') return 'Kitambulisho cha Mfanyakazi';
  return 'Kitambulisho';
}

interface IdAttachmentFieldProps {
  idType: ApplicantIdType;
  idNumber: string;
  idAttachmentName: string;
  idAttachmentDataUrl: string;
  onChangeIdType: (val: ApplicantIdType) => void;
  onChangeIdNumber: (val: string) => void;
  onChangeAttachment: (name: string, dataUrl: string) => void;
  requiredAttachment?: boolean;
  errorHighlight?: boolean;
}

export const IdAttachmentField: React.FC<IdAttachmentFieldProps> = ({
  idType,
  idNumber,
  idAttachmentName,
  idAttachmentDataUrl,
  onChangeIdType,
  onChangeIdNumber,
  onChangeAttachment,
  requiredAttachment = false,
  errorHighlight = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [cropPending, setCropPending] = useState<{
    sourceUrl: string;
    fileName: string;
  } | null>(null);

  const hasValidAttachment = isSafeAttachmentDataUrl(idAttachmentDataUrl);
  const isPdf = isPdfAttachmentDataUrl(idAttachmentDataUrl);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    setProcessing(true);
    try {
      validateIdFileSize(file);
      const safeName = (file.name || 'kitambulisho')
        .replace(/[^\w.\-\s()]/g, '_')
        .slice(0, 150);

      if (isImageFileCandidate(file)) {
        const rawDataUrl = await readFileAsDataUrl(file);
        setCropPending({ sourceUrl: rawDataUrl, fileName: safeName });
      } else {
        const result = await processIdAttachmentFile(file);
        onChangeAttachment(result.fileName, result.dataUrl);
        if (!idType) {
          onChangeIdType('nida');
        }
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Imeshindwa kupakia faili la kitambulisho.',
      );
    } finally {
      setProcessing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      if (cameraInputRef.current) {
        cameraInputRef.current.value = '';
      }
    }
  };

  const handleCropConfirm = (result: SafeIdAttachmentResult) => {
    onChangeAttachment(result.fileName, result.dataUrl);
    if (!idType) {
      onChangeIdType('nida');
    }
    setCropPending(null);
  };

  return (
    <div
      className={`p-4 border rounded-xl space-y-3 ${
        errorHighlight && !hasValidAttachment
          ? 'bg-red-50/50 border-red-300'
          : 'bg-slate-50 border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <IdCard className="w-4 h-4 text-emerald-700" />
          <h4 className="text-xs font-bold text-slate-900">
            Kitambulisho cha Mwombaji (NIDA au Kitambulisho cha Mfanyakazi)
            {requiredAttachment ? <span className="text-red-600"> * (Lazima Kuweka)</span> : ''}
          </h4>
        </div>
        <span className="text-[11px] font-medium text-slate-500">
          Picha (JPG/PNG + Kata/Crop) au PDF · Kisizidi 5MB
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Aina ya Kitambulisho{requiredAttachment ? ' *' : ''}
          </label>
          <select
            value={idType}
            onChange={(e) => onChangeIdType(e.target.value as ApplicantIdType)}
            required={requiredAttachment}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
          >
            <option value="">-- Chagua Aina ya Kitambulisho --</option>
            <option value="nida">Kitambulisho cha Taifa (NIDA)</option>
            <option value="employee">Kitambulisho cha Mfanyakazi (Kazi)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Namba ya Kitambulisho ({idType === 'employee' ? 'Mfanyakazi' : 'NIDA / Mfanyakazi'})
            {requiredAttachment ? ' *' : ''}
          </label>
          <input
            type="text"
            value={idNumber}
            onChange={(e) => onChangeIdNumber(e.target.value)}
            required={requiredAttachment}
            placeholder={
              idType === 'employee'
                ? 'Mfano: EMP-2026-0412'
                : 'Mfano: 19900512-12345-00001-20'
            }
            className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
      </div>

      <div>
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf"
          onChange={handleFileChange}
          className="hidden"
        />

        {!hasValidAttachment ? (
          <div
            className={`p-3.5 border-2 border-dashed rounded-lg bg-white space-y-2.5 ${
              errorHighlight ? 'border-red-400' : 'border-slate-300'
            }`}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={processing}
                onClick={() => cameraInputRef.current?.click()}
                className="flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span>
                  {processing ? 'Inafungua picha...' : 'Piga Picha & Kata (Crop)'}
                </span>
              </button>

              <button
                type="button"
                disabled={processing}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Upload className="w-4 h-4 shrink-0 text-emerald-700" />
                <span>
                  {processing
                    ? 'Inachakata faili...'
                    : 'Chagua Picha / PDF kutoka Kifaa'}
                </span>
              </button>
            </div>

            <p className="text-[11px] text-center text-slate-500">
              {requiredAttachment
                ? 'Ukishapiga au kuchagua picha ya kitambulisho, chombo cha kukata (crop) pande zote kitafunguka moja kwa moja kabla ya kuhifadhi (kisizidi 5MB).'
                : 'Ukishapiga picha ya kitambulisho, unaweza kuikata (crop) pande zote katika ukubwa unaofaa kabla ya kuhifadhi (kisizidi 5MB).'}
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-white border border-emerald-200 rounded-lg">
            <div className="flex items-center gap-3 min-w-0">
              {isPdf ? (
                <div className="w-12 h-12 rounded-md bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                  <FileText className="w-6 h-6 text-red-600" />
                </div>
              ) : (
                <img
                  src={idAttachmentDataUrl}
                  alt={idAttachmentName || 'Kitambulisho kilichoambatanishwa'}
                  className="w-20 h-14 object-contain bg-slate-100 rounded-md border border-slate-200 shrink-0"
                />
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">
                  {idAttachmentName || 'kitambulisho_kilichoambatanishwa'}
                </div>
                <div className="text-[11px] text-emerald-700 font-medium flex items-center gap-1 mt-0.5">
                  <FileBadge2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{getIdTypeLabel(idType)} kimeambatanishwa</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isPdf && (
                <button
                  type="button"
                  onClick={() =>
                    setCropPending({
                      sourceUrl: idAttachmentDataUrl,
                      fileName: idAttachmentName || 'kitambulisho.jpg',
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md whitespace-nowrap"
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>Kata (Crop)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Piga Tena</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
              >
                Badilisha
              </button>
              <button
                type="button"
                onClick={() => onChangeAttachment('', '')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-md whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Ondoa</span>
              </button>
            </div>
          </div>
        )}

        {uploadError && (
          <div className="mt-2 p-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg">
            {uploadError}
          </div>
        )}
      </div>

      {cropPending && (
        <IdAttachmentCropModal
          sourceUrl={cropPending.sourceUrl}
          fileName={cropPending.fileName}
          onConfirm={handleCropConfirm}
          onCancel={() => setCropPending(null)}
        />
      )}
    </div>
  );
};

interface IdAttachmentPreviewModalProps {
  applicantName: string;
  phone?: string;
  idType?: ApplicantIdType;
  idNumber?: string;
  attachmentName?: string;
  attachmentDataUrl?: string;
  onClose: () => void;
}

export const IdAttachmentPreviewModal: React.FC<IdAttachmentPreviewModalProps> = ({
  applicantName,
  phone,
  idType,
  idNumber,
  attachmentName,
  attachmentDataUrl,
  onClose,
}) => {
  const safeDataUrl = isSafeAttachmentDataUrl(attachmentDataUrl)
    ? attachmentDataUrl!
    : '';
  const isPdf = isPdfAttachmentDataUrl(safeDataUrl);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full overflow-hidden shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Kitambulisho cha Mwombaji — {applicantName}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {getIdTypeLabel(idType)}
              {idNumber ? ` · Namba: ${idNumber}` : ''}
              {phone ? ` · Simu: ${phone}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-800 rounded-md"
            aria-label="Funga"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 bg-slate-50 space-y-4">
          {!safeDataUrl ? (
            <div className="p-8 bg-white border border-slate-200 rounded-lg text-center text-sm text-slate-600">
              Mwombaji huyu hakuambatanisha nakala ya kitambulisho.
            </div>
          ) : isPdf ? (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <iframe
                src={safeDataUrl}
                title={attachmentName || 'Kitambulisho PDF'}
                className="w-full h-[420px]"
              />
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg p-3 flex items-center justify-center">
              <img
                src={safeDataUrl}
                alt={`Kitambulisho cha ${applicantName}`}
                className="max-h-[460px] w-auto object-contain rounded"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              Faili: <strong className="text-slate-900">{attachmentName || 'kitambulisho'}</strong>
            </div>
            <div className="flex items-center gap-2">
              {safeDataUrl && (
                <a
                  href={safeDataUrl}
                  download={attachmentName || `kitambulisho_${applicantName.replace(/\s+/g, '_')}`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Pakua Kitambulisho</span>
                </a>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                Funga
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const IdPreviewTriggerBadge: React.FC<{
  idType?: ApplicantIdType;
  idNumber?: string;
  hasAttachment: boolean;
  onPreview: () => void;
}> = ({ idType, idNumber, hasAttachment, onPreview }) => {
  if (!hasAttachment && !idNumber && !idType) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
      {(idType || idNumber) && (
        <span className="inline-flex items-center gap-1 text-slate-600 font-mono-num">
          <IdCard className="w-3 h-3 text-slate-400 shrink-0" />
          <span>
            {idType === 'employee'
              ? 'Kitambulisho cha Mfanyakazi'
              : idType === 'nida'
                ? 'NIDA'
                : 'Kitambulisho'}
            {idNumber ? `: ${idNumber}` : ''}
          </span>
        </span>
      )}
      {hasAttachment && (
        <button
          type="button"
          onClick={onPreview}
          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 whitespace-nowrap"
        >
          <Eye className="w-3 h-3" />
          <span>Angalia Kitambulisho</span>
        </button>
      )}
    </div>
  );
};
