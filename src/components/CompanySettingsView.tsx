import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  ImagePlus,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { formatFirestoreErrorForUser } from '../services/dataStore';
import { CompanySettings } from '../types';
import {
  isSafeCompanyLogoDataUrl,
  processCompanyLogoFile,
} from '../utils/companyLogo';
import { CompanyLogoImage } from './CompanyLogoImage';
import { CompanyLogoWatermark } from './CompanyLogoWatermark';
import {
  getOfficialApplyUrl,
  OFFICIAL_COMPANY_EMAIL,
  OFFICIAL_DOMAIN,
  OFFICIAL_ORIGIN,
} from '../utils/finance';

interface DomainStatusResponse {
  ok: boolean;
  canonicalDomain: string;
  apexDomain: string;
  canonicalOrigin: string;
  firebaseProjectId: string;
  firebaseAuthDomain: string;
  firestoreDatabaseId: string;
  cloudRunServiceId: string;
  cloudRunRegion: string;
  currentHost: string;
  isServedOnCustomDomain: boolean;
  dns: {
    wwwA: string[];
    wwwCname: string[];
    apexA: string[];
    apexTxt: string[];
    hasAnyDnsRecord: boolean;
    pointsToFirebaseOrGoogleCloud: boolean;
  };
  checkedAt: string;
}

interface CompanySettingsViewProps {
  company: CompanySettings;
  onSave: (updated: CompanySettings) => Promise<void>;
}

