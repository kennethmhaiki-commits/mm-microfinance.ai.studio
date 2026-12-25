import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CompanySettings } from '../types';
import {
  getPdfImageFormatFromDataUrl,
  resolveEffectivePdfLogoDataUrl,
} from '../utils/companyLogo';
import {
  formatDateSW,
  formatOfficeContractAddress,
  formatTZS,
  OFFICIAL_COMPANY_EMAIL,
  todayISO,
} from '../utils/finance';
import {
  ACCOUNT_CATEGORY_LABELS,
  AccountingReport,
  SOURCE_LABELS,
} from '../utils/accounting';

export type AccountingSheetTab =
  | 'overview'
  | 'journal'
  | 'cashbook'
  | 'ledger'
  | 'trial_balance'
  | 'income_statement'
  | 'balance_sheet'
  | 'cash_flow'
  | 'aging'
  | 'setup';

function sanitizeFileSlug(name: string): string {
  return (name || 'MM-MICROFINANCE').replace(/[^a-zA-Z0-9_-]/g, '_');
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerCsvDownload(filename: string, rows: (string | number)[][]): void {
  const csvBody = '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function fitColWidths(ws: XLSX.WorkSheet, rows: (string | number)[][], minW = 12): void {
  const colWidths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, idx) => {
      const len = String(cell ?? '').length;
      if (!colWidths[idx] || len > colWidths[idx]) colWidths[idx] = len;
    });
  }
  ws['!cols'] = colWidths.map((w) => ({ wch: Math.min(54, Math.max(minW, w + 3)) }));
}

function buildWorksheet(rows: (string | number)[][]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  fitColWidths(ws, rows);
  return ws;
}

