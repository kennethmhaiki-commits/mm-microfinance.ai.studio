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
  calculateMonthlyPaye,
  calculateWhtAmount,
  TRA_RETURN_TYPE_LABELS,
  TRA_SDL_RATE,
  TRA_WHT_CATEGORY_META,
  TraReturnType,
  TraTaxComputation,
  TraTaxProfile,
} from '../utils/traTax';

type DocWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY: number };
};

function drawTraLogo(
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
    const imgW = Math.max(1, props.width || 1);
    const imgH = Math.max(1, props.height || 1);
    const scale = Math.min((boxW - pad * 2) / imgW, (boxH - pad * 2) / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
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

function drawWatermarkOnAllPages(doc: jsPDF, logoDataUrl: string | undefined): void {
  const fmt = getPdfImageFormatFromDataUrl(logoDataUrl);
  if (!fmt || !logoDataUrl) return;
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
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
      // Skip watermark if graphics state unavailable
    }

    // Footer page number
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Ripoti ya Maandalizi ya TRA · Imeandaliwa ${formatDateSW(todayISO())}`,
      15,
      pageHeight - 8,
    );
    doc.text(`Ukurasa ${i} / ${pageCount}`, pageWidth - 15, pageHeight - 8, { align: 'right' });
  }
}

export async function downloadTraReturnPdf(params: {
  company: CompanySettings;
  profile: TraTaxProfile;
  computation: TraTaxComputation;
  returnType?: TraReturnType;
  controlNumber?: string;
}): Promise<void> {
  const { company, profile, computation: comp, controlNumber } = params;
  const returnType: TraReturnType = params.returnType || 'combined_summary';
  const effectiveLogo = await resolveEffectivePdfLogoDataUrl(company.logoDataUrl);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as DocWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;

  // Header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(4, 120, 87);
  doc.rect(0, 34, pageWidth, 2, 'F');

  const hasLogo = drawTraLogo(doc, effectiveLogo || undefined, margin, 6, 22, 22);
  const textX = hasLogo ? margin + 27 : margin;

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text((company.companyName || 'MM-MICROFINANCE').toUpperCase(), textX, 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(formatOfficeContractAddress(company), textX, 20);
  doc.text(
    `Simu: ${company.phone || '-'} · Barua pepe: ${company.email || OFFICIAL_COMPANY_EMAIL}`,
    textX,
    25.5,
  );

  doc.setTextColor(251, 191, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('TAARIFA YA KODI (TRA)', pageWidth - margin, 14, { align: 'right' });
  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(comp.period.label, pageWidth - margin, 20, { align: 'right' });
  doc.text(`TIN: ${profile.tin || 'Haijawekwa'}`, pageWidth - margin, 25.5, { align: 'right' });

  let y = 43;

  // Title & Metadata block
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(TRA_RETURN_TYPE_LABELS[returnType].toUpperCase(), margin, y);
  y += 5;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.2, textColor: [30, 41, 59] },
    body: [
      [
        { content: 'Jina la Mlipakodi:', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
        company.companyName || 'MM-MICROFINANCE',
        { content: 'Namba ya TIN:', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
        profile.tin || '-',
      ],
      [
        { content: 'Mkoa / Ofisi ya TRA:', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
        profile.taxOfficeRegion || '-',
        { content: 'Namba ya VRN (VAT):', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
        profile.vatRegistered ? profile.vrn || 'Inasubiri' : 'Haijasajiliwa (Msamaha Riba)',
      ],
      [
        { content: 'Kipindi cha Hesabu:', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
        `${comp.period.start} hadi ${comp.period.end}`,
        { content: 'Control / PRN No:', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
        controlNumber || '-',
      ],
    ],
  });

  y = (doc.lastAutoTable?.finalY || y + 20) + 6;

  // Section 1: Income Tax / CIT Summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(4, 120, 87);
  doc.text('1. MUHTASARI WA MAPATO & KODI YA MAPATO (CIT)', margin, y);
  y += 2;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.3 },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
    head: [['Kipengele', 'Kiasi (TZS)']],
    body: [
      ['Riba Iliyopokelewa (Interest Earned - Inatozwa Kodi)', formatTZS(comp.interestEarned)],
      ['Adhabu Zilizopokelewa (Penalties - Inatozwa Kodi)', formatTZS(comp.penaltyEarned)],
      ['Ada Zingine Zinazotozwa Kodi/VAT', formatTZS(comp.taxableFeeIncome)],
      [
        { content: 'JUMLA YA MAPATO YANAYOTOZWA KODI', styles: { fontStyle: 'bold', fillColor: [236, 253, 245] } },
        { content: formatTZS(comp.grossTaxableRevenue), styles: { fontStyle: 'bold', fillColor: [236, 253, 245] } },
      ],
      ['Rejesho la Mtaji (Principal Recovered - HAITOZWI KODI)', formatTZS(comp.principalRecovered)],
      ['Gharama za Uendeshaji Zinazokubalika', formatTZS(comp.allowableExpenses)],
      [
        'Mishahara Ghafi & SDL (Ikiunganishwa)',
        formatTZS(comp.includePayrollAsExpense ? comp.employerPayrollCost : 0),
      ],
      [
        { content: 'FAIDA / (HASARA) KABLA YA KODI', styles: { fontStyle: 'bold' } },
        { content: formatTZS(comp.netTaxableProfit), styles: { fontStyle: 'bold' } },
      ],
      ['Kodi ya Makampuni (CIT 30%)', formatTZS(comp.corporateTax30)],
      ['Alternative Minimum Tax (AMT 1% ya Mapato)', formatTZS(comp.amtTax1Pct)],
      [
        {
          content:
            profile.taxRegime === 'amt_loss_1pct'
              ? 'KODI INAYODAIWA (Max kati ya CIT 30% na AMT 1%)'
              : 'KODI YA MAPATO INAYODAIWA (CIT 30%)',
          styles: { fontStyle: 'bold', fillColor: [254, 243, 199], textColor: [120, 53, 15] },
        },
        {
          content: formatTZS(comp.estimatedIncomeTaxDue),
          styles: { fontStyle: 'bold', fillColor: [254, 243, 199], textColor: [120, 53, 15] },
        },
      ],
      ['Kadirio la Awamu ya Robo Mwaka (Provisional 1/4)', formatTZS(comp.quarterlyInstalmentEstimate)],
    ],
  });

  y = (doc.lastAutoTable?.finalY || y + 50) + 6;

  // Section 2: Statutory Monthly Taxes Summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(4, 120, 87);
  doc.text('2. MUHTASARI WA RETURN ZA KILA MWEZI (STATUTORY)', margin, y);
  y += 2;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: { fillColor: [4, 120, 87], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.3 },
    columnStyles: { 2: { halign: 'right', fontStyle: 'bold' } },
    head: [['Aina ya Kodi', 'Tarehe ya Mwisho', 'Kiasi (TZS)']],
    body: [
      ['PAYE (Mishahara)', formatDateSW(comp.period.nextPayeSdlWhtDueDate), formatTZS(comp.payeTotal)],
      [
        `SDL (3.5% ${profile.sdlApplicable ? 'Inatumika' : 'Chini ya wafanyakazi 10'})`,
        formatDateSW(comp.period.nextPayeSdlWhtDueDate),
        formatTZS(comp.sdlTotal),
      ],
      ['Kodi ya Zuio (WHT)', formatDateSW(comp.period.nextPayeSdlWhtDueDate), formatTZS(comp.whtTotal)],
      [
        profile.vatRegistered ? 'VAT Halisi (18%)' : 'VAT (Haijasajiliwa / Riba Msamaha)',
        formatDateSW(comp.period.nextVatDueDate),
        formatTZS(comp.netVatPayable),
      ],
      [
        { content: 'JUMLA YA KODI ZA MWEZI', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
        { content: '-', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
        { content: formatTZS(comp.totalMonthlyStatutoryDue), styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
      ],
    ],
  });

  y = (doc.lastAutoTable?.finalY || y + 35) + 6;

  // Section 3: Expenses Schedule
  if (comp.filteredExpenses.length > 0 && (returnType === 'combined_summary' || returnType === 'cit_final' || returnType === 'cit_provisional')) {
    if (y > 235) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(4, 120, 87);
    doc.text('3. ORODHA YA GHARAMA ZA UENDESHAJI', margin, y);
    y += 2;
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: { fillColor: [51, 65, 85], fontSize: 8 },
      styles: { fontSize: 7.8, cellPadding: 2 },
      columnStyles: { 4: { halign: 'right' } },
      head: [['Tarehe', 'Aina / Maelezo', 'Risiti/EFD', 'TRA', 'Kiasi (TZS)']],
      body: comp.filteredExpenses.map((e) => [
        e.date,
        `${e.category}${e.description ? ` - ${e.description}` : ''}`,
        e.receiptRef || '-',
        e.allowable ? 'Ndio' : 'Hapana',
        formatTZS(e.amount),
      ]),
    });
    y = (doc.lastAutoTable?.finalY || y + 30) + 6;
  }

  // Section 4: Payroll Schedule
  if (comp.filteredPayroll.length > 0 && (returnType === 'combined_summary' || returnType === 'paye_sdl')) {
    if (y > 235) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(4, 120, 87);
    doc.text('4. JEDWALI LA MISHAHARA (PAYE & SDL)', margin, y);
    y += 2;
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: { fillColor: [51, 65, 85], fontSize: 8 },
      styles: { fontSize: 7.8, cellPadding: 2 },
      columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
      head: [['Mwezi', 'Mfanyakazi', 'TIN/NIDA', 'Mshahara', 'PAYE', 'SDL 3.5%']],
      body: comp.filteredPayroll.map((p) => [
        p.periodMonth,
        `${p.employeeName}${p.secondaryEmployment ? ' (Pili)' : ''}`,
        p.tinOrId || '-',
        formatTZS(p.grossSalary),
        formatTZS(calculateMonthlyPaye(p.grossSalary, p.secondaryEmployment)),
        formatTZS(profile.sdlApplicable ? Math.round(p.grossSalary * TRA_SDL_RATE) : 0),
      ]),
    });
    y = (doc.lastAutoTable?.finalY || y + 30) + 6;
  }

  // Section 5: WHT Schedule
  if (comp.filteredWht.length > 0 && (returnType === 'combined_summary' || returnType === 'wht')) {
    if (y > 235) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(4, 120, 87);
    doc.text('5. JEDWALI LA KODI YA ZUIO (WHT)', margin, y);
    y += 2;
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: { fillColor: [51, 65, 85], fontSize: 8 },
      styles: { fontSize: 7.8, cellPadding: 2 },
      columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' } },
      head: [['Tarehe', 'Mlipwaji', 'TIN', 'Aina ya Malipo', 'Ghafi', 'WHT']],
      body: comp.filteredWht.map((w) => [
        w.date,
        w.payeeName,
        w.payeeTin || '-',
        TRA_WHT_CATEGORY_META[w.category]?.label || w.category,
        formatTZS(w.grossAmount),
        formatTZS(calculateWhtAmount(w.grossAmount, w.category)),
      ]),
    });
    y = (doc.lastAutoTable?.finalY || y + 30) + 6;
  }

  // Declaration & Signature
  if (y > 240) {
    doc.addPage();
    y = 20;
  }
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, pageWidth - margin * 2, 34, 2, 2, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('UTHIBITISHO NA SAINI YA MAANDALIZI', margin + 4, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Taarifa hii imeandaliwa kwa kutumia rekodi za mikopo, marejesho, gharama, mishahara na WHT kwa viwango vya TRA 2025/2026.',
    margin + 4,
    y + 11.5,
  );
  doc.text(
    'Tafadhali hakiki na Mhasibu/CPA kabla ya uwasilishaji wa mwisho kwenye mfumo wa TRA e-Filing.',
    margin + 4,
    y + 16,
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(8.2);
  doc.text(
    `Mwandaaji: ${profile.preparerName || company.lenderName || '_______________________'}`,
    margin + 4,
    y + 25,
  );
  doc.text(`CPA Reg: ${profile.cpaNumber || '_______________'}`, margin + 90, y + 25);
  doc.text('Saini & Muhuri: _______________________', margin + 4, y + 31);
  doc.text(`Tarehe: ${formatDateSW(todayISO())}`, margin + 90, y + 31);

  drawWatermarkOnAllPages(doc, effectiveLogo || undefined);

  const safeName = (company.companyName || 'MM-MICROFINANCE').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`TRA_${returnType}_${safeName}_${comp.period.shortCode}.pdf`);
}
