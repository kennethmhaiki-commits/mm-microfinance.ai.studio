import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CompanySettings, Customer, Loan, Repayment } from '../types';
import {
  calculateLoan,
  ContractOptions,
  formatDateSW,
  formatOfficeContractAddress,
  formatTZS,
  getContractNumber,
  getFrequencyLabel,
  getLoanPaidTotal,
  getLoanRemainingBalance,
  getPaymentMethodLabel,
  getProcessingFeeText,
  numberToSwahiliWords,
  OFFICIAL_COMPANY_EMAIL,
  OFFICIAL_DOMAIN,
  todayISO,
} from '../utils/finance';
import {
  getPdfImageFormatFromDataUrl,
  resolveEffectivePdfLogoDataUrl,
} from '../utils/companyLogo';

type DocWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY: number };
};

function drawCompanyLogoPdf(
  doc: jsPDF,
  logoDataUrl: string | undefined,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  withWhiteBadge = false,
): boolean {
  const fmt = getPdfImageFormatFromDataUrl(logoDataUrl);
  if (!fmt || !logoDataUrl) return false;
  try {
    if (withWhiteBadge) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(boxX, boxY, boxW, boxH, 2, 2, 'F');
    }
    const pad = withWhiteBadge ? 1.2 : 0;
    const availW = Math.max(1, boxW - pad * 2);
    const availH = Math.max(1, boxH - pad * 2);
    const props = doc.getImageProperties(logoDataUrl);
    const imgW = Math.max(1, props.width || 1);
    const imgH = Math.max(1, props.height || 1);
    const scale = Math.min(availW / imgW, availH / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const drawX = boxX + (boxW - drawW) / 2;
    const drawY = boxY + (boxH - drawH) / 2;
    doc.addImage(logoDataUrl, fmt, drawX, drawY, drawW, drawH);
    return true;
  } catch {
    return false;
  }
}

function sanitizeFileSegment(text: string): string {
  return text
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Mteja';
}

function getLoanStatusLabelSW(loan: Loan): string {
  if (loan.status === 'completed') return 'Amemaliza';
  if (loan.status === 'overdue' || loan.endDate < todayISO()) return 'Imechelewa';
  return 'Anaendelea';
}