export function downloadAccountingExcelWorkbook(
  company: CompanySettings,
  report: AccountingReport,
): void {
  const wb = XLSX.utils.book_new();
  const cName = company.companyName || 'MM-MICROFINANCE';
  const periodLine = `${report.periodLabel} (${report.periodStart} hadi ${report.periodEnd})`;

  // 1. Muhtasari (Summary)
  const summaryRows: (string | number)[][] = [
    ['KITABU CHA MAHESABU YA KIHASIBU (ACCOUNTING WORKBOOK)'],
    ['Kampuni', cName],
    ['Kipindi', periodLine],
    ['Tarehe ya Kutolewa', todayISO()],
    [],
    ['KIASHIRIA MUHIMU', 'KIASI (TZS) / HALI'],
    ['Jumla ya Mapato ya Uendeshaji', report.incomeStatement.totalIncome],
    ['Jumla ya Matumizi', report.incomeStatement.totalExpenses],
    ['Faida / (Hasara) Kabla ya Kodi', report.incomeStatement.profitBeforeTax],
    ['Kadirio la Kodi ya Mapato', report.incomeStatement.estimatedTax],
    ['Faida / (Hasara) Halisi Baada ya Kodi', report.incomeStatement.netProfitAfterTax],
    ['Jumla ya Mali (Assets)', report.balanceSheet.totalAssets],
    ['Jumla ya Madeni (Liabilities)', report.balanceSheet.totalLiabilities],
    ['Jumla ya Mtaji (Equity)', report.balanceSheet.totalEquity],
    ['Jumla ya Fedha (Cash + Benki + Simu)', report.balanceSheet.totalCash],
    ['Mikopo Inayodaiwa (Principal)', report.balanceSheet.loansReceivable1200],
    ['PAR > 30 Siku (%)', Number(report.loanAging.par30Pct.toFixed(2))],
    ['Mizani ya Majaribio (Trial Balance)', report.trialBalanced ? 'IMELINGANA (0 Tofauti)' : 'HAIJALINGANA'],
    ['Mizani ya Mali (Balance Sheet)', report.balanceSheet.balanced ? 'IMELINGANA (0 Tofauti)' : 'HAIJALINGANA'],
    ['Mtiririko wa Fedha vs Kitabu cha Fedha', report.cashFlow.reconciledToCashBook ? 'IMEOANA' : 'ANGALIA TOFAUTI'],
  ];
  XLSX.utils.book_append_sheet(wb, buildWorksheet(summaryRows), 'Muhtasari');

  // 2. Mapato na Hasara (Income Statement)
  const plRows: (string | number)[][] = [
    ['TAARIFA YA MAPATO NA HASARA (INCOME STATEMENT / P&L)'],
    ['Kampuni', cName],
    ['Kipindi', periodLine],
    [],
    ['KIFUNGU', 'KIASI (TZS)'],
    ['MAPATO YA UENDESHAJI', ''],
    ['4010 - Mapato ya Riba ya Mikopo', report.incomeStatement.interestIncome],
    ['4020 - Mapato ya Adhabu', report.incomeStatement.penaltyIncome],
    ['4030 - Ada za Huduma na Mapato Mengine', report.incomeStatement.feeIncome],
    ['JUMLA YA MAPATO', report.incomeStatement.totalIncome],
    [],
    ['MATUMIZI YA UENDESHAJI', ''],
    ['5010 - Mishahara na Posho za Wafanyakazi', report.incomeStatement.salariesExpense],
    ['5020 - Gharama ya SDL (3.5% Mwajiri)', report.incomeStatement.sdlExpense],
    ['5100 - Matumizi ya Ofisi', report.incomeStatement.officeExpense],
    ['5200 - Matumizi Mengine ya Uendeshaji', report.incomeStatement.otherExpense],
    ['5300 - Uchakavu wa Mali (Depreciation)', report.incomeStatement.depreciationExpense],
    ['5400 - Hasara ya Madeni Mabaya (Bad Debts)', report.incomeStatement.badDebtExpense],
    ['JUMLA YA MATUMIZI', report.incomeStatement.totalExpenses],
    [],
    ['FAIDA / (HASARA) KABLA YA KODI', report.incomeStatement.profitBeforeTax],
    [`Kadirio la Kodi (${report.incomeStatement.taxRegimeLabel})`, report.incomeStatement.estimatedTax],
    ['FAIDA / (HASARA) HALISI BAADA YA KODI', report.incomeStatement.netProfitAfterTax],
    ['Asilimia ya Faida Halisi (Net Margin %)', Number(report.incomeStatement.netMarginPct.toFixed(2))],
  ];
  XLSX.utils.book_append_sheet(wb, buildWorksheet(plRows), 'Mapato_na_Hasara');

  // 3. Mizani ya Mali (Balance Sheet)
  const bs = report.balanceSheet;
  const bsRows: (string | number)[][] = [
    ['MIZANI YA MALI (BALANCE SHEET / STATEMENT OF FINANCIAL POSITION)'],
    ['Kampuni', cName],
    ['Hadi Tarehe', report.periodEnd],
    [],
    ['KIFUNGU', 'KIASI (TZS)'],
    ['MALI (ASSETS)', ''],
    ['1010 - Fedha Taslimu (Cash)', bs.cash1010],
    ['1020 - Akaunti ya Benki (Bank)', bs.bank1020],
    ['1030 - Mitandao ya Simu (Mobile Money)', bs.mobileMoney1030],
    ['Jumla ya Fedha (Cash & Equivalents)', bs.totalCash],
    ['1200 - Mikopo kwa Wateja (Principal Receivable)', bs.loansReceivable1200],
    ['1500 - Mali za Kudumu (Fixed Assets)', bs.fixedAssets1500],
    ['1510 - Uchakavu Uliokusanyika (Punguza)', -bs.accDepreciation1510],
    ['Mali za Kudumu Halisi (Net Fixed Assets)', bs.netFixedAssets],
    ['JUMLA YA MALI (TOTAL ASSETS)', bs.totalAssets],
    [],
    ['MADENI (LIABILITIES)', ''],
    ['2110 - Madeni ya Malipo ya Uendeshaji', bs.payables2110],
    ['2120 - Mishahara Inayodaiwa', bs.salariesPayable2120],
    ['2210 - PAYE Inayodaiwa TRA', bs.payePayable2210],
    ['2220 - SDL Inayodaiwa TRA', bs.sdlPayable2220],
    ['2230 - Makato Mengine ya Wafanyakazi', bs.otherPayrollPayable2230],
    ['2240 - VAT Inayodaiwa / (Rejesho la TRA)', bs.vatPayable2240],
    ['2300 - Mikopo ya Benki / Wawekezaji', bs.borrowings2300],
    ['JUMLA YA MADENI (TOTAL LIABILITIES)', bs.totalLiabilities],
    [],
    ['MTAJI (EQUITY)', ''],
    ['3010 - Mtaji wa Mmiliki / Wanahisa', bs.ownerCapital3010],
    ['3020 - Faida Iliyobakizwa', bs.retainedEarnings3020],
    ['Faida / (Hasara) Hadi Sasa (Cumulative)', bs.currentYearNetProfit],
    ['3030 - Uchukuaji wa Mmiliki (Drawings)', -bs.drawings3030],
    ['JUMLA YA MTAJI (TOTAL EQUITY)', bs.totalEquity],
    ['JUMLA YA MADENI + MTAJI', bs.totalLiabilitiesAndEquity],
    ['TOFAUTI (Assets - [Liab + Equity])', bs.difference],
  ];
  XLSX.utils.book_append_sheet(wb, buildWorksheet(bsRows), 'Mizani_ya_Mali');

  // 4. Mtiririko wa Fedha (Cash Flow)
  const cf = report.cashFlow;
  const cfRows: (string | number)[][] = [
    ['TAARIFA YA MTIRIRIKO WA FEDHA (CASH FLOW STATEMENT)'],
    ['Kampuni', cName],
    ['Kipindi', periodLine],
    [],
    ['SHUGHULI', 'KIASI (TZS)'],
    ['A. SHUGHULI ZA UENDESHAJI (OPERATING ACTIVITIES)', ''],
    ['Riba, Adhabu na Ada Zilizopokelewa', cf.interestAndFeesReceived],
    ['Mtaji wa Mikopo Uliorudishwa', cf.principalRecovered],
    ['Mikopo Iliyotolewa kwa Wateja', -cf.loansDisbursed],
    ['Mishahara Iliyolipwa', -cf.salariesPaid],
    ['Matumizi ya Ofisi & Mengine Yaliyolipwa', -cf.expensesPaid],
    ['Malipo ya Kodi (VAT) Yaliyofanywa', -cf.taxesPaid],
    ['Mengineyo ya Uendeshaji (Mwongozo)', cf.otherOperatingNet],
    ['Jumla ya Mtiririko wa Uendeshaji', cf.netOperating],
    [],
    ['B. SHUGHULI ZA UWEKEZAJI (INVESTING ACTIVITIES)', ''],
    ['Ununuzi / Uuzaji wa Mali za Kudumu', cf.fixedAssetsNet],
    ['Jumla ya Mtiririko wa Uwekezaji', cf.netInvesting],
    [],
    ['C. SHUGHULI ZA UFADHILI (FINANCING ACTIVITIES)', ''],
    ['Mtaji / Mikopo ya Nje Iliyopokelewa (au Kulipwa)', cf.capitalAndBorrowingsNet],
    ['Uchukuaji wa Mmiliki (Drawings)', -cf.drawingsPaid],
    ['Jumla ya Mtiririko wa Ufadhili', cf.netFinancing],
    [],
    ['MABADILIKO HALISI YA FEDHA (Net Cash Change)', cf.netCashChange],
    ['Salio la Fedha Mwanzo wa Kipindi (Opening Cash)', cf.openingCash],
    ['SALIO LA FEDHA MWISHO WA KIPINDI (Closing Cash)', cf.closingCash],
  ];
  XLSX.utils.book_append_sheet(wb, buildWorksheet(cfRows), 'Mtiririko_wa_Fedha');

  // 5. Mizani ya Majaribio (Trial Balance)
  const tbRows: (string | number)[][] = [
    ['MIZANI YA MAJARIBIO (TRIAL BALANCE)'],
    ['Kampuni', cName],
    ['Hadi Tarehe', report.periodEnd],
    [],
    ['Namba', 'Jina la Akaunti', 'Kundi', 'Debit (TZS)', 'Credit (TZS)'],
    ...report.trialBalanceRows.map((r) => [
      r.code,
      r.name,
      ACCOUNT_CATEGORY_LABELS[r.category],
      r.closingDebit,
      r.closingCredit,
    ]),
    ['', 'JUMLA', '', report.trialTotalDebit, report.trialTotalCredit],
  ];
  XLSX.utils.book_append_sheet(wb, buildWorksheet(tbRows), 'Mizani_ya_Majaribio');

  // 6. Kitabu cha Fedha (Cash Book)
  const cbRows: (string | number)[][] = [
    ['KITABU CHA FEDHA (CASH BOOK)'],
    ['Kampuni', cName],
    ['Kipindi', periodLine],
    ['Salio la Kufungulia (TZS)', report.cashOpeningBalance],
    [],
    ['Tarehe', 'Rejea', 'Maelezo', 'Njia / Akaunti', 'Mapato - Dr (TZS)', 'Matumizi - Cr (TZS)', 'Salio (TZS)'],
    ...report.cashRows.map((r) => [
      r.date,
      r.reference,
      r.description,
      r.channelLabel,
      r.inflow,
      r.outflow,
      r.runningBalance,
    ]),
    ['', '', 'JUMLA', '', report.cashTotalInflow, report.cashTotalOutflow, report.cashClosingBalance],
  ];
  XLSX.utils.book_append_sheet(wb, buildWorksheet(cbRows), 'Kitabu_cha_Fedha');

  // 7. Daftari Kuu (General Journal)
  const jRows: (string | number)[][] = [
    ['DAFTARI KUU LA KIHASIBU (GENERAL JOURNAL)'],
    ['Kampuni', cName],
    ['Kipindi', periodLine],
    [],
    ['Tarehe', 'Rejea', 'Chanzo', 'Maelezo', 'Namba', 'Akaunti', 'Debit (TZS)', 'Credit (TZS)'],
  ];
  for (const e of report.periodJournal) {
    for (const l of e.lines) {
      jRows.push([
        e.date,
        e.reference,
        SOURCE_LABELS[e.source],
        e.description,
        l.accountCode,
        l.accountName,
        l.debit,
        l.credit,
      ]);
    }
  }
  jRows.push(['', '', '', 'JUMLA', '', '', report.periodJournalTotalDebit, report.periodJournalTotalCredit]);
  XLSX.utils.book_append_sheet(wb, buildWorksheet(jRows), 'Daftari_Kuu');

  // 8. Umri wa Madeni (Loan Aging)
  const agRows: (string | number)[][] = [
    ['JEDWALI LA UMRI WA MADENI YA MIKOPO (LOAN AGING & PROVISIONING)'],
    ['Kampuni', cName],
    ['Hadi Tarehe', report.periodEnd],
    [],
    ['Kundi', 'Idadi', 'Mtaji Unaodaiwa (TZS)', 'Salio Lote (TZS)', 'Kiwango cha Tahadhari %', 'Akiba ya Hasara (TZS)'],
    ...report.loanAging.buckets.map((b) => [
      b.label,
      b.count,
      b.principalOutstanding,
      b.totalOutstanding,
      b.provisionRatePct,
      b.provisionAmount,
    ]),
    [
      'JUMLA',
      report.loanAging.rows.length,
      report.loanAging.totalPrincipalOutstanding,
      report.loanAging.totalBalanceOutstanding,
      '',
      report.loanAging.totalProvision,
    ],
    [],
    ['ORODHA YA WATEJA WENYE SALIO LA MKOPO'],
    ['Mteja', 'Simu', 'Aina ya Mkopo', 'Tarehe Kuanza', 'Mwisho', 'Siku Kuchelewa', 'Mtaji Salio', 'Jumla Salio', 'Kundi', 'Akiba (TZS)'],
    ...report.loanAging.rows.map((r) => [
      r.customerName,
      r.customerPhone,
      r.loanTypeName,
      r.startDate,
      r.endDate,
      r.daysOverdue,
      r.principalOutstanding,
      r.totalOutstanding,
      r.bucketLabel,
      r.provisionAmount,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, buildWorksheet(agRows), 'Umri_wa_Madeni');

  const filename = `Mahesabu_ya_Kihasibu_${sanitizeFileSlug(cName)}_${report.periodStart}_${report.periodEnd}.xlsx`;
  XLSX.writeFile(wb, filename);
}

export function downloadAccountingSheetCsv(
  company: CompanySettings,
  report: AccountingReport,
  tab: AccountingSheetTab,
  selectedAccountCode = '1020',
): void {
  const cName = company.companyName || 'MM-MICROFINANCE';
  const slug = sanitizeFileSlug(cName);
  const suffix = `${slug}_${report.periodStart}_${report.periodEnd}.csv`;

  if (tab === 'journal') {
    const rows: (string | number)[][] = [
      ['Tarehe', 'Rejea', 'Chanzo', 'Maelezo', 'Akaunti', 'Jina la Akaunti', 'Debit (TZS)', 'Credit (TZS)'],
    ];
    for (const e of report.periodJournal) {
      for (const l of e.lines) {
        rows.push([
          e.date,
          e.reference,
          SOURCE_LABELS[e.source],
          e.description,
          l.accountCode,
          l.accountName,
          l.debit,
          l.credit,
        ]);
      }
    }
    rows.push(['', '', '', 'JUMLA', '', '', report.periodJournalTotalDebit, report.periodJournalTotalCredit]);
    triggerCsvDownload(`Daftari_Kuu_${suffix}`, rows);
    return;
  }

  if (tab === 'cashbook') {
    const rows: (string | number)[][] = [
      ['Tarehe', 'Rejea', 'Maelezo', 'Njia', 'Mapato - Dr (TZS)', 'Matumizi - Cr (TZS)', 'Salio (TZS)'],
      [report.periodStart, 'OPENING', 'Salio la Kufungulia', '-', 0, 0, report.cashOpeningBalance],
      ...report.cashRows.map((r) => [
        r.date,
        r.reference,
        r.description,
        r.channelLabel,
        r.inflow,
        r.outflow,
        r.runningBalance,
      ]),
      ['', '', 'JUMLA', '', report.cashTotalInflow, report.cashTotalOutflow, report.cashClosingBalance],
    ];
    triggerCsvDownload(`Kitabu_cha_Fedha_${suffix}`, rows);
    return;
  }

  if (tab === 'ledger') {
    const l = report.ledgersByAccount[selectedAccountCode];
    if (!l) return;
    const rows: (string | number)[][] = [
      [`LEJA KUU: ${l.account.code} - ${l.account.name}`],
      ['Tarehe', 'Rejea', 'Maelezo', 'Debit (TZS)', 'Credit (TZS)', 'Salio (TZS)'],
      [report.periodStart, 'OPENING', 'Salio la Kufungulia', 0, 0, l.openingBalance],
      ...l.rows.map((r) => [r.date, r.reference, r.description, r.debit, r.credit, r.runningBalance]),
      ['', '', 'JUMLA', l.totalDebit, l.totalCredit, l.closingBalance],
    ];
    triggerCsvDownload(`Leja_${selectedAccountCode}_${suffix}`, rows);
    return;
  }

  if (tab === 'trial_balance') {
    const rows: (string | number)[][] = [
      ['Namba', 'Jina la Akaunti', 'Kundi', 'Debit (TZS)', 'Credit (TZS)'],
      ...report.trialBalanceRows.map((r) => [
        r.code,
        r.name,
        ACCOUNT_CATEGORY_LABELS[r.category],
        r.closingDebit,
        r.closingCredit,
      ]),
      ['', 'JUMLA', '', report.trialTotalDebit, report.trialTotalCredit],
    ];
    triggerCsvDownload(`Mizani_ya_Majaribio_${suffix}`, rows);
    return;
  }

  if (tab === 'aging') {
    const rows: (string | number)[][] = [
      ['Mteja', 'Simu', 'Aina', 'Tarehe Kuanza', 'Mwisho', 'Siku Kuchelewa', 'Mtaji Salio', 'Jumla Salio', 'Kundi', 'Akiba (TZS)'],
      ...report.loanAging.rows.map((r) => [
        r.customerName,
        r.customerPhone,
        r.loanTypeName,
        r.startDate,
        r.endDate,
        r.daysOverdue,
        r.principalOutstanding,
        r.totalOutstanding,
        r.bucketLabel,
        r.provisionAmount,
      ]),
    ];
    triggerCsvDownload(`Umri_wa_Madeni_${suffix}`, rows);
    return;
  }

  // Fallback for overview / P&L / BS / CF -> download full P&L + BS + CF summary CSV
  const rows: (string | number)[][] = [
    ['TAARIFA YA KIHASIBU', cName],
    ['Kipindi', `${report.periodLabel} (${report.periodStart} hadi ${report.periodEnd})`],
    [],
    ['1. MAPATO NA HASARA', 'KIASI (TZS)'],
    ['Mapato ya Riba', report.incomeStatement.interestIncome],
    ['Mapato ya Adhabu', report.incomeStatement.penaltyIncome],
    ['Ada Zingine', report.incomeStatement.feeIncome],
    ['JUMLA YA MAPATO', report.incomeStatement.totalIncome],
    ['Mishahara & Posho', report.incomeStatement.salariesExpense],
    ['SDL (3.5%)', report.incomeStatement.sdlExpense],
    ['Matumizi ya Ofisi', report.incomeStatement.officeExpense],
    ['Matumizi Mengine', report.incomeStatement.otherExpense],
    ['Uchakavu & Madeni Mabaya', report.incomeStatement.depreciationExpense + report.incomeStatement.badDebtExpense],
    ['JUMLA YA MATUMIZI', report.incomeStatement.totalExpenses],
    ['FAIDA / (HASARA) KABLA YA KODI', report.incomeStatement.profitBeforeTax],
    ['FAIDA / (HASARA) BAADA YA KODI', report.incomeStatement.netProfitAfterTax],
    [],
    ['2. MIZANI YA MALI', 'KIASI (TZS)'],
    ['Jumla ya Fedha', report.balanceSheet.totalCash],
    ['Mikopo kwa Wateja', report.balanceSheet.loansReceivable1200],
    ['Mali za Kudumu Halisi', report.balanceSheet.netFixedAssets],
    ['JUMLA YA MALI', report.balanceSheet.totalAssets],
    ['Jumla ya Madeni', report.balanceSheet.totalLiabilities],
    ['Jumla ya Mtaji', report.balanceSheet.totalEquity],
    ['MADENI + MTAJI', report.balanceSheet.totalLiabilitiesAndEquity],
    [],
    ['3. MTIRIRIKO WA FEDHA', 'KIASI (TZS)'],
    ['Mtiririko wa Uendeshaji', report.cashFlow.netOperating],
    ['Mtiririko wa Uwekezaji', report.cashFlow.netInvesting],
    ['Mtiririko wa Ufadhili', report.cashFlow.netFinancing],
    ['Salio la Fedha Mwisho', report.cashFlow.closingCash],
  ];
  triggerCsvDownload(`Muhtasari_wa_Kihasibu_${suffix}`, rows);
}

type DocWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY: number };
};