export const CompanySettingsView: React.FC<CompanySettingsViewProps> = ({
  company,
  onSave,
}) => {
  const [form, setForm] = useState<CompanySettings>({ ...company });
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [logoProcessing, setLogoProcessing] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [logoInfo, setLogoInfo] = useState('');
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [domainStatus, setDomainStatus] = useState<DomainStatusResponse | null>(null);
  const [checkingDomain, setCheckingDomain] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const checkDomainStatus = useCallback(async () => {
    setCheckingDomain(true);
    try {
      const res = await fetch('/api/domain/status');
      const data = (await res.json()) as DomainStatusResponse;
      if (res.ok && data?.ok) {
        setDomainStatus(data);
      }
    } catch {
      // Non-blocking
    } finally {
      setCheckingDomain(false);
    }
  }, []);

  const lastCompanySignatureRef = useRef<string>('');

  useEffect(() => {
    const sig = JSON.stringify({
      id: company.id,
      companyName: company.companyName,
      contractOrgName: company.contractOrgName,
      district: company.district,
      region: company.region || '',
      phone: company.phone,
      email: company.email || '',
      lenderName: company.lenderName,
      lenderWitnessName: company.lenderWitnessName,
      defaultPenaltyPercent: company.defaultPenaltyPercent,
      paymentChannelsNote: company.paymentChannelsNote || '',
      logoName: company.logoName || '',
      logoDataUrl: company.logoDataUrl || '',
    });
    if (lastCompanySignatureRef.current !== sig) {
      lastCompanySignatureRef.current = sig;
      setForm({ ...company });
    }
  }, [company]);

  useEffect(() => {
    void checkDomainStatus();
  }, [checkDomainStatus]);

  const buildSanitizedCompanyPayload = (source: CompanySettings): CompanySettings => {
    const safeLogoUrl = isSafeCompanyLogoDataUrl(source.logoDataUrl)
      ? source.logoDataUrl
      : '';
    return {
      ...source,
      companyName: source.companyName.trim() || company.companyName || 'MM-MICROFINANCE',
      contractOrgName:
        source.contractOrgName.trim() ||
        company.contractOrgName ||
        'MHAIKI_ONLINE_MICRO-CREDIT',
      district: source.district.trim() || company.district || 'TANDAHIMBA',
      region: (source.region || '').trim(),
      phone: source.phone.trim() || company.phone || '0627583847',
      email: (source.email || '').trim(),
      lenderName: source.lenderName.trim() || company.lenderName || 'Mwanaharusi Said Mzee',
      lenderWitnessName:
        source.lenderWitnessName.trim() || company.lenderWitnessName || 'Kenneth Mhaiki',
      paymentChannelsNote: (source.paymentChannelsNote || '').trim(),
      logoName: safeLogoUrl ? (source.logoName || '').trim().slice(0, 160) : '',
      logoDataUrl: safeLogoUrl,
    };
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setLogoError('');
    setLogoInfo('');
    setErrorMsg('');
    setLogoProcessing(true);
    try {
      const processed = await processCompanyLogoFile(file);
      const nextForm: CompanySettings = {
        ...form,
        logoName: processed.fileName,
        logoDataUrl: processed.dataUrl,
      };
      setForm(nextForm);

      const sanitized = buildSanitizedCompanyPayload(nextForm);
      await onSave(sanitized);
      setLogoInfo(
        `Logo "${processed.fileName}" (${processed.approxKb} KB) imepakiwa na kuhifadhiwa kikamilifu!`,
      );
    } catch (err) {
      const msg =
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : formatFirestoreErrorForUser(err);
      setLogoError(msg || 'Imeshindwa kupakia au kuhifadhi picha ya logo.');
    } finally {
      setLogoProcessing(false);
    }
  };

  const handleRemoveLogo = async () => {
    setLogoError('');
    setLogoInfo('');
    setErrorMsg('');
    setLogoProcessing(true);
    try {
      const nextForm: CompanySettings = {
        ...form,
        logoName: '',
        logoDataUrl: '',
      };
      setForm(nextForm);
      await onSave(buildSanitizedCompanyPayload(nextForm));
      setLogoInfo('Logo imeondolewa na mabadiliko yamehifadhiwa.');
    } catch (err) {
      setLogoError(formatFirestoreErrorForUser(err));
    } finally {
      setLogoProcessing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSavedNotice(false);

    if (
      form.companyName.trim().length < 2 ||
      form.contractOrgName.trim().length < 2 ||
      form.district.trim().length < 2 ||
      form.lenderName.trim().length < 2 ||
      form.lenderWitnessName.trim().length < 2
    ) {
      setErrorMsg(
        'Jina la kampuni, taasisi ya mkataba, wilaya, mkopeshaji na shahidi lazima viwe na angalau herufi 2.',
      );
      return;
    }

    if (form.phone.trim().length < 5) {
      setErrorMsg('Tafadhali weka namba sahihi ya simu ya ofisi (angalau tarakimu 5).');
      return;
    }

    const safeLogoUrl = isSafeCompanyLogoDataUrl(form.logoDataUrl)
      ? form.logoDataUrl
      : '';

    setSaving(true);
    try {
      await onSave({
        ...form,
        companyName: form.companyName.trim(),
        contractOrgName: form.contractOrgName.trim(),
        district: form.district.trim(),
        region: (form.region || '').trim(),
        phone: form.phone.trim(),
        email: (form.email || '').trim(),
        lenderName: form.lenderName.trim(),
        lenderWitnessName: form.lenderWitnessName.trim(),
        paymentChannelsNote: (form.paymentChannelsNote || '').trim(),
        logoName: safeLogoUrl ? (form.logoName || '').trim().slice(0, 160) : '',
        logoDataUrl: safeLogoUrl,
      });
      setLogoInfo('');
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setErrorMsg(formatFirestoreErrorForUser(err));
    } finally {
      setSaving(false);
    }
  };

  const hasValidLogo = isSafeCompanyLogoDataUrl(form.logoDataUrl);

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-lg font-bold text-slate-900">
          Hariri Taarifa za Kampuni
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Mabadiliko haya yataonekana moja kwa moja kwenye mfumo, risiti za malipo, na mikataba ya mikopo
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="relative overflow-hidden bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <CompanyLogoWatermark
          logoDataUrl={form.logoDataUrl}
          companyName={form.companyName}
          variant="card"
        />
        {/* Company Logo Uploader */}
        <div className="relative z-10 p-4 bg-slate-50/90 border border-slate-200 rounded-xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-20 h-20 rounded-full bg-white border border-slate-300 flex items-center justify-center overflow-hidden p-0.5 shrink-0 shadow-sm">
                <CompanyLogoImage
                  logoDataUrl={form.logoDataUrl}
                  alt={`Logo ya ${form.companyName || 'MM-MICROFINANCE'}`}
                  className="w-full h-full object-contain rounded-full"
                />
              </div>

              <div className="min-w-0 space-y-1">
                <div className="text-sm font-semibold text-slate-900">
                  Logo ya Kampuni
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Pakia picha ya logo (PNG, JPG, WEBP au SVG — isizidi 5MB). Inahifadhiwa moja kwa moja na kuonekana kwenye kichwa cha mfumo, ukurasa wa kuingia, risiti, mikataba na ripoti za PDF.
                </p>
                {hasValidLogo && form.logoName ? (
                  <div className="text-[11px] font-medium text-emerald-700 truncate">
                    Faili: {form.logoName}
                  </div>
                ) : (
                  <div className="text-[11px] font-medium text-emerald-700">
                    Inatumia Logo Rasmi ya MM-MICROFINANCE
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*,.png,.jpg,.jpeg,.webp,.svg"
                onChange={(e) => void handleLogoFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={logoProcessing || saving}
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60 whitespace-nowrap"
              >
                <ImagePlus className="w-4 h-4" />
                <span>
                  {logoProcessing
                    ? 'Inapakia na kuhifadhi...'
                    : hasValidLogo
                      ? 'Badilisha Logo'
                      : 'Pakia Logo'}
                </span>
              </button>

              {hasValidLogo && (
                <button
                  type="button"
                  disabled={logoProcessing || saving}
                  onClick={() => void handleRemoveLogo()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg disabled:opacity-60 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Ondoa</span>
                </button>
              )}
            </div>
          </div>

          {logoError && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {logoError}
            </div>
          )}

          {logoInfo && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-800">
              {logoInfo}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Jina la Kampuni *
            </label>
            <input
              type="text"
              value={form.companyName}
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Jina la Taasisi Kwenye Mkataba *
            </label>
            <input
              type="text"
              value={form.contractOrgName}
              onChange={(e) => setForm({ ...form, contractOrgName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Wilaya *
            </label>
            <input
              type="text"
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Mtaa / Mkoa (Location)
            </label>
            <input
              type="text"
              value={form.region || ''}
              onChange={(e) => setForm({ ...form, region: e.target.value })}
              placeholder="Mfano: MTAA WA AMANI-MTWARA"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Simu ya Ofisi *
            </label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Barua Pepe (Email)
            </label>
            <input
              type="email"
              value={form.email || ''}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder={OFFICIAL_COMPANY_EMAIL}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Jina la Mkopeshaji (Kwenye Mkataba) *
            </label>
            <input
              type="text"
              value={form.lenderName}
              onChange={(e) => setForm({ ...form, lenderName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Shahidi wa Mkopeshaji *
            </label>
            <input
              type="text"
              value={form.lenderWitnessName}
              onChange={(e) => setForm({ ...form, lenderWitnessName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Asilimia Chaguo ya Adhabu Ikichelewa (%)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={form.defaultPenaltyPercent}
              onChange={(e) =>
                setForm({ ...form, defaultPenaltyPercent: Number(e.target.value) || 0 })
              }
              className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Maelezo ya Njia za Malipo
            </label>
            <input
              type="text"
              value={form.paymentChannelsNote || ''}
              onChange={(e) => setForm({ ...form, paymentChannelsNote: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
          {savedNotice ? (
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
              <span>Taarifa za kampuni zimehifadhiwa kikamilifu.</span>
            </div>
          ) : (
            <span />
          )}

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60"
          >
            {saving ? 'Inahifadhi...' : 'Hifadhi Taarifa za Kampuni'}
          </button>
        </div>
      </form>

      {/* Official Domain & Firebase + Google Cloud Deployment Center */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Globe className="w-4 h-4 text-emerald-700" />
              <span>Muunganiko wa Domain Rasmi ({OFFICIAL_DOMAIN}) — Firebase &amp; Google Cloud</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Faili za Firebase Hosting, Cloud Run, CORS, na redirect ya domain zimeandaliwa; kagua DNS na uunganishe domain kwenye Firebase Console.
            </p>
          </div>
          <button
            type="button"
            disabled={checkingDomain}
            onClick={() => void checkDomainStatus()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingDomain ? 'animate-spin' : ''}`} />
            <span>Kagua Hali ya DNS</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="text-slate-500">Anwani Kuu ya Mfumo</div>
            <div className="font-mono-num font-semibold text-slate-900 mt-1 break-all">
              {OFFICIAL_ORIGIN}
            </div>
          </div>
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
            <div className="text-emerald-700">Link ya Maombi Mtandaoni</div>
            <div className="font-mono-num font-semibold text-emerald-900 mt-1 break-all">
              {getOfficialApplyUrl()}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="text-slate-500 flex items-center gap-1">
              <Server className="w-3.5 h-3.5 text-slate-500" />
              <span>Firebase &amp; Cloud Run</span>
            </div>
            <div className="font-mono-num font-semibold text-slate-900 mt-1">
              {domainStatus?.firebaseProjectId || 'key-reality-n5gvv'} · {domainStatus?.cloudRunRegion || 'europe-west1'}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="text-slate-500 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
              <span>Hali ya DNS ({OFFICIAL_DOMAIN})</span>
            </div>
            <div
              className={`font-semibold mt-1 ${
                domainStatus?.isServedOnCustomDomain || domainStatus?.dns?.pointsToFirebaseOrGoogleCloud
                  ? 'text-emerald-700'
                  : 'text-amber-700'
              }`}
            >
              {domainStatus?.isServedOnCustomDomain
                ? 'Imeunganishwa & Inafanya Kazi Moja kwa Moja'
                : domainStatus?.dns?.pointsToFirebaseOrGoogleCloud
                  ? 'DNS Imeelekezwa Firebase/Google Cloud'
                  : domainStatus?.dns?.hasAnyDnsRecord
                    ? `Rekodi za DNS zipo (${domainStatus.dns.wwwA.join(', ') || domainStatus.dns.wwwCname.join(', ') || domainStatus.dns.apexA.join(', ')}) — bado zinahamia`
                    : 'Inasubiri Kuwekwa Rekodi za DNS kwa Msajili wa Domain'}
            </div>
          </div>
        </div>

        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-900">
              Hatua za Kumalizia Muunganiko wa Domain (Firebase Hosting + Cloud Run + DNS)
            </span>
            <button
              type="button"
              onClick={() => {
                const cmd = `gcloud run deploy mm-microfinance-web --source . --region europe-west1 --project key-reality-n5gvv --allow-unauthenticated && npm run build && firebase deploy --only hosting,firestore:rules --project key-reality-n5gvv`;
                void navigator.clipboard.writeText(cmd).then(() => {
                  setCopiedCmd(true);
                  setTimeout(() => setCopiedCmd(false), 2000);
                });
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap"
            >
              {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCmd ? 'Amri Imenakiliwa' : 'Nakili Amri ya Deploy'}</span>
            </button>
          </div>
          <ol className="list-decimal list-inside space-y-1.5 text-slate-700">
            <li>
              <strong>Deploy kwenda Google Cloud Run &amp; Firebase Hosting:</strong> Tumia mradi{' '}
              <code className="font-mono-num text-slate-900">key-reality-n5gvv</code> (eneo{' '}
              <code className="font-mono-num text-slate-900">europe-west1</code>) kwa kutumia{' '}
              <code className="font-mono-num text-slate-900">firebase.json</code> na{' '}
              <code className="font-mono-num text-slate-900">Dockerfile</code> zilizotayarishwa.
            </li>
            <li>
              <strong>Ongeza Custom Domain kwenye Firebase Console:</strong> Fungua{' '}
              <em>Firebase Hosting → Add custom domain</em>, ingiza{' '}
              <code className="font-mono-num text-slate-900">www.mm-microfinance.co.tz</code> na{' '}
              <code className="font-mono-num text-slate-900">mm-microfinance.co.tz</code>, kisha weka rekodi za{' '}
              <strong>TXT</strong> na <strong>A / CNAME</strong> zitakazotolewa kwenye DNS ya msajili wako wa{' '}
              <code className="font-mono-num text-slate-900">.co.tz</code>.
            </li>
            <li>
              <strong>Idhinisha Domain ya Kuingia (Google Sign-In):</strong> Kwenye{' '}
              <em>Firebase Authentication → Settings → Authorized domains</em> (na{' '}
              <em>Google Cloud OAuth</em>), ongeza{' '}
              <code className="font-mono-num text-slate-900">www.mm-microfinance.co.tz</code> na{' '}
              <code className="font-mono-num text-slate-900">mm-microfinance.co.tz</code> ili kuingia na Gmail/Google kufanye kazi moja kwa moja.
            </li>
          </ol>
        </div>
      </section>
    </div>
  );
};