function addPageFooters(doc: jsPDF, companyName: string): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${companyName} - Ripoti Rasmi ya Mfumo wa Mikopo`,
      14,
      pageHeight - 8,
    );
    doc.text(
      `Ukurasa ${i} kati ya ${pageCount}`,
      pageWidth - 14,
      pageHeight - 8,
      { align: 'right' },
    );
  }
}

function drawSpacedCenteredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
  letterSpacing: number,
): void {
  const chars = Array.from(text);
  if (chars.length === 0) return;
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth =
    widths.reduce((sum, w) => sum + w, 0) + letterSpacing * Math.max(0, chars.length - 1);
  let cursorX = cx - totalWidth / 2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  chars.forEach((ch, idx) => {
    ctx.fillText(ch, cursorX, y);
    cursorX += widths[idx] + letterSpacing;
  });
}

function drawArcText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  radius: number,
  isTop: boolean,
  letterSpacing: number,
): void {
  const chars = Array.from(text);
  if (chars.length === 0) return;
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth =
    widths.reduce((sum, w) => sum + w, 0) + letterSpacing * Math.max(0, chars.length - 1);
  const totalAngle = totalWidth / radius;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  if (isTop) {
    let angle = -Math.PI / 2 - totalAngle / 2;
    chars.forEach((ch, idx) => {
      const w = widths[idx];
      const midAngle = angle + w / (2 * radius);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(midAngle + Math.PI / 2);
      ctx.fillText(ch, 0, -radius);
      ctx.restore();
      angle += (w + letterSpacing) / radius;
    });
  } else {
    let angle = Math.PI / 2 + totalAngle / 2;
    chars.forEach((ch, idx) => {
      const w = widths[idx];
      const midAngle = angle - w / (2 * radius);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(midAngle - Math.PI / 2);
      ctx.fillText(ch, 0, radius);
      ctx.restore();
      angle -= (w + letterSpacing) / radius;
    });
  }
}

function createOfficeStampPngDataUrl(
  dateStr: string,
  dateLabel = 'TAREHE YA MKOPO',
): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const scale = 3;
    const logicalSize = 180;
    const canvas = document.createElement('canvas');
    canvas.width = logicalSize * scale;
    canvas.height = logicalSize * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const ink = '#1e3a8a';
    const fontFamily = '"Plus Jakarta Sans", "Public Sans", Arial, Helvetica, sans-serif';
    const formattedDate = formatDateSW(dateStr).toUpperCase();

    ctx.scale(scale, scale);
    ctx.translate(90, 90);
    ctx.rotate((-6 * Math.PI) / 180);
    ctx.translate(-90, -90);

    // Outer circle with subtle ink tint
    ctx.beginPath();
    ctx.arc(90, 90, 82, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30, 58, 138, 0.04)';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = ink;
    ctx.stroke();

    // Middle ring
    ctx.beginPath();
    ctx.arc(90, 90, 76, 0, Math.PI * 2);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = ink;
    ctx.stroke();

    // Inner ring
    ctx.beginPath();
    ctx.arc(90, 90, 48, 0, Math.PI * 2);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = ink;
    ctx.stroke();

    ctx.fillStyle = ink;

    // Top curved arc text
    ctx.font = `800 10px ${fontFamily}`;
    drawArcText(ctx, 'MM MICROFINANCE-TANDAHIMBA', 90, 90, 62, true, 1);

    // Bottom curved arc text
    ctx.font = `700 8.2px ${fontFamily}`;
    drawArcText(ctx, '★ MHURI RASMI WA OFISI ★', 90, 90, 66, false, 1);

    // Upper inner label
    ctx.font = `700 6.5px ${fontFamily}`;
    drawSpacedCenteredText(ctx, 'OFISI YA MIKOPO', 90, 62, 0.8);

    // Divider 1
    ctx.beginPath();
    ctx.moveTo(44, 69);
    ctx.lineTo(136, 69);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = ink;
    ctx.stroke();

    // Date label
    ctx.font = `700 6.5px ${fontFamily}`;
    drawSpacedCenteredText(ctx, dateLabel.toUpperCase(), 90, 81, 0.6);

    // Date text (auto-fit inside inner circle)
    let dateFontSize = 12.5;
    ctx.font = `800 ${dateFontSize}px ${fontFamily}`;
    while (ctx.measureText(formattedDate).width > 82 && dateFontSize > 8.5) {
      dateFontSize -= 0.5;
      ctx.font = `800 ${dateFontSize}px ${fontFamily}`;
    }
    drawSpacedCenteredText(ctx, formattedDate, 90, 99, 0.8);

    // Divider 2
    ctx.beginPath();
    ctx.moveTo(44, 109);
    ctx.lineTo(136, 109);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = ink;
    ctx.stroke();

    // Bottom inner label
    ctx.font = `700 6.5px ${fontFamily}`;
    drawSpacedCenteredText(ctx, 'IMETHIBITISHWA', 90, 122, 0.8);

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export function drawOfficeStampPdf(
  doc: jsPDF,
  cx: number,
  cy: number,
  sizeMm: number,
  dateStr: string,
  dateLabel = 'TAREHE YA MKOPO',
): void {
  const pngDataUrl = createOfficeStampPngDataUrl(dateStr, dateLabel);
  if (pngDataUrl) {
    doc.addImage(pngDataUrl, 'PNG', cx - sizeMm / 2, cy - sizeMm / 2, sizeMm, sizeMm);
    return;
  }

  // Fallback pure-vector stamp if Canvas 2D is unavailable
  const rOuter = sizeMm * 0.455;
  const rMid = sizeMm * 0.422;
  const rInner = sizeMm * 0.266;
  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.9);
  doc.circle(cx, cy, rOuter, 'S');
  doc.setLineWidth(0.35);
  doc.circle(cx, cy, rMid, 'S');
  doc.circle(cx, cy, rInner, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(30, 58, 138);
  doc.setFontSize(5);
  doc.text('MM MICROFINANCE-TANDAHIMBA', cx, cy - rInner - 2.2, { align: 'center' });
  doc.text('* MHURI RASMI WA OFISI *', cx, cy + rInner + 3.6, { align: 'center' });
  doc.setFontSize(4.6);
  doc.text('OFISI YA MIKOPO', cx, cy - 5.2, { align: 'center' });
  doc.line(cx - rInner * 0.82, cy - 3.5, cx + rInner * 0.82, cy - 3.5);
  doc.text(dateLabel.toUpperCase(), cx, cy - 1.2, { align: 'center' });
  doc.setFontSize(6.2);
  doc.text(formatDateSW(dateStr).toUpperCase(), cx, cy + 2.2, { align: 'center' });
  doc.line(cx - rInner * 0.82, cy + 3.8, cx + rInner * 0.82, cy + 3.8);
  doc.setFontSize(4.5);
  doc.text('IMETHIBITISHWA', cx, cy + 7.2, { align: 'center' });
}

export interface CustomerStatementParams {
  customer: Customer;
  loans: Loan[];
  repayments: Repayment[];
  company: CompanySettings;
}

export async function downloadCustomerStatementPdf({
  customer,
  loans,
  repayments,
  company,
}: CustomerStatementParams): Promise<void> {
  const effectivePdfLogo = await resolveEffectivePdfLogoDataUrl(company.logoDataUrl);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as DocWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const today = todayISO();

  const custLoans = loans.filter((l) => l.customerId === customer.id);
  const custLoanIds = new Set(custLoans.map((l) => l.id));
  const custRepayments = repayments
    .filter((r) => r.customerId === customer.id || custLoanIds.has(r.loanId))
    .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));

  const totalPrincipal = custLoans.reduce((s, l) => s + (l.principal || 0), 0);
  const totalInterest = custLoans.reduce((s, l) => s + (l.totalInterest || 0), 0);
  const totalPenalty = custLoans.reduce((s, l) => s + (l.penaltyApplied || 0), 0);
  const totalDue = custLoans.reduce((s, l) => s + (l.totalDue || 0), 0);
  const totalPaid = custLoans.reduce((s, l) => s + getLoanPaidTotal(l), 0);
  const totalRemaining = custLoans.reduce((s, l) => s + getLoanRemainingBalance(l), 0);

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 32, 'F');

  const hasLogo = drawCompanyLogoPdf(doc, effectivePdfLogo || undefined, 14, 5, 22, 22, true);
  const headerTextX = hasLogo ? 40 : 14;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(255, 255, 255);
  doc.text(company.companyName.toUpperCase(), headerTextX, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  const companyContact = [
    [company.district, company.region].filter(Boolean).join(', '),
    company.phone ? `Simu: ${company.phone}` : '',
    company.email ? `Email: ${company.email}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  doc.text(companyContact, headerTextX, 19.5, { maxWidth: pageWidth - headerTextX - 50 });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(110, 231, 183);
  doc.text('TAARIFA YA MTEJA NA MIKOPO (CUSTOMER STATEMENT)', headerTextX, 26.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(`Tarehe: ${formatDateSW(today)}`, pageWidth - 14, 13, { align: 'right' });
  doc.text(
    `Kumb: ST-${customer.id.slice(0, 6).toUpperCase()}`,
    pageWidth - 14,
    19.5,
    { align: 'right' },
  );

  // Customer & Guarantor Metadata Table
  autoTable(doc, {
    startY: 38,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 3,
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
    },
    head: [['TAARIFA ZA MKOPAJI', 'TAARIFA ZA MDHAMINI & DHAMANA']],
    body: [
      [
        [
          `Jina Kamili: ${customer.fullName}`,
          `Simu: ${customer.phone}`,
          `Email: ${customer.email || '-'}`,
          `Kitambulisho: ${customer.idNumber || '-'}`,
          `Anuani: ${customer.street}, ${customer.district}`,
          `Kazi / Biashara: ${customer.occupation || '-'}`,
          `Benki & Akaunti: ${customer.bankName || customer.bankAccountNumber ? `${customer.bankName || 'Benki'} - ${customer.bankAccountNumber || '-'}` : '-'}`,
        ].join('\n'),
        [
          `Jina la Mdhamini: ${customer.witnessName}`,
          `Simu ya Mdhamini: ${customer.witnessPhone}`,
          `Mtaa / Wilaya: ${[customer.witnessStreet, customer.witnessDistrict].filter(Boolean).join(', ') || customer.district}`,
          `Dhamana ya Mkopo: ${customer.collateral || '-'}`,
          `Check No. (Mtumishi): ${customer.isGovernmentEmployee ? customer.checkNumber || '-' : 'Si Mtumishi'}`,
          `Makato ya Moja kwa Moja: ${customer.bankMandateActive ? 'Ndiyo' : 'Hapana'}`,
          `Idadi ya Mikopo: ${custLoans.length}`,
        ].join('\n'),
      ],
    ],
    margin: { left: 14, right: 14 },
  });

  let nextY = (doc.lastAutoTable?.finalY ?? 76) + 6;

  // Summary Strip Table
  autoTable(doc, {
    startY: nextY,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 3,
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      halign: 'right',
    },
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [71, 85, 105],
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'right',
    },
    head: [['MTAJI ULIOKOPWA', 'RIBA + ADHABU', 'JUMLA YA DENI', 'JUMLA ALIYOLIPA', 'SALIO LINALODAIWA']],
    body: [
      [
        formatTZS(totalPrincipal),
        formatTZS(totalInterest + totalPenalty),
        formatTZS(totalDue),
        { content: formatTZS(totalPaid), styles: { textColor: [4, 120, 87], fontStyle: 'bold' } },
        { content: formatTZS(totalRemaining), styles: { textColor: [185, 28, 28], fontStyle: 'bold' } },
      ],
    ],
    margin: { left: 14, right: 14 },
  });

  nextY = (doc.lastAutoTable?.finalY ?? nextY + 18) + 8;

  // Section 1: Loans Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Orodha ya Mikopo ya Mteja', 14, nextY);

  if (custLoans.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Mteja huyu hana mkopo uliosajiliwa hadi sasa.', 14, nextY + 6);
    nextY += 14;
  } else {
    autoTable(doc, {
      startY: nextY + 3,
      theme: 'striped',
      styles: {
        font: 'helvetica',
        fontSize: 7.8,
        cellPadding: 2.4,
        textColor: [30, 41, 59],
      },
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      footStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'right' },
        8: { halign: 'right' },
        9: { halign: 'center' },
      },
      head: [
        [
          '#',
          'Aina ya Mkopo',
          'Kipindi',
          'Mtaji',
          'Riba',
          'Adhabu',
          'Jumla Deni',
          'Aliyolipa',
          'Salio',
          'Hali',
        ],
      ],
      body: custLoans.map((l, idx) => [
        String(idx + 1),
        `${l.loanTypeName}\n(${l.durationCount} ${l.frequency === 'weekly' ? 'wiki' : 'miezi'})`,
        `${formatDateSW(l.startDate)}\n-> ${formatDateSW(l.endDate)}`,
        formatTZS(l.principal),
        formatTZS(l.totalInterest),
        formatTZS(l.penaltyApplied || 0),
        formatTZS(l.totalDue),
        formatTZS(getLoanPaidTotal(l)),
        formatTZS(getLoanRemainingBalance(l)),
        getLoanStatusLabelSW(l),
      ]),
      foot: [
        [
          '',
          'JUMLA',
          '',
          formatTZS(totalPrincipal),
          formatTZS(totalInterest),
          formatTZS(totalPenalty),
          formatTZS(totalDue),
          formatTZS(totalPaid),
          formatTZS(totalRemaining),
          '',
        ],
      ],
      margin: { left: 14, right: 14 },
    });
    nextY = (doc.lastAutoTable?.finalY ?? nextY + 25) + 8;
  }

  // Section 2: Repayments History
  if (nextY > 245) {
    doc.addPage();
    nextY = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Historia ya Marejesho & Risiti za Malipo', 14, nextY);

  if (custRepayments.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Hakuna malipo au risiti zilizorekodiwa kwa mteja huyu hadi sasa.', 14, nextY + 6);
    nextY += 16;
  } else {
    const loanNameById = new Map(custLoans.map((l) => [l.id, l.loanTypeName]));
    const sumRepayPrincipal = custRepayments.reduce((s, r) => s + (r.principalPortion || 0), 0);
    const sumRepayInterest = custRepayments.reduce((s, r) => s + (r.interestPortion || 0), 0);
    const sumRepayPenalty = custRepayments.reduce((s, r) => s + (r.penaltyPortion || 0), 0);
    const sumRepayTotal = custRepayments.reduce((s, r) => s + (r.amount || 0), 0);

    autoTable(doc, {
      startY: nextY + 3,
      theme: 'striped',
      styles: {
        font: 'helvetica',
        fontSize: 7.8,
        cellPadding: 2.4,
        textColor: [30, 41, 59],
      },
      headStyles: {
        fillColor: [6, 95, 70],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      footStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
      },
      columnStyles: {
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
      },
      head: [['Na. Risiti', 'Tarehe', 'Mkopo', 'Mtaji', 'Riba', 'Adhabu', 'Jumla', 'Njia ya Malipo']],
      body: custRepayments.map((r) => [
        r.receiptNumber,
        formatDateSW(r.paymentDate),
        loanNameById.get(r.loanId) || 'Mkopo',
        formatTZS(r.principalPortion),
        formatTZS(r.interestPortion),
        formatTZS(r.penaltyPortion),
        formatTZS(r.amount),
        getPaymentMethodLabel(r.paymentMethod),
      ]),
      foot: [
        [
          'JUMLA',
          `${custRepayments.length} Risiti`,
          '',
          formatTZS(sumRepayPrincipal),
          formatTZS(sumRepayInterest),
          formatTZS(sumRepayPenalty),
          formatTZS(sumRepayTotal),
          '',
        ],
      ],
      margin: { left: 14, right: 14 },
    });
    nextY = (doc.lastAutoTable?.finalY ?? nextY + 25) + 10;
  }

  // Official Sign-off & Rubber Stamp Block
  if (nextY > 236) {
    doc.addPage();
    nextY = 20;
  }
  doc.setDrawColor(203, 213, 225);
  doc.line(14, nextY, pageWidth - 14, nextY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`UTHIBITISHO WA OFISI (${company.companyName} - ${company.district || 'TANDAHIMBA'})`, 14, nextY + 8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(`Tarehe ya Taarifa: ${formatDateSW(today)}`, 14, nextY + 14.5);
  doc.text('Sahihi ya Afisa: __________________________________', 14, nextY + 24);

  drawOfficeStampPdf(doc, pageWidth - 34, nextY + 22, 38, today, 'TAREHE YA TAARIFA');

  addPageFooters(doc, company.companyName);
  doc.save(`Customer_Statement_${sanitizeFileSegment(customer.fullName)}_${today}.pdf`);
}

export interface AllCustomersReportParams {
  rows: {
    customer: Customer;
    loans: Loan[];
    totalLoaned: number;
    totalPaid: number;
    totalRemaining: number;
    allCompleted: boolean;
  }[];
  company: CompanySettings;
  filterLabel: string;
  searchTerm?: string;
}

export async function downloadAllCustomersReportPdf({
  rows,
  company,
  filterLabel,
  searchTerm,
}: AllCustomersReportParams): Promise<void> {
  const effectivePdfLogo = await resolveEffectivePdfLogoDataUrl(company.logoDataUrl);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }) as DocWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const today = todayISO();

  const allLoans = rows.flatMap((r) => r.loans.map((loan) => ({ customer: r.customer, loan })));
  const grandPrincipal = allLoans.reduce((s, x) => s + (x.loan.principal || 0), 0);
  const grandInterest = allLoans.reduce((s, x) => s + (x.loan.totalInterest || 0), 0);
  const grandPenalty = allLoans.reduce((s, x) => s + (x.loan.penaltyApplied || 0), 0);
  const grandLoaned = rows.reduce((s, r) => s + r.totalLoaned, 0);
  const grandPaid = rows.reduce((s, r) => s + r.totalPaid, 0);
  const grandRemaining = rows.reduce((s, r) => s + r.totalRemaining, 0);

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 28, 'F');

  const hasAllReportLogo = drawCompanyLogoPdf(
    doc,
    effectivePdfLogo || undefined,
    14,
    4,
    20,
    20,
    true,
  );
  const allReportTextX = hasAllReportLogo ? 38 : 14;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text(company.companyName.toUpperCase(), allReportTextX, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${company.district}  |  Simu: ${company.phone}  |  Email: ${company.email || '-'}`,
    allReportTextX,
    17,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(110, 231, 183);
  doc.text('RIPOTI YA WATEJA NA MIKOPO INAYOHUSIKA', allReportTextX, 23.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(`Tarehe: ${formatDateSW(today)}`, pageWidth - 14, 11, { align: 'right' });
  const filterInfo = `Kigezo: ${filterLabel}${searchTerm ? ` | Utafutaji: "${searchTerm}"` : ''}`;
  doc.text(filterInfo, pageWidth - 14, 17, { align: 'right' });

  // KPI Strip
  autoTable(doc, {
    startY: 33,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.8,
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      halign: 'right',
    },
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [71, 85, 105],
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'right',
    },
    head: [
      [
        'WATEJA',
        'MIKOPO',
        'MTAJI ULIOKOPESHWA',
        'JUMLA YA DENI',
        'JUMLA ILIYOLIPWA',
        'SALIO LINALODAIWA',
      ],
    ],
    body: [
      [
        String(rows.length),
        String(allLoans.length),
        formatTZS(grandPrincipal),
        formatTZS(grandLoaned),
        { content: formatTZS(grandPaid), styles: { textColor: [4, 120, 87], fontStyle: 'bold' } },
        { content: formatTZS(grandRemaining), styles: { textColor: [185, 28, 28], fontStyle: 'bold' } },
      ],
    ],
    margin: { left: 14, right: 14 },
  });

  let nextY = (doc.lastAutoTable?.finalY ?? 52) + 8;

  // Table 1: Customer Summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Muhtasari wa Wateja', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    theme: 'striped',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.4,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      4: { halign: 'center' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'center' },
    },
    head: [
      [
        '#',
        'Jina la Mteja',
        'Simu & Anuani',
        'Mdhamini & Dhamana',
        'Mikopo & Muda',
        'Jumla ya Mkopo',
        'Aliyolipa',
        'Anachodaiwa',
        'Hali',
      ],
    ],
    body: rows.map((row, idx) => [
      String(idx + 1),
      row.customer.fullName,
      `${row.customer.phone}\n${row.customer.street}, ${row.customer.district}`,
      `${row.customer.witnessName} (${row.customer.witnessPhone})\nDhamana: ${row.customer.collateral || '-'}`,
      row.loans.length === 0
        ? '0'
        : `${row.loans.length}\n${row.loans.map((l) => `${formatDateSW(l.startDate)} - ${formatDateSW(l.endDate)}`).join('\n')}`,
      formatTZS(row.totalLoaned),
      formatTZS(row.totalPaid),
      formatTZS(row.totalRemaining),
      row.loans.length === 0 ? 'Hana Mkopo' : row.allCompleted ? 'Amemaliza' : 'Anaendelea',
    ]),
    foot: [
      [
        '',
        'JUMLA KUU',
        `${rows.length} Wateja`,
        '',
        String(allLoans.length),
        formatTZS(grandLoaned),
        formatTZS(grandPaid),
        formatTZS(grandRemaining),
        '',
      ],
    ],
    margin: { left: 14, right: 14 },
  });

  nextY = (doc.lastAutoTable?.finalY ?? nextY + 25) + 9;

  // Table 2: Associated Loans Breakdown
  if (allLoans.length > 0) {
    if (nextY > 175) {
      doc.addPage();
      nextY = 18;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('2. Maelezo ya Mikopo Inayohusika', 14, nextY);

    autoTable(doc, {
      startY: nextY + 3,
      theme: 'striped',
      styles: {
        font: 'helvetica',
        fontSize: 7.7,
        cellPadding: 2.3,
        textColor: [30, 41, 59],
      },
      headStyles: {
        fillColor: [6, 95, 70],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      footStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'right' },
        8: { halign: 'right' },
        9: { halign: 'right' },
        10: { halign: 'right' },
        11: { halign: 'center' },
      },
      head: [
        [
          '#',
          'Mteja',
          'Aina ya Mkopo',
          'Makato',
          'Kipindi',
          'Mtaji',
          'Riba',
          'Adhabu',
          'Jumla Deni',
          'Aliyolipa',
          'Salio',
          'Hali',
        ],
      ],
      body: allLoans.map(({ customer, loan }, idx) => [
        String(idx + 1),
        `${customer.fullName}\n(${customer.phone})`,
        loan.loanTypeName,
        `${getFrequencyLabel(loan.frequency)} (${loan.durationCount})`,
        `${formatDateSW(loan.startDate)} - ${formatDateSW(loan.endDate)}`,
        formatTZS(loan.principal),
        formatTZS(loan.totalInterest),
        formatTZS(loan.penaltyApplied || 0),
        formatTZS(loan.totalDue),
        formatTZS(getLoanPaidTotal(loan)),
        formatTZS(getLoanRemainingBalance(loan)),
        getLoanStatusLabelSW(loan),
      ]),
      foot: [
        [
          '',
          'JUMLA',
          `${allLoans.length} Mikopo`,
          '',
          '',
          formatTZS(grandPrincipal),
          formatTZS(grandInterest),
          formatTZS(grandPenalty),
          formatTZS(grandLoaned),
          formatTZS(grandPaid),
          formatTZS(grandRemaining),
          '',
        ],
      ],
      margin: { left: 14, right: 14 },
    });
  }

  let reportEndY = (doc.lastAutoTable?.finalY ?? nextY + 25) + 8;
  if (reportEndY > 152) {
    doc.addPage();
    reportEndY = 18;
  }
  doc.setDrawColor(203, 213, 225);
  doc.line(14, reportEndY, pageWidth - 14, reportEndY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `UTHIBITISHO WA OFISI (${company.companyName} - ${company.district || 'TANDAHIMBA'})`,
    14,
    reportEndY + 7.5,
  );
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Kigezo: ${filterLabel}  |  Tarehe ya Ripoti: ${formatDateSW(today)}`,
    14,
    reportEndY + 13.5,
  );
  doc.text('Sahihi ya Msimamizi: __________________________________', 14, reportEndY + 22.5);

  drawOfficeStampPdf(doc, pageWidth - 34, reportEndY + 21, 36, today, 'TAREHE YA RIPOTI');

  addPageFooters(doc, company.companyName);
  doc.save(`Ripoti_ya_Wateja_na_Mikopo_${today}.pdf`);
}