function drawPdfLogo(
  doc: jsPDF,
  logoDataUrl: string | undefined,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
): boolean {
  const fmt = getPdfImageFormatFromDataUrl(logoDataUrl);
  if (!fmt || !logoDataUrl) return false;
  try {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(boxX, boxY, boxW, boxH, 2, 2, 'F');
    const pad = 1.2;
    const props = doc.getImageProperties(logoDataUrl);
    const scale = Math.min(
      (boxW - pad * 2) / Math.max(1, props.width || 1),
      (boxH - pad * 2) / Math.max(1, props.height || 1),
    );
    const drawW = Math.max(1, props.width || 1) * scale;
    const drawH = Math.max(1, props.height || 1) * scale;
    doc.addImage(
      logoDataUrl,
      fmt,
      boxX + (boxW - drawW) / 2,
      boxY + (boxH - drawH) / 2,
      drawW,
      drawH,
    );
    return true;
  } catch {
    return false;
  }
}

function drawWatermarkAndFooters(doc: jsPDF, logoDataUrl: string | undefined, companyName: string): void {
  const fmt = getPdfImageFormatFromDataUrl(logoDataUrl);
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    if (fmt && logoDataUrl) {
      try {
        const gStateCtor = (doc as unknown as { GState?: new (opts: { opacity: number }) => unknown })
          .GState;
        doc.saveGraphicsState();
        if (gStateCtor) {
          doc.setGState(new gStateCtor({ opacity: 0.06 }) as never);
        }
        const wmSize = 86;
        doc.addImage(
          logoDataUrl,
          fmt,
          (pageWidth - wmSize) / 2,
          (pageHeight - wmSize) / 2 + 8,
          wmSize,
          wmSize,
        );
        doc.restoreGraphicsState();
      } catch {
        // Ignore if graphics state unavailable
      }
    }
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${companyName} · Sheet za Mahesabu ya Kihasibu · ${formatDateSW(todayISO())}`,
      15,
      pageHeight - 8,
    );
    doc.text(`Ukurasa ${i} / ${pageCount}`, pageWidth - 15, pageHeight - 8, { align: 'right' });
  }
}

export async function downloadAccountingPackPdf(
  company: CompanySettings,
  report: AccountingReport,
): Promise<void> {
  const effectiveLogo = (await resolveEffectivePdfLogoDataUrl(company.logoDataUrl)) || undefined;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as DocWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  const cName = company.companyName || 'MM-MICROFINANCE';

  // Header Band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(4, 120, 87);
  doc.rect(0, 34, pageWidth, 2, 'F');

  const hasLogo = drawPdfLogo(doc, effectiveLogo, margin, 6, 22, 22);
  const textX = hasLogo ? margin + 27 : margin;

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(cName.toUpperCase(), textX, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(formatOfficeContractAddress(company), textX, 19);
  doc.text(`Simu: ${company.phone || '-'} · Barua pepe: ${company.email || OFFICIAL_COMPANY_EMAIL}`, textX, 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(252, 211, 77);
  doc.text(`RIPOTI KAMILI YA MAHESABU YA KIHASIBU — ${report.periodLabel}`, textX, 30);

  let cursorY = 44;

  // 1. Income Statement
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Taarifa ya Mapato na Hasara (Income Statement / P&L)', margin, cursorY);
  cursorY += 3;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    head: [['Kifungu', 'Kiasi (TZS)']],
    body: [
      ['4010 - Mapato ya Riba ya Mikopo', formatTZS(report.incomeStatement.interestIncome)],
      ['4020 - Mapato ya Adhabu', formatTZS(report.incomeStatement.penaltyIncome)],
      ['4030 - Ada za Huduma na Mapato Mengine', formatTZS(report.incomeStatement.feeIncome)],
      ['JUMLA YA MAPATO', formatTZS(report.incomeStatement.totalIncome)],
      ['5010 - Mishahara na Posho za Wafanyakazi', formatTZS(report.incomeStatement.salariesExpense)],
      ['5020 - SDL (3.5% Mwajiri)', formatTZS(report.incomeStatement.sdlExpense)],
      ['5100 - Matumizi ya Ofisi', formatTZS(report.incomeStatement.officeExpense)],
      ['5200 - Matumizi Mengine ya Uendeshaji', formatTZS(report.incomeStatement.otherExpense)],
      ['5300/5400 - Uchakavu & Madeni Mabaya', formatTZS(report.incomeStatement.depreciationExpense + report.incomeStatement.badDebtExpense)],
      ['JUMLA YA MATUMIZI', formatTZS(report.incomeStatement.totalExpenses)],
      ['FAIDA / (HASARA) KABLA YA KODI', formatTZS(report.incomeStatement.profitBeforeTax)],
      [`Kadirio la Kodi (${report.incomeStatement.taxRegimeLabel})`, formatTZS(report.incomeStatement.estimatedTax)],
      ['FAIDA / (HASARA) HALISI BAADA YA KODI', formatTZS(report.incomeStatement.netProfitAfterTax)],
    ],
    theme: 'striped',
    headStyles: { fillColor: [4, 120, 87], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    columnStyles: { 1: { halign: 'right' } },
  });

  cursorY = (doc.lastAutoTable?.finalY || cursorY) + 9;

  // 2. Balance Sheet
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`2. Mizani ya Mali (Balance Sheet) — Hadi ${formatDateSW(report.periodEnd)}`, margin, cursorY);
  cursorY += 3;

  const bs = report.balanceSheet;
  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    head: [['Kifungu cha Mali / Madeni / Mtaji', 'Kiasi (TZS)']],
    body: [
      ['MALI: Fedha Taslimu, Benki & Simu', formatTZS(bs.totalCash)],
      ['MALI: Mikopo kwa Wateja (Principal)', formatTZS(bs.loansReceivable1200)],
      ['MALI: Mali za Kudumu Halisi (Net)', formatTZS(bs.netFixedAssets)],
      ['JUMLA YA MALI (ASSETS)', formatTZS(bs.totalAssets)],
      ['MADENI: Malipo & Mishahara Inayodaiwa', formatTZS(bs.payables2110 + bs.salariesPayable2120)],
      ['MADENI: Kodi za TRA (PAYE, SDL, VAT)', formatTZS(bs.payePayable2210 + bs.sdlPayable2220 + bs.vatPayable2240 + bs.otherPayrollPayable2230)],
      ['MADENI: Mikopo ya Benki / Wawekezaji', formatTZS(bs.borrowings2300)],
      ['JUMLA YA MADENI (LIABILITIES)', formatTZS(bs.totalLiabilities)],
      ['MTAJI: Mtaji + Faida Iliyobakizwa - Drawings', formatTZS(bs.totalEquity)],
      ['JUMLA YA MADENI + MTAJI', formatTZS(bs.totalLiabilitiesAndEquity)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    columnStyles: { 1: { halign: 'right' } },
  });

  // Page 2: Cash Flow + Trial Balance
  doc.addPage();
  cursorY = 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Mtiririko wa Fedha (Cash Flow Statement)', margin, cursorY);
  cursorY += 3;

  const cf = report.cashFlow;
  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    head: [['Shughuli', 'Kiasi (TZS)']],
    body: [
      ['Riba, Adhabu & Ada Zilizopokelewa', formatTZS(cf.interestAndFeesReceived)],
      ['Mtaji wa Mikopo Uliorudishwa', formatTZS(cf.principalRecovered)],
      ['Mikopo Iliyotolewa', `-${formatTZS(cf.loansDisbursed)}`],
      ['Mishahara & Matumizi Yaliyolipwa', `-${formatTZS(cf.salariesPaid + cf.expensesPaid)}`],
      ['Malipo ya Kodi (VAT)', `-${formatTZS(cf.taxesPaid)}`],
      ['Mtiririko Halisi wa Uendeshaji', formatTZS(cf.netOperating)],
      ['Mtiririko wa Uwekezaji (Mali za Kudumu)', formatTZS(cf.netInvesting)],
      ['Mtiririko wa Ufadhili (Mtaji/Mikopo/Drawings)', formatTZS(cf.netFinancing)],
      ['Salio la Fedha Mwanzo wa Kipindi', formatTZS(cf.openingCash)],
      ['SALIO LA FEDHA MWISHO WA KIPINDI', formatTZS(cf.closingCash)],
    ],
    theme: 'striped',
    headStyles: { fillColor: [30, 64, 175], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 8.5 },
    columnStyles: { 1: { halign: 'right' } },
  });

  cursorY = (doc.lastAutoTable?.finalY || cursorY) + 9;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('4. Mizani ya Majaribio (Trial Balance)', margin, cursorY);
  cursorY += 3;

  const activeTbRows = report.trialBalanceRows.filter(
    (r) => r.closingDebit > 0 || r.closingCredit > 0,
  );
  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    head: [['Namba', 'Akaunti', 'Debit (TZS)', 'Credit (TZS)']],
    body: [
      ...activeTbRows.map((r) => [
        r.code,
        r.name,
        r.closingDebit > 0 ? formatTZS(r.closingDebit) : '-',
        r.closingCredit > 0 ? formatTZS(r.closingCredit) : '-',
      ]),
      ['', 'JUMLA', formatTZS(report.trialTotalDebit), formatTZS(report.trialTotalCredit)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8 },
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' } },
  });

  cursorY = (doc.lastAutoTable?.finalY || cursorY) + 9;
  if (cursorY > 215) {
    doc.addPage();
    cursorY = 20;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('5. Muhtasari wa Umri wa Madeni ya Mikopo (Loan Aging)', margin, cursorY);
  cursorY += 3;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    head: [['Kundi', 'Idadi', 'Mtaji Salio', 'Jumla Salio', 'Akiba (%)', 'Akiba (TZS)']],
    body: [
      ...report.loanAging.buckets.map((b) => [
        b.label,
        String(b.count),
        formatTZS(b.principalOutstanding),
        formatTZS(b.totalOutstanding),
        `${b.provisionRatePct}%`,
        formatTZS(b.provisionAmount),
      ]),
      [
        'JUMLA',
        String(report.loanAging.rows.length),
        formatTZS(report.loanAging.totalPrincipalOutstanding),
        formatTZS(report.loanAging.totalBalanceOutstanding),
        `PAR>30: ${report.loanAging.par30Pct.toFixed(1)}%`,
        formatTZS(report.loanAging.totalProvision),
      ],
    ],
    theme: 'striped',
    headStyles: { fillColor: [180, 83, 9], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8 },
    columnStyles: { 1: { halign: 'center' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 5: { halign: 'right' } },
  });

  // Signatures
  let sigY = (doc.lastAutoTable?.finalY || cursorY) + 14;
  if (sigY > 255) {
    doc.addPage();
    sigY = 25;
  }
  doc.setDrawColor(148, 163, 184);
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  const cols = [margin, margin + 62, margin + 124];
  const titles = ['Imeandaliwa na (Mhasibu)', 'Imethibitishwa na (Mkurugenzi)', 'Imekaguliwa na (Mkaguzi)'];
  cols.forEach((x, idx) => {
    doc.line(x, sigY + 10, x + 52, sigY + 10);
    doc.setFont('helvetica', 'bold');
    doc.text(titles[idx], x, sigY + 15);
    doc.setFont('helvetica', 'normal');
    doc.text('Tarehe: ______________', x, sigY + 20);
  });

  drawWatermarkAndFooters(doc, effectiveLogo, cName);
  doc.save(`Mahesabu_ya_Kihasibu_${sanitizeFileSlug(cName)}_${report.periodStart}_${report.periodEnd}.pdf`);
}
