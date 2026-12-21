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
  getPaymentMethodLabel,
  OFFICIAL_COMPANY_EMAIL,
  todayISO,
} from '../utils/finance';
import {
  calculateMonthlyPaye,
  ExpensesPnlExportSummary,
  TRA_SDL_RATE,
} from '../utils/traTax';

type DocWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY: number };
};

function drawLogo(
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

function drawWatermarkAndFooters(doc: jsPDF, logoDataUrl: string | undefined): void {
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
      `Taarifa ya Mapato & Matumizi ya Ofisi · ${formatDateSW(todayISO())}`,
      15,
      pageHeight - 8,
    );
    doc.text(`Ukurasa ${i} / ${pageCount}`, pageWidth - 15, pageHeight - 8, { align: 'right' });
  }
}

export async function downloadExpensesPnlPdf(
  company: CompanySettings,
  summary: ExpensesPnlExportSummary,
): Promise<void> {
  const effectiveLogo = (await resolveEffectivePdfLogoDataUrl(company.logoDataUrl)) || undefined;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as DocWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;

  // Header Band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(4, 120, 87);
  doc.rect(0, 34, pageWidth, 2, 'F');

  const hasLogo = drawLogo(doc, effectiveLogo, margin, 6, 22, 22);
  const textX = hasLogo ? margin + 27 : margin;

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text((company.companyName || 'MM-MICROFINANCE').toUpperCase(), textX, 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(203, 213, 225);
  doc.text(formatOfficeContractAddress(company), textX, 20);
  doc.text(
    `Simu: ${company.phone || '-'} · ${company.email || OFFICIAL_COMPANY_EMAIL}`,
    textX,
    25.5,
  );

  doc.setTextColor(251, 191, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('MAPATO & MATUMIZI YA OFISI', pageWidth - margin, 14, { align: 'right' });
  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(summary.periodLabel, pageWidth - margin, 20, { align: 'right' });
  doc.text(`${summary.start} hadi ${summary.end}`, pageWidth - margin, 25.5, { align: 'right' });

  let y = 44;

  // Executive P&L Summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(4, 120, 87);
  doc.text('1. MUHTASARI WA MAPATO NA MATUMIZI (P&L)', margin, y);
  y += 2;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.3 },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
    head: [['Kipengele', 'Kiasi (TZS)']],
    body: [
      ['Mapato ya Riba (Interest Earned)', formatTZS(summary.interestEarned)],
      ['Mapato ya Adhabu (Penalties)', formatTZS(summary.penaltyEarned)],
      ['Ada Zingine za Huduma', formatTZS(summary.taxableFeeIncome)],
      [
        { content: 'JUMLA YA MAPATO YA UENDESHAJI', styles: { fontStyle: 'bold', fillColor: [236, 253, 245] } },
        { content: formatTZS(summary.totalOperatingIncome), styles: { fontStyle: 'bold', fillColor: [236, 253, 245] } },
      ],
      ['Rejesho la Mtaji (Cash Flow — si faida)', formatTZS(summary.principalRecovered)],
      ['(-) Mishahara ya Wafanyakazi & SDL 3.5%', `-${formatTZS(summary.payrollTotalCost)}`],
      ['(-) Matumizi ya Ofisi', `-${formatTZS(summary.officeExpensesTotal)}`],
      ['(-) Malipo ya VAT (TRA)', `-${formatTZS(summary.vatPaymentsTotal)}`],
      ['(-) Matumizi Mengine', `-${formatTZS(summary.otherExpensesTotal)}`],
      [
        { content: 'JUMLA YA MATUMIZI YOTE', styles: { fontStyle: 'bold', fillColor: [254, 242, 242] } },
        { content: `-${formatTZS(summary.totalOutflows)}`, styles: { fontStyle: 'bold', fillColor: [254, 242, 242] } },
      ],
      [
        {
          content: summary.netProfit >= 0 ? 'SALIO HALISI / FAIDA YA OFISI' : 'HASARA YA KIPINDI HIKI',
          styles: {
            fontStyle: 'bold',
            fillColor: summary.netProfit >= 0 ? [209, 250, 229] : [254, 226, 226],
          },
        },
        {
          content: formatTZS(summary.netProfit),
          styles: {
            fontStyle: 'bold',
            fillColor: summary.netProfit >= 0 ? [209, 250, 229] : [254, 226, 226],
          },
        },
      ],
      ['Malipo Yanayosubiri (Pending / Haijalipwa)', formatTZS(summary.pendingTotal)],
    ],
  });

  y = (doc.lastAutoTable?.finalY || y + 40) + 6;

  // Payroll Table
  if (summary.payrollItems.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(4, 120, 87);
    doc.text('2. MISHAHARA YA WAFANYAKAZI', margin, y);
    y += 2;
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: { fillColor: [51, 65, 85], fontSize: 7.8 },
      styles: { fontSize: 7.6, cellPadding: 2 },
      columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
      head: [['Mwezi', 'Mfanyakazi', 'Hali', 'Ghafi', 'PAYE', 'Halisi']],
      body: summary.payrollItems.map((p) => {
        const paye = calculateMonthlyPaye(p.grossSalary, p.secondaryEmployment);
        const net = Math.max(
          0,
          p.grossSalary + (p.allowances || 0) - paye - (p.otherDeductions || 0),
        );
        const sdl = summary.sdlApplicable ? Math.round(p.grossSalary * TRA_SDL_RATE) : 0;
        return [
          p.periodMonth,
          `${p.employeeName}${sdl > 0 ? ` (+SDL ${formatTZS(sdl)})` : ''}`,
          p.paymentStatus === 'paid' ? 'Imelipwa' : 'Haijalipwa',
          formatTZS(p.grossSalary),
          formatTZS(paye),
          formatTZS(net),
        ];
      }),
    });
    y = (doc.lastAutoTable?.finalY || y + 30) + 6;
  }

  // Office & Other Expenses helper
  const drawExpTable = (title: string, items: ExpensesPnlExportSummary['officeItems']) => {
    if (items.length === 0) return;
    if (y > 235) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(4, 120, 87);
    doc.text(title, margin, y);
    y += 2;
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: { fillColor: [51, 65, 85], fontSize: 7.8 },
      styles: { fontSize: 7.6, cellPadding: 2 },
      columnStyles: { 4: { halign: 'right' } },
      head: [['Tarehe', 'Aina / Maelezo', 'Njia / Risiti', 'Hali', 'Kiasi (TZS)']],
      body: items.map((e) => [
        e.date,
        `${e.category}${e.description ? ` - ${e.description}` : ''}`,
        `${e.paymentMethod ? getPaymentMethodLabel(e.paymentMethod) : '-'}${e.receiptRef ? ` (${e.receiptRef})` : ''}`,
        e.paymentStatus === 'pending' ? 'Haijalipwa' : 'Imelipwa',
        formatTZS(e.amount),
      ]),
    });
    y = (doc.lastAutoTable?.finalY || y + 30) + 6;
  };

  drawExpTable('3. MATUMIZI YA OFISI', summary.officeItems);
  drawExpTable('4. MATUMIZI MENGINE', summary.otherItems);

  // VAT Payments Table
  if (summary.vatPaymentItems.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(4, 120, 87);
    doc.text('5. MALIPO YA VAT (TRA)', margin, y);
    y += 2;
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: { fillColor: [51, 65, 85], fontSize: 7.8 },
      styles: { fontSize: 7.6, cellPadding: 2 },
      columnStyles: { 4: { halign: 'right' } },
      head: [['Tarehe', 'Maelezo', 'PRN / Control No', 'Hali', 'Kiasi (TZS)']],
      body: summary.vatPaymentItems.map((v) => [
        v.date,
        v.description || `Malipo ya VAT (${v.periodMonth})`,
        v.controlNumber || '-',
        v.paymentStatus === 'pending' ? 'Haijalipwa' : 'Imelipwa',
        formatTZS(v.amount),
      ]),
    });
    y = (doc.lastAutoTable?.finalY || y + 30) + 6;
  }

  // Signature block
  if (y > 250) {
    doc.addPage();
    y = 20;
  }
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, pageWidth - margin * 2, 24, 2, 2, 'FD');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('IDHINI YA MHASIBU / MKURUGENZI', margin + 4, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Imeandaliwa na: ___________________________`, margin + 4, y + 14);
  doc.text(`Imethibitishwa na: ___________________________`, margin + 98, y + 14);
  doc.text(`Tarehe: ${formatDateSW(todayISO())}`, margin + 4, y + 20);
  doc.text('Saini & Muhuri: ___________________________', margin + 98, y + 20);

  drawWatermarkAndFooters(doc, effectiveLogo);

  const safeName = (company.companyName || 'MM-MICROFINANCE').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`Mapato_Matumizi_${safeName}_${summary.start}_${summary.end}.pdf`);
}