export interface ReceiptPdfParams {
  repayment: Repayment;
  loan: Loan;
  customer: Customer;
  company: CompanySettings;
}

export async function downloadReceiptPdf({
  repayment,
  loan,
  customer,
  company,
}: ReceiptPdfParams): Promise<void> {
  const effectivePdfLogo = await resolveEffectivePdfLogoDataUrl(company.logoDataUrl);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' }) as DocWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const totalPaidNow = getLoanPaidTotal(loan);

  // Header Banner with Full Company Details
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 35, 'F');

  const hasReceiptLogo = drawCompanyLogoPdf(
    doc,
    effectivePdfLogo || undefined,
    10,
    7,
    20,
    20,
    true,
  );
  const receiptCenterX = hasReceiptLogo ? (32 + (pageWidth - 10)) / 2 : pageWidth / 2;
  const receiptMaxW = hasReceiptLogo ? pageWidth - 44 : pageWidth - 16;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text(company.companyName.toUpperCase(), receiptCenterX, 10, {
    align: 'center',
    maxWidth: receiptMaxW,
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(203, 213, 225);
  const locationLine = [
    company.contractOrgName || '',
    [company.district || 'TANDAHIMBA', company.region || 'MTAA WA AMANI-MTWARA']
      .filter(Boolean)
      .join('-'),
  ]
    .filter(Boolean)
    .join(' · ');
  doc.text(locationLine, receiptCenterX, 15.5, { align: 'center', maxWidth: receiptMaxW });

  const contactLine = [
    company.phone ? `Simu: ${company.phone}` : '',
    company.email ? `Email: ${company.email}` : '',
    OFFICIAL_DOMAIN,
  ]
    .filter(Boolean)
    .join(' · ');
  doc.text(contactLine, receiptCenterX, 20.5, { align: 'center', maxWidth: receiptMaxW });

  doc.text(`Afisa Mkopeshaji: ${company.lenderName}`, receiptCenterX, 25, {
    align: 'center',
    maxWidth: receiptMaxW,
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(110, 231, 183);
  doc.text('RISITI RASMI YA REJESHO LA MKOPO', receiptCenterX, 31, { align: 'center' });

  const bodyRows: (string | { content: string; styles: Record<string, unknown> })[][] = [
    ['Namba ya Risiti', repayment.receiptNumber],
    ['Tarehe ya Malipo', formatDateSW(repayment.paymentDate)],
    ['Jina la Mteja', customer.fullName],
    ['Simu ya Mteja', customer.phone],
    ['Aina ya Mkopo', loan.loanTypeName],
    [
      'Njia ya Malipo',
      `${getPaymentMethodLabel(repayment.paymentMethod)}${repayment.channelDetail ? ` (${repayment.channelDetail})` : ''}`,
    ],
  ];

  if (repayment.penaltyPortion > 0) {
    bodyRows.push(['Adhabu Iliyolipwa', formatTZS(repayment.penaltyPortion)]);
  }

  bodyRows.push(
    [
      { content: 'KIASI ALICHOLIPA SASA', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
      {
        content: formatTZS(repayment.amount),
        styles: { fontStyle: 'bold', textColor: [4, 120, 87], fillColor: [241, 245, 249] },
      },
    ],
    ['Jumla Aliyolipa Hadi Sasa', formatTZS(totalPaidNow)],
    [
      { content: 'SALIO ANACHODAIWA', styles: { fontStyle: 'bold', fillColor: [254, 242, 242] } },
      {
        content: formatTZS(repayment.balanceAfter),
        styles: { fontStyle: 'bold', textColor: [185, 28, 28], fillColor: [254, 242, 242] },
      },
    ],
  );

  autoTable(doc, {
    startY: 40,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 3.1,
      lineColor: [226, 232, 240],
      lineWidth: 0.25,
      textColor: [15, 23, 42],
    },
    columnStyles: {
      0: { cellWidth: 52, textColor: [71, 85, 105] },
      1: { halign: 'right', fontStyle: 'bold' },
    },
    body: bodyRows,
    margin: { left: 12, right: 12 },
  });

  let endY = (doc.lastAutoTable?.finalY ?? 135) + 6;
  if (company.paymentChannelsNote) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    const noteLines = doc.splitTextToSize(
      `Malipo Rasmi: ${company.paymentChannelsNote}`,
      pageWidth - 24,
    ) as string[];
    doc.text(noteLines, pageWidth / 2, endY, { align: 'center' });
    endY += noteLines.length * 3.6 + 4;
  }

  if (endY > 158) {
    doc.addPage();
    endY = 18;
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(12, endY, pageWidth - 12, endY);

  const metaLeftX = 12;
  const metaMaxW = pageWidth - 62;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('UTHIBITISHO WA OFISI', metaLeftX, endY + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(71, 85, 105);
  doc.text(`Risiti Na: ${repayment.receiptNumber}`, metaLeftX, endY + 12.5);
  doc.text(`Tarehe ya Malipo: ${formatDateSW(repayment.paymentDate)}`, metaLeftX, endY + 17.5);
  const thanksLines = doc.splitTextToSize(
    `Asante kwa kufanya rejesho kwa wakati. ${company.companyName} (${OFFICIAL_DOMAIN}).`,
    metaMaxW,
  ) as string[];
  doc.text(thanksLines, metaLeftX, endY + 23.5);

  drawOfficeStampPdf(doc, pageWidth - 29, endY + 19, 33, repayment.paymentDate, 'TAREHE YA MALIPO');

  doc.save(`Risiti_${sanitizeFileSegment(repayment.receiptNumber)}_${repayment.paymentDate}.pdf`);
}

export interface ContractPdfParams {
  loan: Loan;
  customer: Customer;
  company: CompanySettings;
  options?: ContractOptions;
}

export async function downloadLoanContractPdf({
  loan,
  customer,
  company,
  options,
}: ContractPdfParams): Promise<void> {
  const effectivePdfLogo = await resolveEffectivePdfLogoDataUrl(company.logoDataUrl);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as DocWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 18;
  const maxWidth = pageWidth - margin * 2;

  const isTemplate = loan.id === 'loan_2026_MFANO';
  const companyName = company.companyName || 'MM MICROFINANCE';
  const officeAddress =
    options?.officeAddressText?.trim() || formatOfficeContractAddress(company);
  const companyPhone = company.phone || '0627583847';
  const companyEmail = company.email || OFFICIAL_COMPANY_EMAIL;
  const contractNo =
    options?.contractNo?.trim() || (isTemplate ? 'MM2026/' : getContractNumber(loan.id));
  const lenderRole = (options?.lenderRoleTitle || 'Afisa Mkopeshaji').trim();
  const lenderNameAndRole = lenderRole
    ? `${company.lenderName} (${lenderRole})`
    : company.lenderName;

  const freqPeriodUnit = loan.frequency === 'weekly' ? 'wiki' : 'mwezi';
  const freqScheduleLabel =
    options?.installmentPeriodLabel?.trim() ||
    (isTemplate
      ? 'kila siku / kila wiki / kila mwezi'
      : loan.frequency === 'weekly'
        ? 'kila wiki'
        : 'kila mwezi');
  const durationUnitCaps = isTemplate
    ? 'WIKI / MWEZI'
    : `${loan.durationCount} ${loan.frequency === 'weekly' ? 'WIKI' : 'MIEZI'}`;
  const graceDays = Math.max(0, Math.round(options?.gracePeriodDays ?? 3));
  const defaultDays = Math.max(1, Math.round(options?.defaultDaysThreshold ?? 60));
  const penaltyRate =
    options?.penaltyRatePercent !== undefined
      ? options.penaltyRatePercent
      : (loan.penaltyPercent || 8);
  const penaltyPeriodUnit =
    options?.penaltyPeriodUnit?.trim() || (isTemplate ? 'siku / wiki / mwezi' : freqPeriodUnit);
  const interestPctDisplay =
    loan.interestType === 'fixed_amount'
      ? `${Math.round((loan.totalInterest / Math.max(1, loan.principal)) * 100)}%`
      : `${loan.interestValue}%`;
  const interestMethodLabel = isTemplate
    ? 'Salio LISILOPUNGUA / Riba Maalum'
    : loan.interestType === 'reducing'
      ? 'Salio LINALOPUNGUA (Reducing Balance)'
      : loan.interestType === 'fixed_amount'
        ? 'Riba Maalum (Fixed Amount)'
        : 'Salio LISILOPUNGUA / Riba Maalum';

  const disbursementMethod =
    options?.disbursementMethod?.trim() ||
    (customer.bankName && customer.bankAccountNumber
      ? `Akaunti ya Benki (${customer.bankName} - ${customer.bankAccountNumber}) / Huduma ya Malipo ya Simu / Njia Rasmi`
      : `Akaunti ya Benki / Huduma ya Malipo ya Simu / Njia Rasmi (${company.paymentChannelsNote || 'M-Pesa / Tigo Pesa / Benki'})`);

  const loanPurpose =
    options?.loanPurpose?.trim() ||
    loan.notes?.trim() ||
    customer.occupation?.trim() ||
    'mtaji wa biashara / mahitaji binafsi';
  const collateralText =
    loan.collateral ||
    customer.collateral ||
    'Vifaa vilivyoorodheshwa kwenye fomu ya dhamana, au hati';
  const collateralValText =
    (options?.collateralValueText || '').trim() || '..............................';
  const witnessIdText =
    (options?.witnessIdNumber || '').trim() || '........................';
  const processingFeeText =
    options?.processingFeeText?.trim() || getProcessingFeeText(loan.principal);
  const otherFeesText = options?.otherFeesText?.trim() || 'HAKUNA';
  const workLocationText =
    options?.borrowerWorkLocation?.trim() ||
    `${customer.street || '....................'}, ${customer.district || '....................'}`;
  const startDateDisplay = isTemplate ? '[Tarehe]' : formatDateSW(loan.startDate);
  const endDateDisplay = isTemplate ? '[Tarehe ya Mwisho]' : formatDateSW(loan.endDate);
  const principalNumDisplay = isTemplate
    ? '..............................'
    : loan.principal.toLocaleString('en-US');
  const principalWordsDisplay = isTemplate
    ? '....................................................................................'
    : numberToSwahiliWords(loan.principal);
  const totalDueDisplay = isTemplate
    ? '.....................'
    : loan.totalDue.toLocaleString('en-US');

  let y = 26;
  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 24) {
      doc.addPage();
      y = 26;
    }
  };

  // Top Metadata Table (Page 1)
  autoTable(doc, {
    startY: y,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 2.6,
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
      textColor: [15, 23, 42],
    },
    columnStyles: {
      0: { cellWidth: 52, fontStyle: 'bold', fillColor: [248, 250, 252] },
      1: { fontStyle: 'bold' },
    },
    body: [
      ['Namba ya Mkataba:', contractNo],
      ['Tarehe ya Mkataba:', startDateDisplay],
      ['Mkopesha:', companyName],
      ['Mkopaji:', customer.fullName],
    ],
    margin: { left: margin, right: margin },
  });

  y = (doc.lastAutoTable?.finalY ?? 60) + 6;

  const writeParagraph = (text: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.8);
    doc.setTextColor(30, 41, 59);
    const lines = doc.splitTextToSize(text, maxWidth) as string[];
    ensureSpace(lines.length * 4.6 + 3);
    doc.text(lines, margin, y);
    y += lines.length * 4.5 + 2.8;
  };

  const writeSectionHeading = (title: string) => {
    ensureSpace(16);
    y += 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    doc.setTextColor(30, 58, 138);
    doc.text(title, margin, y);
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.45);
    doc.line(margin, y + 1.8, pageWidth - margin, y + 1.8);
    y += 6.5;
  };

  const writeBullet = (text: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.6);
    doc.setTextColor(30, 41, 59);
    const bulletIndent = margin + 5.5;
    const lines = doc.splitTextToSize(text, maxWidth - 5.5) as string[];
    ensureSpace(lines.length * 4.5 + 2.5);
    doc.text('•', margin + 1.5, y);
    doc.text(lines, bulletIndent, y);
    y += lines.length * 4.4 + 2;
  };

  writeParagraph(`Mkataba huu umefungwa leo tarehe ${startDateDisplay} baina ya:`);
  writeBullet(
    `1. MKOPESHAJI: ${companyName} / MKOPESHAJI (ambaye katika mkataba huu atajulikana kama "Mkopesha"), mwenye anwani ya ofisi ${officeAddress} na namba ya simu ${companyPhone}.`,
  );
  writeBullet(
    `2. MKOPAJI: ${customer.fullName} (ambaye katika mkataba huu atajulikana kama "Mkopaji"), mwenye kitambulisho cha NIDA ${customer.idNumber || '................................'}, anayeishi MTAA WA ${customer.street || '....................'}, WILAYA YA ${customer.district || '....................'}, anayefanya shughuli ya ${customer.occupation || 'Biashara / Kazi'} katika Eneo la ${workLocationText} na namba ya simu ${customer.phone}.`,
  );

  // KIFUNGU CHA 1
  writeSectionHeading('KIFUNGU CHA 1: KIASI CHA MKOPO NA UTOAJI WA FEDHA');
  writeParagraph(
    `1.1 Mkopesha anakubali kumpatia Mkopaji mkopo wa kiasi cha TZS ${principalNumDisplay} (${principalWordsDisplay}), kwa mujibu wa masharti yaliyoainishwa katika mkataba huu.`,
  );
  writeParagraph(
    `1.2 Kiasi hicho kitatolewa kupitia ${disbursementMethod} yenye jina la Mkopaji baada ya Mkopaji kukamilisha taratibu zote za maombi, udhamini, na dhamana.`,
  );
  writeParagraph(
    `1.3 Mkopaji anakiri kuwa fedha hizi zitatumika kwa ajili ya ${loanPurpose} pekee, na hatatumia mkopo huu kwa shughuli yoyote iliyo kinyume cha sheria.`,
  );

  // KIFUNGU CHA 2
  writeSectionHeading('KIFUNGU CHA 2: RIBA, TOZO NA JUMLA YA MAREJESHO');
  writeParagraph(
    `2.1 Mkopo utatozwa riba ya ${interestPctDisplay} kwa ${freqPeriodUnit} / kipindi kwa mfumo wa ${interestMethodLabel}.`,
  );
  writeParagraph('2.2 Ada nyinginezo zilizo wazi kabla ya kusaini mkataba ni:');
  writeBullet(
    `Ada ya uchakataji/maombi: TZS 1,000 KWA MKOPO UNAOANZIA TSH 50,000 HADI 200,000/- NA TZS 2,000/- KWA KIWANGO CHA 200,000 HADI 1,000,000/- (Ada husika: ${processingFeeText}).`,
  );
  writeBullet(`Tozo nyingine (kama zipo): ${otherFeesText}`);
  writeParagraph(
    `2.3 Jumla kuu ya mkopo pamoja na riba itakuwa TZS ${totalDueDisplay} (au kulingana na Jedwali la Marejesho / Repayment Schedule litakalotolewa kwa Mkopaji kama kiambatisho cha mkataba huu).`,
  );
  writeParagraph(
    '2.4 Mkopaji anakiri kupewa na kuelewa Taarifa ya Ufupisho wa Masharti (Key Facts Statement) na Jedwali la Marejesho kabla ya kusaini mkataba huu.',
  );

  // KIFUNGU CHA 3
  writeSectionHeading('KIFUNGU CHA 3: RATIBA NA NJIA YA MAREJESHO');
  writeParagraph(
    `3.1 Mkopaji atarejesha mkopo huu ndani ya muda wa ${durationUnitCaps} kuanzia tarehe ${startDateDisplay} hadi tarehe ${endDateDisplay}.`,
  );
  const installmentAmount = Math.round(
    (loan.principal + loan.totalInterest) / Math.max(1, loan.durationCount),
  );
  const installmentNumDisplay = isTemplate
    ? '................................'
    : installmentAmount.toLocaleString('en-US');
  writeParagraph(
    `3.2 Kila rejesho litakuwa la kiasi cha TZS ${installmentNumDisplay} kwa ${freqScheduleLabel}.`,
  );
  writeParagraph(
    `3.3 Malipo yote yatafanyika kupitia njia rasmi zilizoidhinishwa na Mkopesha (${company.paymentChannelsNote || 'Akaunti ya Benki / Lipa Namba / Namba ya Malipo ya Kampuni'}). Mkopaji atahakikisha anapata uthibitisho/risiti ya malipo kwa kila rejesho. Malipo yoyote yaliyofanywa nje ya njia rasmi yatahesabiwa kuwa hayajafika kwa Mkopesha mpaka yathibitishwe rasmi.`,
  );

  // KIFUNGU CHA 4
  writeSectionHeading('KIFUNGU CHA 4: UCHELEWESHAJI WA MALIPO NA ADHABU');
  writeParagraph(
    `4.1 Endapo Mkopaji atashindwa kulipa rejesho kwa wakati ndani ya muda wa neema wa siku ${graceDays} (ikiwa upo), kiasi kilichocheleweshwa kitatozwa adhabu ya ${penaltyRate}% kwa ${penaltyPeriodUnit}.`,
  );
  writeParagraph(
    '4.2 Endapo Mkopaji atakabiliwa na changamoto ya kifedha inayoweza kuathiri ulipaji, atawajibika kutoa taarifa kwa maandishi au kwa njia rasmi ya mawasiliano kwa Mkopesha kabla ya tarehe ya rejesho ili kujadili utaratibu unaokubalika kisheria.',
  );

  // KIFUNGU CHA 5
  writeSectionHeading('KIFUNGU CHA 5: DHAMANA NA UDHAMINI');
  writeParagraph(
    `5.1 Ili kuhakikisha ulipaji wa mkopo huu, Mkopaji ameweka dhamana ifuatayo: ${collateralText} yenye makadirio ya thamani ya TZS ${collateralValText}.`,
  );
  writeParagraph(
    '5.2 Mkopaji anathibitisha kuwa dhamana hiyo ni mali yake halali, haina mgogoro, haijawekwa rehani mahali pengine, na haitauzwa, kuhamishwa, au kuharibiwa kwa namna yoyote bila ridhaa ya maandishi ya Mkopesha wakati mkopo ungali hai.',
  );
  writeParagraph(
    `5.3 Mdhamini: Mkataba huu pia umeambatana na Tamko la Mdhamini la ${customer.witnessName}, mwenye kitambulisho ${witnessIdText}, anayeishi ${customer.witnessStreet || customer.street || '-'}, ${customer.witnessDistrict || customer.district || '-'}, simu ${customer.witnessPhone}, ambaye anakubali kwa hiari yake kusimamia/kuwajibika kwa mujibu wa masharti ya udhamini yaliyoainishwa kwenye fomu ya udhamini.`,
  );

  // KIFUNGU CHA 6
  writeSectionHeading('KIFUNGU CHA 6: UVUNJAJI WA MKATABA NA UTEKELEZAJI WA HAKI');
  writeParagraph('6.1 Mkataba huu utachukuliwa kuwa umevunjwa endapo:');
  writeBullet(
    `Mkopaji atashindwa kulipa marejesho kwa muda wa siku ${defaultDays} mfululizo bila makubaliano rasmi.`,
  );
  writeBullet('Mkopaji atatoa taarifa au nyaraka za uongo wakati wa kuomba mkopo.');
  writeBullet(
    'Mkopaji atakiuka masharti ya dhamana au atatoroka eneo la uendeshaji bila taarifa.',
  );
  writeParagraph(
    '6.2 Baada ya kutoa notisi stahiki ya madai (Demand Notice), Mkopesha atakuwa na haki ya kuchukua hatua za kisheria zikiwemo:',
  );
  writeBullet(
    'Kuripoti taarifa za ucheleweshaji/malipo kwenye kanzidata ya mikopo (Credit Reference Bureau - CRB) kwa mujibu wa sheria.',
  );
  writeBullet(
    'Kutwaa na kuuza dhamana kwa kufuata taratibu za kisheria ili kufidia salio la mkopo, riba halali, na gharama stahiki za utekelezaji. Ikitokea fedha zilizopatikana baada ya mauzo na gharama zilizidi deni, ziada itarejeshwa kwa Mkopaji; na ikipungua, Mkopaji atabaki na wajibu wa kulipa salio lililosalia.',
  );

  // KIFUNGU CHA 7
  writeSectionHeading('KIFUNGU CHA 7: ULINZI WA TAARIFA, HAKI ZA MTEJA NA UTATUZI WA MIGOGORO');
  writeParagraph(
    '7.1 Pande zote zitaheshimu kanuni za usiri wa taarifa za binafsi na ulinzi wa walaji wa huduma za fedha. Mkopaji ana haki ya kupata taarifa sahihi ya salio lake na risiti za malipo wakati wowote.',
  );
  writeParagraph(
    `7.2 Mkopaji ana haki ya kuwasilisha malalamiko yoyote kuhusu huduma au mahesabu ya mkopo kupitia Simu ya Huduma kwa Wateja: ${companyPhone}, Barua pepe: ${companyEmail}, au Ofisi ya ${companyName} (${officeAddress}), na Mkopesha atayashughulikia kwa haki na kwa mujibu wa taratibu.`,
  );
  writeParagraph(
    '7.3 Mgogoro wowote utakaotokea kutokana na mkataba huu utatafutiwa suluhu kwanza kwa njia ya majadiliano ya kirafiki; ukishindikana, utapelekwa mbele ya mahakama au chombo chenye mamlaka ya kisheria nchini Tanzania.',
  );

  // KIFUNGU CHA 8
  writeSectionHeading('KIFUNGU CHA 8: KUKIRI NA KUSAINI MKATABA');
  writeParagraph(
    `Mimi ${customer.fullName}, ninathibitisha kuwa nimesoma / nimesomewa na kuelewa kikamilifu vipengele vyote vya mkataba huu kabla ya kuutia saini, na ninakubali kufungwa na masharti yake.`,
  );

  ensureSpace(64);
  autoTable(doc, {
    startY: y,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.8,
      cellPadding: 3.5,
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
      textColor: [15, 23, 42],
    },
    columnStyles: {
      0: { cellWidth: maxWidth / 2 },
      1: { cellWidth: maxWidth / 2 },
    },
    body: [
      [
        `MKOPAJI:\nJina: ${customer.fullName}\nSahihi: _________________________\nTarehe: __________________`,
        `KWA NIABA YA MKOPESHA (${companyName}):\nJina & Cheo: ${lenderNameAndRole}\nSahihi: _________________________\nTarehe: _________________________`,
      ],
      [
        `SHAHIDI WA MKOPAJI:\nJina: ${customer.witnessName}\nSimu: ${customer.witnessPhone}\nSahihi: _________________________`,
        `SHAHIDI WA MKOPESHA:\nJina: ${company.lenderWitnessName}\nSimu: ${companyPhone}\nSahihi: _________________________`,
      ],
    ],
    margin: { left: margin, right: margin },
  });

  y = (doc.lastAutoTable?.finalY ?? y + 40) + 8;

  // Optional Key Facts Statement & Repayment Schedule Attachment
  if (options?.includeScheduleAttachment !== false && !isTemplate) {
    const calc = calculateLoan(
      loan.principal,
      loan.interestType,
      loan.interestValue,
      loan.frequency,
      loan.durationCount,
      loan.startDate,
    );
    if (calc.schedule.length > 0) {
      ensureSpace(45);
      writeSectionHeading(
        'KIAMBATISHO: TAARIFA YA UFUPISHO WA MASHARTI (KEY FACTS) & JEDWALI LA MAREJESHO',
      );
      autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 8.2,
          cellPadding: 2.3,
          lineColor: [203, 213, 225],
          lineWidth: 0.25,
          textColor: [15, 23, 42],
        },
        headStyles: {
          fillColor: [248, 250, 252],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
        },
        columnStyles: {
          0: { halign: 'center', cellWidth: 16 },
          2: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right', fontStyle: 'bold' },
        },
        head: [['Awamu', 'Tarehe ya Rejesho', 'Mtaji (TZS)', 'Riba (TZS)', 'Jumla (TZS)']],
        body: calc.schedule.map((row) => [
          `#${row.periodNumber}`,
          formatDateSW(row.dueDate),
          row.principalDue.toLocaleString('en-US'),
          row.interestDue.toLocaleString('en-US'),
          row.totalDue.toLocaleString('en-US'),
        ]),
        margin: { left: margin, right: margin },
      });
      y = (doc.lastAutoTable?.finalY ?? y + 30) + 8;
    }
  }

  ensureSpace(40);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`UTHIBITISHO WA OFISI (${companyName})`, margin, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(`Namba ya Mkataba: ${contractNo}`, margin, y + 11.5);
  doc.text(`Tarehe ya Kuchukua Mkopo: ${formatDateSW(loan.startDate)}`, margin, y + 17);
  doc.text(`Tarehe ya Mwisho wa Mkopo: ${formatDateSW(loan.endDate)}`, margin, y + 22.5);

  const cx = pageWidth - margin - 20;
  const cy = y + 15;
  drawOfficeStampPdf(doc, cx, cy, 36, loan.startDate, 'TAREHE YA MKOPO');

  // Running Header & Legal Footer on every page matching the uploaded document
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawCompanyLogoPdf(doc, effectivePdfLogo || undefined, margin, 3.8, 11.5, 11.5, false);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `[${companyName}]  |  Mkataba wa Mkopo (Loan Agreement)`,
      pageWidth - margin,
      14,
      { align: 'right' },
    );
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(margin, 16.5, pageWidth - margin, 16.5);

    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Nyaraka Rasmi ya Uendeshaji — Sheria ya Huduma Ndogo za Fedha, 2018 (Tanzania)   |   Ukurasa ${p}/${totalPages}`,
      pageWidth / 2,
      pageHeight - 10,
      { align: 'center' },
    );
  }

  doc.save(`Mkataba_${sanitizeFileSegment(customer.fullName)}_${loan.startDate}.pdf`);
}
