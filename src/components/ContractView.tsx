import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Download,
  ExternalLink,
  FileText,
  Printer,
  SlidersHorizontal,
} from 'lucide-react';
import { CompanySettings, Customer, Loan } from '../types';
import { downloadLoanContractPdf } from '../services/pdfStatement';
import { CompanyLogoImage } from './CompanyLogoImage';
import { CompanyLogoWatermark } from './CompanyLogoWatermark';
import { OfficeStamp } from './OfficeStamp';
import {
  buildSwahiliContractHtml,
  calculateLoan,
  ContractOptions,
  formatDateSW,
  formatOfficeContractAddress,
  formatTZS,
  getContractNumber,
  getProcessingFeeText,
  numberToSwahiliWords,
  OFFICIAL_COMPANY_EMAIL,
  todayISO,
} from '../utils/finance';

const UPLOADED_PDF_PATH = '/assets/aistudio/02_Mkataba_wa_Mkopo_Loan_Agreement_d6c86da6.pdf';

interface ContractViewProps {
  customers: Customer[];
  loans: Loan[];
  company: CompanySettings;
  preselectedLoanId?: string | null;
  onExit?: () => void;
}

export const ContractView: React.FC<ContractViewProps> = ({
  customers,
  loans,
  company,
  preselectedLoanId,
  onExit,
}) => {
  const [viewMode, setViewMode] = useState<'filled' | 'original_pdf'>('filled');
  const [selectedLoanId, setSelectedLoanId] = useState(
    preselectedLoanId || loans[0]?.id || '',
  );
  const [showCustomize, setShowCustomize] = useState(false);

  // Editable contract details before print/export
  const [customContractNo, setCustomContractNo] = useState('');
  const [customOfficeAddress, setCustomOfficeAddress] = useState('');
  const [customBorrowerWorkLocation, setCustomBorrowerWorkLocation] = useState('');
  const [customDisbursement, setCustomDisbursement] = useState('');
  const [customPurpose, setCustomPurpose] = useState('');
  const [customProcessingFee, setCustomProcessingFee] = useState('');
  const [customOtherFees, setCustomOtherFees] = useState('HAKUNA');
  const [customInstallmentPeriod, setCustomInstallmentPeriod] = useState('');
  const [customCollateralValue, setCustomCollateralValue] = useState('');
  const [customWitnessId, setCustomWitnessId] = useState('');
  const [customGraceDays, setCustomGraceDays] = useState('3');
  const [customPenaltyRate, setCustomPenaltyRate] = useState('8');
  const [customPenaltyPeriodUnit, setCustomPenaltyPeriodUnit] = useState('');
  const [customDefaultDays, setCustomDefaultDays] = useState('60');
  const [customLenderRole, setCustomLenderRole] = useState('Afisa Mkopeshaji');
  const [includeScheduleAttachment, setIncludeScheduleAttachment] = useState(true);

  useEffect(() => {
    if (preselectedLoanId) {
      setSelectedLoanId(preselectedLoanId);
      setViewMode('filled');
    } else if (!selectedLoanId && loans[0]) {
      setSelectedLoanId(loans[0].id);
    }
  }, [preselectedLoanId, loans, selectedLoanId]);

  const rawSelectedLoan = useMemo(
    () => loans.find((l) => l.id === selectedLoanId) || loans[0] || null,
    [loans, selectedLoanId],
  );

  const rawSelectedCustomer = useMemo(
    () =>
      rawSelectedLoan
        ? customers.find((c) => c.id === rawSelectedLoan.customerId) || null
        : null,
    [customers, rawSelectedLoan],
  );

  const isBlankTemplateMode = !rawSelectedLoan || !rawSelectedCustomer;

  // Fallback template record when no loan is registered yet so the new contract always renders
  const effectiveLoan: Loan = useMemo(() => {
    if (rawSelectedLoan) return rawSelectedLoan;
    const today = todayISO();
    return {
      id: 'loan_2026_MFANO',
      ownerId: company.ownerId || 'local',
      customerId: 'cust_template',
      loanTypeName: 'Mkopo wa Biashara (Mwezi)',
      principal: 200000,
      interestType: 'flat',
      interestValue: 20,
      totalInterest: 40000,
      penaltyPercent: 8,
      penaltyApplied: 0,
      frequency: 'monthly',
      durationCount: 3,
      startDate: today,
      endDate: today,
      totalDue: 240000,
      totalPaidPrincipal: 0,
      totalPaidInterest: 0,
      totalPaidPenalty: 0,
      status: 'active',
      collateral: '',
      notes: '',
    };
  }, [rawSelectedLoan, company.ownerId]);

  const effectiveCustomer: Customer = useMemo(() => {
    if (rawSelectedCustomer) return rawSelectedCustomer;
    return {
      id: 'cust_template',
      ownerId: company.ownerId || 'local',
      fullName: '[Jina Kamili la Mkopaji]',
      phone: '[Namba ya Simu ya Mkopaji]',
      idNumber: '[Namba ya NIDA]',
      street: '[Mtaa]',
      district: company.district || 'TANDAHIMBA',
      occupation: '[Shughuli ya Mkopaji]',
      witnessName: '[Jina Kamili la Mdhamini]',
      witnessPhone: '[Simu ya Mdhamini]',
      witnessStreet: '[Mtaa]',
      witnessDistrict: company.district || 'TANDAHIMBA',
      collateral: '',
    };
  }, [rawSelectedCustomer, company.ownerId, company.district]);

  // Reset per-loan editable defaults whenever selected loan changes
  useEffect(() => {
    setCustomContractNo(
      rawSelectedLoan ? getContractNumber(rawSelectedLoan.id) : 'MM2026/',
    );
    setCustomOfficeAddress(formatOfficeContractAddress(company));
    setCustomBorrowerWorkLocation(
      rawSelectedCustomer
        ? `${rawSelectedCustomer.street || ''}${rawSelectedCustomer.street && rawSelectedCustomer.district ? ', ' : ''}${rawSelectedCustomer.district || ''}`
        : '',
    );
    setCustomProcessingFee(
      rawSelectedLoan ? getProcessingFeeText(rawSelectedLoan.principal) : 'TZS 1,000',
    );
    setCustomOtherFees('HAKUNA');
    setCustomInstallmentPeriod(
      rawSelectedLoan
        ? rawSelectedLoan.frequency === 'weekly'
          ? 'kila wiki'
          : 'kila mwezi'
        : 'kila siku / kila wiki / kila mwezi',
    );
    setCustomPenaltyRate(String(rawSelectedLoan?.penaltyPercent || 8));
    setCustomPenaltyPeriodUnit(
      rawSelectedLoan
        ? rawSelectedLoan.frequency === 'weekly'
          ? 'wiki'
          : 'mwezi'
        : 'siku / wiki / mwezi',
    );
    setCustomPurpose(
      rawSelectedLoan?.notes?.trim() || rawSelectedCustomer?.occupation?.trim() || '',
    );
    setCustomDisbursement(
      rawSelectedCustomer?.bankName && rawSelectedCustomer?.bankAccountNumber
        ? `Akaunti ya Benki (${rawSelectedCustomer.bankName} - ${rawSelectedCustomer.bankAccountNumber}) / Huduma ya Malipo ya Simu / Njia Rasmi`
        : `Akaunti ya Benki / Huduma ya Malipo ya Simu / Njia Rasmi (${company.paymentChannelsNote || 'M-Pesa / Tigo Pesa / Benki'})`,
    );
    setCustomCollateralValue('');
    setCustomWitnessId('');
    setCustomGraceDays('3');
    setCustomDefaultDays('60');
  }, [
    rawSelectedLoan,
    rawSelectedCustomer,
    company,
    company.paymentChannelsNote,
  ]);

  const contractOptions: ContractOptions = useMemo(
    () => ({
      contractNo: customContractNo.trim() || undefined,
      officeAddressText: customOfficeAddress.trim() || undefined,
      borrowerWorkLocation: customBorrowerWorkLocation.trim() || undefined,
      disbursementMethod: customDisbursement.trim() || undefined,
      loanPurpose: customPurpose.trim() || undefined,
      processingFeeText: customProcessingFee.trim() || undefined,
      otherFeesText: customOtherFees.trim() || undefined,
      installmentPeriodLabel: customInstallmentPeriod.trim() || undefined,
      gracePeriodDays: Number(customGraceDays) >= 0 ? Number(customGraceDays) : 3,
      penaltyRatePercent:
        customPenaltyRate !== '' && Number(customPenaltyRate) >= 0
          ? Number(customPenaltyRate)
          : effectiveLoan.penaltyPercent || 8,
      penaltyPeriodUnit: customPenaltyPeriodUnit.trim() || undefined,
      defaultDaysThreshold: Number(customDefaultDays) >= 1 ? Number(customDefaultDays) : 60,
      collateralValueText: customCollateralValue.trim() || undefined,
      witnessIdNumber: customWitnessId.trim() || undefined,
      lenderRoleTitle: customLenderRole.trim() || undefined,
      includeScheduleAttachment,
    }),
    [
      customContractNo,
      customOfficeAddress,
      customBorrowerWorkLocation,
      customDisbursement,
      customPurpose,
      customProcessingFee,
      customOtherFees,
      customInstallmentPeriod,
      customGraceDays,
      customPenaltyRate,
      customPenaltyPeriodUnit,
      customDefaultDays,
      customCollateralValue,
      customWitnessId,
      customLenderRole,
      includeScheduleAttachment,
      effectiveLoan.penaltyPercent,
    ],
  );

  const handleDownloadHtml = () => {
    const html = buildSwahiliContractHtml(
      effectiveLoan,
      effectiveCustomer,
      company,
      contractOptions,
    );
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Mkataba_${effectiveCustomer.fullName.replace(/[^a-zA-Z0-9_-]+/g, '_')}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = () => {
    void downloadLoanContractPdf({
      loan: effectiveLoan,
      customer: effectiveCustomer,
      company,
      options: contractOptions,
    }).catch((err) => {
      console.error('[Contract PDF Download]', err);
    });
  };

  const companyName = company.companyName || 'MM MICROFINANCE';
  const officeAddress =
    contractOptions.officeAddressText || formatOfficeContractAddress(company);
  const companyPhone = company.phone || '0627583847';
  const companyEmail = company.email || OFFICIAL_COMPANY_EMAIL;

  const contractNo =
    contractOptions.contractNo ||
    (isBlankTemplateMode ? 'MM2026/' : getContractNumber(effectiveLoan.id));
  const freqPeriodUnit = effectiveLoan.frequency === 'weekly' ? 'wiki' : 'mwezi';
  const freqScheduleLabel =
    contractOptions.installmentPeriodLabel ||
    (isBlankTemplateMode
      ? 'kila siku / kila wiki / kila mwezi'
      : effectiveLoan.frequency === 'weekly'
        ? 'kila wiki'
        : 'kila mwezi');
  const durationUnitCaps = effectiveLoan.frequency === 'weekly' ? 'WIKI' : 'MIEZI';
  const penaltyRate =
    contractOptions.penaltyRatePercent ?? (effectiveLoan.penaltyPercent || 8);
  const penaltyPeriodUnit =
    contractOptions.penaltyPeriodUnit ||
    (isBlankTemplateMode ? 'siku / wiki / mwezi' : freqPeriodUnit);
  const graceDays = contractOptions.gracePeriodDays ?? 3;
  const defaultDays = contractOptions.defaultDaysThreshold ?? 60;
  const interestPctDisplay = isBlankTemplateMode
    ? '20%'
    : effectiveLoan.interestType === 'fixed_amount'
      ? `${Math.round((effectiveLoan.totalInterest / Math.max(1, effectiveLoan.principal)) * 100)}%`
      : `${effectiveLoan.interestValue}%`;
  const interestMethodLabel = isBlankTemplateMode
    ? 'Salio LISILOPUNGUA / Riba Maalum'
    : effectiveLoan.interestType === 'reducing'
      ? 'Salio LINALOPUNGUA (Reducing Balance)'
      : effectiveLoan.interestType === 'fixed_amount'
        ? 'Riba Maalum (Fixed Amount)'
        : 'Salio LISILOPUNGUA / Riba Maalum';

  const disbursementMethod =
    contractOptions.disbursementMethod ||
    `Akaunti ya Benki / Huduma ya Malipo ya Simu / Njia Rasmi (${company.paymentChannelsNote || 'M-Pesa / Tigo Pesa / Benki'})`;

  const loanPurpose =
    contractOptions.loanPurpose ||
    (isBlankTemplateMode
      ? '[Lengo la Mkopo: mfano mtaji wa biashara / mahitaji binafsi]'
      : effectiveLoan.notes?.trim() ||
        effectiveCustomer.occupation?.trim() ||
        'mtaji wa biashara / mahitaji binafsi');

  const workLocationDisplay =
    contractOptions.borrowerWorkLocation ||
    `${effectiveCustomer.street || '....................'}, ${effectiveCustomer.district || '....................'}`;
  const otherFeesDisplay = contractOptions.otherFeesText || 'HAKUNA';

  const collateralText =
    effectiveLoan.collateral ||
    effectiveCustomer.collateral ||
    (isBlankTemplateMode
      ? '[................................................, vifaa vilivyoorodheshwa kwenye fomu ya dhamana, au hati]'
      : 'Vifaa vilivyoorodheshwa kwenye fomu ya dhamana, au hati');

  const collateralValDisplay =
    contractOptions.collateralValueText || '..............................';
  const witnessIdDisplay =
    contractOptions.witnessIdNumber || '........................';
  const lenderNameAndRole = contractOptions.lenderRoleTitle
    ? `${company.lenderName} (${contractOptions.lenderRoleTitle})`
    : company.lenderName;

  const scheduleRows = useMemo(() => {
    if (!includeScheduleAttachment || isBlankTemplateMode) return [];
    return calculateLoan(
      effectiveLoan.principal,
      effectiveLoan.interestType,
      effectiveLoan.interestValue,
      effectiveLoan.frequency,
      effectiveLoan.durationCount,
      effectiveLoan.startDate,
    ).schedule;
  }, [includeScheduleAttachment, isBlankTemplateMode, effectiveLoan]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Mkataba wa Mkopo (Loan Agreement)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Nyaraka Rasmi ya Uendeshaji — Sheria ya Huduma Ndogo za Fedha, 2018 (Tanzania)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-200 hover:bg-slate-300 rounded-lg whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Ondoka / Rudi</span>
            </button>
          )}

          <div className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('filled')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'filled'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mkataba wa Mteja
            </button>
            <button
              type="button"
              onClick={() => setViewMode('original_pdf')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'original_pdf'
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Fomu Halisi PDF
            </button>
          </div>

          {viewMode === 'filled' && loans.length > 0 && (
            <select
              value={effectiveLoan.id}
              onChange={(e) => setSelectedLoanId(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg max-w-[250px]"
            >
              {loans.map((l) => {
                const cust = customers.find((c) => c.id === l.customerId);
                return (
                  <option key={l.id} value={l.id}>
                    {cust?.fullName || 'Mteja'} — {formatTZS(l.principal)} ({formatDateSW(l.startDate)})
                  </option>
                );
              })}
            </select>
          )}

          {viewMode === 'filled' && (
            <>
              <button
                type="button"
                onClick={() => setShowCustomize((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg whitespace-nowrap ${
                  showCustomize
                    ? 'bg-blue-50 text-blue-900 border-blue-300'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Hariri Vipengele</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
              >
                <FileText className="w-4 h-4" />
                <span>Pakua PDF</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadHtml}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>HTML</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>Chapisha Mkataba</span>
              </button>
            </>
          )}
        </div>
      </div>

      {viewMode === 'original_pdf' ? (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-700">
              <strong className="text-slate-900">Fomu Halisi ya Mkataba (PDF Uliyopakia):</strong>{' '}
              Nyaraka ya kurasa 3 kulingana na Sheria ya Huduma Ndogo za Fedha, 2018 (Tanzania)
            </div>
            <div className="flex items-center gap-2">
              <a
                href={UPLOADED_PDF_PATH}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Fungua PDF</span>
              </a>
              <a
                href={UPLOADED_PDF_PATH}
                download="Mkataba_wa_Mkopo_MM_Microfinance.pdf"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-md hover:bg-emerald-700"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Pakua Fomu Halisi (PDF)</span>
              </a>
            </div>
          </div>
          <iframe
            title="Fomu Halisi ya Mkataba wa Mkopo (PDF)"
            src={UPLOADED_PDF_PATH}
            className="w-full h-[78vh] min-h-[600px] border-0 bg-slate-100"
          />
        </section>
      ) : (
        <>
          {isBlankTemplateMode && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950 no-print">
              Bado hujasajili mkopo wowote kwa sasa — unaona kiolezo kipya cha Mkataba wa Mkopo (Sheria ya Huduma Ndogo za Fedha, 2018). Ukisajili mteja na mkopo, taarifa zake zitajaa zenyewe moja kwa moja.
            </div>
          )}

          {showCustomize && (
            <section className="bg-white border border-blue-200 rounded-xl p-5 space-y-4 no-print">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Marekebisho ya Haraka Kabla ya Kuchapisha / Kupakua Mkataba
                </h3>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeScheduleAttachment}
                    onChange={(e) => setIncludeScheduleAttachment(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Ambatanisha Jedwali la Marejesho &amp; Key Facts Statement</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Namba ya Mkataba</label>
                  <input
                    type="text"
                    value={customContractNo}
                    onChange={(e) => setCustomContractNo(e.target.value)}
                    placeholder="MM2026/..."
                    className="w-full px-3 py-1.5 font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Ada ya Uchakataji (Kifungu 2.2)
                  </label>
                  <input
                    type="text"
                    value={customProcessingFee}
                    onChange={(e) => setCustomProcessingFee(e.target.value)}
                    placeholder="TZS 1,000"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Thamani ya Dhamana (TZS, Kifungu 5.1)
                  </label>
                  <input
                    type="text"
                    value={customCollateralValue}
                    onChange={(e) => setCustomCollateralValue(e.target.value)}
                    placeholder="Mfano: 500,000"
                    className="w-full px-3 py-1.5 font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Kitambulisho cha Mdhamini (5.3)
                  </label>
                  <input
                    type="text"
                    value={customWitnessId}
                    onChange={(e) => setCustomWitnessId(e.target.value)}
                    placeholder="Namba ya NIDA ya Mdhamini"
                    className="w-full px-3 py-1.5 font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Muda wa Neema (Siku, Kifungu 4.1)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={customGraceDays}
                    onChange={(e) => setCustomGraceDays(e.target.value)}
                    className="w-full px-3 py-1.5 font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Adhabu ya Kuchelewa (%, Kifungu 4.1)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={customPenaltyRate}
                    onChange={(e) => setCustomPenaltyRate(e.target.value)}
                    className="w-full px-3 py-1.5 font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Siku za Uvunjaji (Kifungu 6.1)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={customDefaultDays}
                    onChange={(e) => setCustomDefaultDays(e.target.value)}
                    className="w-full px-3 py-1.5 font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Cheo cha Mwakilishi wa Mkopesha
                  </label>
                  <input
                    type="text"
                    value={customLenderRole}
                    onChange={(e) => setCustomLenderRole(e.target.value)}
                    placeholder="Afisa Mkopeshaji"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">
                    Anwani Kamili ya Ofisi (Mkopesha)
                  </label>
                  <input
                    type="text"
                    value={customOfficeAddress}
                    onChange={(e) => setCustomOfficeAddress(e.target.value)}
                    placeholder="Kata/AMANI, TANDAHIMBA, MTWARA"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">
                    Eneo la Shughuli ya Mkopaji
                  </label>
                  <input
                    type="text"
                    value={customBorrowerWorkLocation}
                    onChange={(e) => setCustomBorrowerWorkLocation(e.target.value)}
                    placeholder="Eneo la biashara / kazi"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Tozo Nyingine (Kifungu 2.2)
                  </label>
                  <input
                    type="text"
                    value={customOtherFees}
                    onChange={(e) => setCustomOtherFees(e.target.value)}
                    placeholder="HAKUNA"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Kipindi cha Rejesho (Kifungu 3.2)
                  </label>
                  <input
                    type="text"
                    value={customInstallmentPeriod}
                    onChange={(e) => setCustomInstallmentPeriod(e.target.value)}
                    placeholder="kila siku / kila wiki / kila mwezi"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Kipindi cha Adhabu (Kifungu 4.1)
                  </label>
                  <input
                    type="text"
                    value={customPenaltyPeriodUnit}
                    onChange={(e) => setCustomPenaltyPeriodUnit(e.target.value)}
                    placeholder="siku / wiki / mwezi"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">
                    Njia ya Utoaji Fedha (Kifungu 1.2)
                  </label>
                  <input
                    type="text"
                    value={customDisbursement}
                    onChange={(e) => setCustomDisbursement(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">
                    Lengo la Mkopo (Kifungu 1.3)
                  </label>
                  <input
                    type="text"
                    value={customPurpose}
                    onChange={(e) => setCustomPurpose(e.target.value)}
                    placeholder="Mtaji wa biashara / mahitaji binafsi"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </section>
          )}

          {/* Printable Legal Contract Document matching Sheria ya Huduma Ndogo za Fedha, 2018 */}
          <article
            id="printable-contract"
            className="relative overflow-hidden print-only-area bg-white border border-slate-200 rounded-xl p-7 md:p-12 max-w-4xl mx-auto text-slate-800 leading-relaxed text-[13.5px]"
          >
            <CompanyLogoWatermark
              logoDataUrl={company.logoDataUrl}
              companyName={companyName}
              variant="card"
            />
            {/* Running Header */}
            <div className="relative z-10 flex items-center justify-between gap-4 pb-3 border-b border-slate-300 mb-5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-12 h-12 rounded-full bg-white border border-slate-200 p-0.5 flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
                  <CompanyLogoImage
                    logoDataUrl={company.logoDataUrl}
                    alt={`Logo ya ${companyName}`}
                    className="w-full h-full object-contain rounded-full"
                  />
                </div>
              </div>
              <div className="text-right text-[11px] text-slate-500">
                [{companyName}] &nbsp;|&nbsp; Mkataba wa Mkopo (Loan Agreement)
              </div>
            </div>

            {/* Summary Table */}
            <table className="w-full border-collapse border border-slate-300 text-[13px] mb-5">
              <tbody>
                <tr>
                  <td className="w-1/3 border border-slate-300 bg-slate-50 px-3 py-2 font-semibold text-slate-900">
                    Namba ya Mkataba:
                  </td>
                  <td className="border border-slate-300 px-3 py-2 font-mono-num font-bold text-slate-900">
                    {contractNo}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold text-slate-900">
                    Tarehe ya Mkataba:
                  </td>
                  <td className="border border-slate-300 px-3 py-2 font-semibold text-slate-900">
                    {isBlankTemplateMode ? '[Tarehe]' : formatDateSW(effectiveLoan.startDate)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold text-slate-900">
                    Mkopesha:
                  </td>
                  <td className="border border-slate-300 px-3 py-2 font-bold text-slate-900">
                    {companyName}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold text-slate-900">
                    Mkopaji:
                  </td>
                  <td className="border border-slate-300 px-3 py-2 font-bold text-slate-900">
                    {effectiveCustomer.fullName}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Parties */}
            <div className="space-y-2.5 text-justify">
              <p>
                Mkataba huu umefungwa leo tarehe{' '}
                <strong className="text-slate-900">
                  {isBlankTemplateMode ? '[Tarehe]' : formatDateSW(effectiveLoan.startDate)}
                </strong>{' '}
                baina ya:
              </p>
              <ul className="list-disc pl-6 space-y-2">
                <li>
                  <strong>1. MKOPESHAJI:</strong>{' '}
                  <strong className="text-slate-900">{companyName} / MKOPESHAJI</strong> (ambaye
                  katika mkataba huu atajulikana kama &ldquo;Mkopesha&rdquo;), mwenye anwani ya
                  ofisi <strong className="text-slate-900">{officeAddress}</strong> na namba ya simu{' '}
                  <strong className="text-slate-900">{companyPhone}</strong>.
                </li>
                <li>
                  <strong>2. MKOPAJI:</strong>{' '}
                  <strong className="text-slate-900">{effectiveCustomer.fullName}</strong> (ambaye
                  katika mkataba huu atajulikana kama &ldquo;Mkopaji&rdquo;), mwenye kitambulisho
                  cha NIDA{' '}
                  <strong className="text-slate-900">
                    {effectiveCustomer.idNumber || '........................................'}
                  </strong>
                  , anayeishi MTAA WA{' '}
                  <strong className="text-slate-900">
                    {effectiveCustomer.street || '....................'}
                  </strong>
                  , WILAYA YA{' '}
                  <strong className="text-slate-900">
                    {effectiveCustomer.district || '....................'}
                  </strong>
                  , anayefanya shughuli ya{' '}
                  <strong className="text-slate-900">
                    {effectiveCustomer.occupation || 'Biashara / Kazi'}
                  </strong>{' '}
                  katika Eneo la{' '}
                  <strong className="text-slate-900">{workLocationDisplay}</strong> na namba ya simu{' '}
                  <strong className="text-slate-900 font-mono-num">
                    {effectiveCustomer.phone}
                  </strong>
                  .
                </li>
              </ul>
            </div>

            {/* KIFUNGU CHA 1 */}
            <section className="mt-6 space-y-2.5 text-justify">
              <h3 className="text-[13.5px] font-bold uppercase text-blue-900 border-b border-slate-700 pb-1">
                KIFUNGU CHA 1: KIASI CHA MKOPO NA UTOAJI WA FEDHA
              </h3>
              <p>
                <strong>1.1</strong> Mkopesha anakubali kumpatia Mkopaji mkopo wa kiasi cha TZS{' '}
                <strong className="text-slate-900 font-mono-num">
                  {isBlankTemplateMode
                    ? '[Kiasi kwa Nambari]'
                    : effectiveLoan.principal.toLocaleString('en-US')}
                </strong>{' '}
                (
                <strong className="text-slate-900">
                  {isBlankTemplateMode
                    ? '[Kiasi kwa Maneno]'
                    : numberToSwahiliWords(effectiveLoan.principal)}
                </strong>
                ), kwa mujibu wa masharti yaliyoainishwa katika mkataba huu.
              </p>
              <p>
                <strong>1.2</strong> Kiasi hicho kitatolewa kupitia{' '}
                <strong className="text-slate-900">{disbursementMethod}</strong> yenye jina la
                Mkopaji baada ya Mkopaji kukamilisha taratibu zote za maombi, udhamini, na dhamana.
              </p>
              <p>
                <strong>1.3</strong> Mkopaji anakiri kuwa fedha hizi zitatumika kwa ajili ya{' '}
                <strong className="text-slate-900">{loanPurpose}</strong> pekee, na hatatumia mkopo
                huu kwa shughuli yoyote iliyo kinyume cha sheria.
              </p>
            </section>

            {/* KIFUNGU CHA 2 */}
            <section className="mt-6 space-y-2.5 text-justify">
              <h3 className="text-[13.5px] font-bold uppercase text-blue-900 border-b border-slate-700 pb-1">
                KIFUNGU CHA 2: RIBA, TOZO NA JUMLA YA MAREJESHO
              </h3>
              <p>
                <strong>2.1</strong> Mkopo utatozwa riba ya{' '}
                <strong className="text-slate-900">{interestPctDisplay}</strong> kwa{' '}
                <strong className="text-slate-900">{freqPeriodUnit} / kipindi</strong> kwa mfumo wa{' '}
                <strong className="text-slate-900">{interestMethodLabel}</strong>.
              </p>
              <p>
                <strong>2.2</strong> Ada nyinginezo zilizo wazi kabla ya kusaini mkataba ni:
              </p>
              <ul className="list-disc pl-6 space-y-1.5">
                <li>
                  <strong>Ada ya uchakataji/maombi:</strong> TZS 1,000 KWA MKOPO UNAOANZIA TSH 50,000
                  HADI 200,000/- NA TZS 2,000/- KWA KIWANGO CHA 200,000 HADI 1,000,000/- (Ada
                  husika:{' '}
                  <strong className="text-slate-900">
                    {contractOptions.processingFeeText ||
                      getProcessingFeeText(effectiveLoan.principal)}
                  </strong>
                  ).
                </li>
                <li>
                  <strong>Tozo nyingine (kama zipo):</strong>{' '}
                  <strong className="text-slate-900">{otherFeesDisplay}</strong>
                </li>
              </ul>
              <p>
                <strong>2.3</strong> Jumla kuu ya mkopo pamoja na riba itakuwa TZS{' '}
                <strong className="text-slate-900 font-mono-num">
                  {isBlankTemplateMode
                    ? '[Jumla Kuu]'
                    : effectiveLoan.totalDue.toLocaleString('en-US')}
                </strong>{' '}
                (au kulingana na Jedwali la Marejesho / Repayment Schedule litakalotolewa kwa
                Mkopaji kama kiambatisho cha mkataba huu).
              </p>
              <p>
                <strong>2.4</strong> Mkopaji anakiri kupewa na kuelewa Taarifa ya Ufupisho wa
                Masharti (Key Facts Statement) na Jedwali la Marejesho kabla ya kusaini mkataba huu.
              </p>
            </section>

            {/* KIFUNGU CHA 3 */}
            <section className="mt-6 space-y-2.5 text-justify">
              <h3 className="text-[13.5px] font-bold uppercase text-blue-900 border-b border-slate-700 pb-1">
                KIFUNGU CHA 3: RATIBA NA NJIA YA MAREJESHO
              </h3>
              <p>
                <strong>3.1</strong> Mkopaji atarejesha mkopo huu ndani ya muda wa{' '}
                <strong className="text-slate-900">
                  {isBlankTemplateMode
                    ? 'WIKI / MWEZI'
                    : `${effectiveLoan.durationCount} ${durationUnitCaps}`}
                </strong>{' '}
                kuanzia tarehe{' '}
                <strong className="text-slate-900">
                  {isBlankTemplateMode ? '[Tarehe Kuanza]' : formatDateSW(effectiveLoan.startDate)}
                </strong>{' '}
                hadi tarehe{' '}
                <strong className="text-slate-900">
                  {isBlankTemplateMode ? '[Tarehe Mwisho]' : formatDateSW(effectiveLoan.endDate)}
                </strong>
                .
              </p>
              <p>
                <strong>3.2</strong> Kila rejesho litakuwa la kiasi cha TZS{' '}
                <strong className="text-slate-900 font-mono-num">
                  {isBlankTemplateMode
                    ? '[Kiasi cha Rejesho]'
                    : Math.round(
                        (effectiveLoan.principal + effectiveLoan.totalInterest) /
                          Math.max(1, effectiveLoan.durationCount),
                      ).toLocaleString('en-US')}
                </strong>{' '}
                kwa <strong className="text-slate-900">{freqScheduleLabel}</strong>.
              </p>
              <p>
                <strong>3.3</strong> Malipo yote yatafanyika kupitia njia rasmi zilizoidhinishwa na
                Mkopesha (
                <strong className="text-slate-900">
                  {company.paymentChannelsNote ||
                    'Akaunti ya Benki / Lipa Namba / Namba ya Malipo ya Kampuni'}
                </strong>
                ). Mkopaji atahakikisha anapata uthibitisho/risiti ya malipo kwa kila rejesho.
                Malipo yoyote yaliyofanywa nje ya njia rasmi yatahesabiwa kuwa hayajafika kwa
                Mkopesha mpaka yathibitishwe rasmi.
              </p>
            </section>

            {/* KIFUNGU CHA 4 */}
            <section className="mt-6 space-y-2.5 text-justify">
              <h3 className="text-[13.5px] font-bold uppercase text-blue-900 border-b border-slate-700 pb-1">
                KIFUNGU CHA 4: UCHELEWESHAJI WA MALIPO NA ADHABU
              </h3>
              <p>
                <strong>4.1</strong> Endapo Mkopaji atashindwa kulipa rejesho kwa wakati ndani ya
                muda wa neema wa siku <strong className="text-slate-900">{graceDays}</strong> (ikiwa
                upo), kiasi kilichocheleweshwa kitatozwa adhabu ya{' '}
                <strong className="text-slate-900">{penaltyRate}%</strong> kwa{' '}
                <strong className="text-slate-900">{penaltyPeriodUnit}</strong>.
              </p>
              <p>
                <strong>4.2</strong> Endapo Mkopaji atakabiliwa na changamoto ya kifedha inayoweza
                kuathiri ulipaji, atawajibika kutoa taarifa kwa maandishi au kwa njia rasmi ya
                mawasiliano kwa Mkopesha kabla ya tarehe ya rejesho ili kujadili utaratibu
                unaokubalika kisheria.
              </p>
            </section>

            {/* KIFUNGU CHA 5 */}
            <section className="mt-6 space-y-2.5 text-justify">
              <h3 className="text-[13.5px] font-bold uppercase text-blue-900 border-b border-slate-700 pb-1">
                KIFUNGU CHA 5: DHAMANA NA UDHAMINI
              </h3>
              <p>
                <strong>5.1</strong> Ili kuhakikisha ulipaji wa mkopo huu, Mkopaji ameweka dhamana
                ifuatayo: <strong className="text-slate-900">{collateralText}</strong> yenye
                makadirio ya thamani ya TZS{' '}
                <strong className="text-slate-900 font-mono-num">{collateralValDisplay}</strong>.
              </p>
              <p>
                <strong>5.2</strong> Mkopaji anathibitisha kuwa dhamana hiyo ni mali yake halali,
                haina mgogoro, haijawekwa rehani mahali pengine, na haitauzwa, kuhamishwa, au
                kuharibiwa kwa namna yoyote bila ridhaa ya maandishi ya Mkopesha wakati mkopo
                ungali hai.
              </p>
              <p>
                <strong>5.3 Mdhamini:</strong> Mkataba huu pia umeambatana na Tamko la Mdhamini la{' '}
                <strong className="text-slate-900">{effectiveCustomer.witnessName}</strong>, mwenye
                kitambulisho{' '}
                <strong className="text-slate-900 font-mono-num">{witnessIdDisplay}</strong>,
                anayeishi{' '}
                <strong className="text-slate-900">
                  {effectiveCustomer.witnessStreet || effectiveCustomer.street || '-'},{' '}
                  {effectiveCustomer.witnessDistrict || effectiveCustomer.district || '-'}
                </strong>
                , simu{' '}
                <strong className="text-slate-900 font-mono-num">
                  {effectiveCustomer.witnessPhone}
                </strong>
                , ambaye anakubali kwa hiari yake kusimamia/kuwajibika kwa mujibu wa masharti ya
                udhamini yaliyoainishwa kwenye fomu ya udhamini.
              </p>
            </section>

            {/* KIFUNGU CHA 6 */}
            <section className="mt-6 space-y-2.5 text-justify">
              <h3 className="text-[13.5px] font-bold uppercase text-blue-900 border-b border-slate-700 pb-1">
                KIFUNGU CHA 6: UVUNJAJI WA MKATABA NA UTEKELEZAJI WA HAKI
              </h3>
              <p>
                <strong>6.1</strong> Mkataba huu utachukuliwa kuwa umevunjwa endapo:
              </p>
              <ul className="list-disc pl-6 space-y-1.5">
                <li>
                  Mkopaji atashindwa kulipa marejesho kwa muda wa siku{' '}
                  <strong className="text-slate-900">{defaultDays}</strong> mfululizo bila
                  makubaliano rasmi.
                </li>
                <li>Mkopaji atatoa taarifa au nyaraka za uongo wakati wa kuomba mkopo.</li>
                <li>
                  Mkopaji atakiuka masharti ya dhamana au atatoroka eneo la uendeshaji bila taarifa.
                </li>
              </ul>
              <p className="pt-1">
                <strong>6.2</strong> Baada ya kutoa notisi stahiki ya madai (Demand Notice), Mkopesha
                atakuwa na haki ya kuchukua hatua za kisheria zikiwemo:
              </p>
              <ul className="list-disc pl-6 space-y-1.5">
                <li>
                  Kuripoti taarifa za ucheleweshaji/malipo kwenye kanzidata ya mikopo (Credit
                  Reference Bureau - CRB) kwa mujibu wa sheria.
                </li>
                <li>
                  Kutwaa na kuuza dhamana kwa kufuata taratibu za kisheria ili kufidia salio la
                  mkopo, riba halali, na gharama stahiki za utekelezaji. Ikitokea fedha
                  zilizopatikana baada ya mauzo na gharama zilizidi deni, ziada itarejeshwa kwa
                  Mkopaji; na ikipungua, Mkopaji atabaki na wajibu wa kulipa salio lililosalia.
                </li>
              </ul>
            </section>

            {/* KIFUNGU CHA 7 */}
            <section className="mt-6 space-y-2.5 text-justify">
              <h3 className="text-[13.5px] font-bold uppercase text-blue-900 border-b border-slate-700 pb-1">
                KIFUNGU CHA 7: ULINZI WA TAARIFA, HAKI ZA MTEJA NA UTATUZI WA MIGOGORO
              </h3>
              <p>
                <strong>7.1</strong> Pande zote zitaheshimu kanuni za usiri wa taarifa za binafsi na
                ulinzi wa walaji wa huduma za fedha. Mkopaji ana haki ya kupata taarifa sahihi ya
                salio lake na risiti za malipo wakati wowote.
              </p>
              <p>
                <strong>7.2</strong> Mkopaji ana haki ya kuwasilisha malalamiko yoyote kuhusu huduma
                au mahesabu ya mkopo kupitia{' '}
                <strong className="text-slate-900">
                  Simu ya Huduma kwa Wateja: {companyPhone}, Barua pepe: {companyEmail}, au Ofisi ya{' '}
                  {companyName} ({officeAddress})
                </strong>
                , na Mkopesha atayashughulikia kwa haki na kwa mujibu wa taratibu.
              </p>
              <p>
                <strong>7.3</strong> Mgogoro wowote utakaotokea kutokana na mkataba huu utatafutiwa
                suluhu kwanza kwa njia ya majadiliano ya kirafiki; ukishindikana, utapelekwa mbele
                ya mahakama au chombo chenye mamlaka ya kisheria nchini Tanzania.
              </p>
            </section>

            {/* KIFUNGU CHA 8 */}
            <section className="mt-6 space-y-3">
              <h3 className="text-[13.5px] font-bold uppercase text-blue-900 border-b border-slate-700 pb-1">
                KIFUNGU CHA 8: KUKIRI NA KUSAINI MKATABA
              </h3>
              <p className="text-justify">
                Mimi <strong className="text-slate-900">{effectiveCustomer.fullName}</strong>,
                ninathibitisha kuwa nimesoma / nimesomewa na kuelewa kikamilifu vipengele vyote vya
                mkataba huu kabla ya kuutia saini, na ninakubali kufungwa na masharti yake.
              </p>

              <table className="w-full border-collapse border border-slate-300 text-[12.5px] mt-3">
                <tbody>
                  <tr>
                    <td className="w-1/2 border border-slate-300 p-3.5 align-top space-y-1.5">
                      <div className="font-bold text-slate-900 uppercase">MKOPAJI:</div>
                      <div>
                        Jina:{' '}
                        <strong className="text-slate-900">{effectiveCustomer.fullName}</strong>
                      </div>
                      <div className="pt-1">Sahihi: _________________________</div>
                      <div>Tarehe: __________________</div>
                    </td>
                    <td className="w-1/2 border border-slate-300 p-3.5 align-top space-y-1.5">
                      <div className="font-bold text-slate-900 uppercase">
                        KWA NIABA YA MKOPESHA ({companyName}):
                      </div>
                      <div>
                        Jina &amp; Cheo:{' '}
                        <strong className="text-slate-900">{lenderNameAndRole}</strong>
                      </div>
                      <div className="pt-1">Sahihi: _________________________</div>
                      <div>Tarehe: _________________________</div>
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-slate-300 p-3.5 align-top space-y-1.5">
                      <div className="font-bold text-slate-900 uppercase">SHAHIDI WA MKOPAJI:</div>
                      <div>
                        Jina:{' '}
                        <strong className="text-slate-900">{effectiveCustomer.witnessName}</strong>
                      </div>
                      <div>
                        Simu:{' '}
                        <strong className="text-slate-900 font-mono-num">
                          {effectiveCustomer.witnessPhone}
                        </strong>
                      </div>
                      <div className="pt-1">Sahihi: _________________________</div>
                    </td>
                    <td className="border border-slate-300 p-3.5 align-top space-y-1.5">
                      <div className="font-bold text-slate-900 uppercase">SHAHIDI WA MKOPESHA:</div>
                      <div>
                        Jina:{' '}
                        <strong className="text-slate-900">{company.lenderWitnessName}</strong>
                      </div>
                      <div>
                        Simu: <strong className="text-slate-900 font-mono-num">{companyPhone}</strong>
                      </div>
                      <div className="pt-1">Sahihi: _________________________</div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>

            {/* Key Facts & Repayment Schedule Attachment */}
            {includeScheduleAttachment && scheduleRows.length > 0 && (
              <section className="mt-7 space-y-3">
                <h3 className="text-[13.5px] font-bold uppercase text-blue-900 border-b border-slate-700 pb-1">
                  KIAMBATISHO: TAARIFA YA UFUPISHO WA MASHARTI (KEY FACTS) &amp; JEDWALI LA MAREJESHO
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div>
                    <div className="text-slate-500">Mtaji wa Mkopo</div>
                    <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                      {formatTZS(effectiveLoan.principal)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Riba ({interestPctDisplay})</div>
                    <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                      {formatTZS(effectiveLoan.totalInterest)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Jumla ya Kurejesha</div>
                    <div className="font-mono-num font-bold text-emerald-700 mt-0.5">
                      {formatTZS(effectiveLoan.totalDue)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Ada ya Uchakataji</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {contractOptions.processingFeeText ||
                        getProcessingFeeText(effectiveLoan.principal)}
                    </div>
                  </div>
                </div>

                <table className="w-full border-collapse border border-slate-300 text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-800">
                      <th className="border border-slate-300 px-2.5 py-1.5 text-center">Awamu</th>
                      <th className="border border-slate-300 px-2.5 py-1.5 text-left">
                        Tarehe ya Rejesho
                      </th>
                      <th className="border border-slate-300 px-2.5 py-1.5 text-right">
                        Mtaji (TZS)
                      </th>
                      <th className="border border-slate-300 px-2.5 py-1.5 text-right">
                        Riba (TZS)
                      </th>
                      <th className="border border-slate-300 px-2.5 py-1.5 text-right">
                        Jumla ya Rejesho (TZS)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {scheduleRows.map((row) => (
                      <tr key={row.periodNumber}>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-center font-mono-num">
                          #{row.periodNumber}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5">
                          {formatDateSW(row.dueDate)}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num">
                          {row.principalDue.toLocaleString('en-US')}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num">
                          {row.interestDue.toLocaleString('en-US')}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num font-bold text-slate-900">
                          {row.totalDue.toLocaleString('en-US')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            {/* Official Office Rubber Stamp */}
            <div className="mt-7 pt-5 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="text-xs text-slate-600 space-y-1 text-center sm:text-left">
                <div className="font-semibold text-slate-800 uppercase">
                  Uthibitisho wa Ofisi ({companyName} — {officeAddress})
                </div>
                <div>
                  Namba ya Mkataba:{' '}
                  <span className="font-mono-num font-semibold text-slate-900">{contractNo}</span>
                </div>
                <div>
                  Tarehe ya Kuchukua Mkopo:{' '}
                  <span className="font-semibold text-slate-900">
                    {isBlankTemplateMode ? '[Tarehe]' : formatDateSW(effectiveLoan.startDate)}
                  </span>
                </div>
                <div>
                  Tarehe ya Mwisho wa Mkopo:{' '}
                  <span className="font-semibold text-slate-900">
                    {isBlankTemplateMode ? '[Tarehe Mwisho]' : formatDateSW(effectiveLoan.endDate)}
                  </span>
                </div>
              </div>

              <OfficeStamp
                dateStr={effectiveLoan.startDate}
                dateLabel="TAREHE YA MKOPO"
                size={172}
              />
            </div>

            <div className="mt-6 pt-3 border-t border-slate-200 text-center text-[11px] text-slate-500">
              Nyaraka Rasmi ya Uendeshaji — Sheria ya Huduma Ndogo za Fedha, 2018 (Tanzania)
            </div>
          </article>

          <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3 pt-2 no-print">
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-200 hover:bg-slate-300 rounded-lg whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Ondoka / Rudi Nyuma</span>
              </button>
            )}
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
              >
                <FileText className="w-4 h-4" />
                <span>Pakua Mkataba (PDF)</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>Chapisha Mkataba</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
