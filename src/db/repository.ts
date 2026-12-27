import { and, desc, eq, inArray, notInArray, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  bankDebitTransactions,
  companySettings,
  customers,
  dailyTasks,
  loanApplications,
  loanTypes,
  loans,
  messageLogs,
  repayments,
  staffAccounts,
  users,
} from './schema.ts';
import type {
  BankDebitTransaction,
  CompanySettings,
  Customer,
  DailyTask,
  Loan,
  LoanApplication,
  LoanType,
  MessageLog,
  Repayment,
  StaffAccount,
} from '../types.ts';

export interface SqlSnapshotPayload {
  company: CompanySettings;
  loanTypes: LoanType[];
  customers: Customer[];
  loans: Loan[];
  repayments: Repayment[];
  tasks: DailyTask[];
  messageLogs: MessageLog[];
  applications: LoanApplication[];
  bankDebitTransactions: BankDebitTransaction[];
  staffAccounts?: StaffAccount[];
}

function toSafeInt(val: unknown, fallback = 0): number {
  const num = Math.round(Number(val));
  return Number.isFinite(num) ? num : fallback;
}

function toSafeFloat(val: unknown, fallback = 0): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

export async function getUserSnapshotFromSql(userId: number) {
  try {
    const [
      companyRows,
      loanTypeRows,
      customerRows,
      loanRows,
      repaymentRows,
      taskRows,
      messageRows,
      applicationRows,
      debitRows,
      staffRows,
    ] = await Promise.all([
      db
        .select()
        .from(companySettings)
        .where(eq(companySettings.userId, userId))
        .orderBy(desc(companySettings.updatedAt)),
      db.select().from(loanTypes).where(eq(loanTypes.userId, userId)),
      db.select().from(customers).where(eq(customers.userId, userId)),
      db.select().from(loans).where(eq(loans.userId, userId)),
      db.select().from(repayments).where(eq(repayments.userId, userId)),
      db.select().from(dailyTasks).where(eq(dailyTasks.userId, userId)),
      db.select().from(messageLogs).where(eq(messageLogs.userId, userId)),
      db.select().from(loanApplications).where(eq(loanApplications.userId, userId)),
      db
        .select()
        .from(bankDebitTransactions)
        .where(eq(bankDebitTransactions.userId, userId)),
      db.select().from(staffAccounts).where(eq(staffAccounts.userId, userId)),
    ]);

    return {
      company: companyRows[0] ?? null,
      loanTypes: loanTypeRows,
      customers: customerRows,
      loans: loanRows,
      repayments: repaymentRows,
      tasks: taskRows,
      messageLogs: messageRows,
      applications: applicationRows,
      bankDebitTransactions: debitRows,
      staffAccounts: staffRows,
    };
  } catch (error) {
    console.error('Database snapshot query failed:', error);
    throw new Error('Failed to load records from database.', { cause: error });
  }
}

export async function syncUserSnapshotToSql(
  userId: number,
  payload: SqlSnapshotPayload,
): Promise<{ syncedCount: number }> {
  try {
    return await db.transaction(async (tx) => {
      let syncedCount = 0;

      if (payload.company && payload.company.id) {
        const rawLogo = String(payload.company.logoDataUrl || '');
        const safeLogoUrl =
          rawLogo.startsWith('data:image/png;base64,') ||
          rawLogo.startsWith('data:image/jpeg;base64,') ||
          rawLogo.startsWith('data:image/webp;base64,')
            ? rawLogo.slice(0, 200000)
            : '';
        const safeLogoName = safeLogoUrl ? String(payload.company.logoName || '').slice(0, 160) : '';

        await tx
          .insert(companySettings)
          .values({
            id: payload.company.id.slice(0, 128),
            userId,
            companyName: String(payload.company.companyName || 'MM-MICROFINANCE').slice(0, 160),
            contractOrgName: String(payload.company.contractOrgName || '').slice(0, 160),
            district: String(payload.company.district || 'TANDAHIMBA').slice(0, 120),
            region: String(payload.company.region || 'MTAA WA AMANI-MTWARA').slice(0, 160),
            phone: String(payload.company.phone || '').slice(0, 80),
            email: String(payload.company.email || '').slice(0, 160),
            lenderName: String(payload.company.lenderName || '').slice(0, 120),
            lenderWitnessName: String(payload.company.lenderWitnessName || '').slice(0, 120),
            defaultPenaltyPercent: toSafeFloat(payload.company.defaultPenaltyPercent, 5),
            paymentChannelsNote: String(payload.company.paymentChannelsNote || '').slice(0, 400),
            logoName: safeLogoName,
            logoDataUrl: safeLogoUrl,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: companySettings.id,
            set: {
              companyName: String(payload.company.companyName || 'MM-MICROFINANCE').slice(0, 160),
              contractOrgName: String(payload.company.contractOrgName || '').slice(0, 160),
              district: String(payload.company.district || 'TANDAHIMBA').slice(0, 120),
              region: String(payload.company.region || 'MTAA WA AMANI-MTWARA').slice(0, 160),
              phone: String(payload.company.phone || '').slice(0, 80),
              email: String(payload.company.email || '').slice(0, 160),
              lenderName: String(payload.company.lenderName || '').slice(0, 120),
              lenderWitnessName: String(payload.company.lenderWitnessName || '').slice(0, 120),
              defaultPenaltyPercent: toSafeFloat(payload.company.defaultPenaltyPercent, 5),
              paymentChannelsNote: String(payload.company.paymentChannelsNote || '').slice(0, 400),
              logoName: safeLogoName,
              logoDataUrl: safeLogoUrl,
              updatedAt: new Date(),
            },
            setWhere: eq(companySettings.userId, userId),
          });
        syncedCount += 1;
      }

      for (const lt of payload.loanTypes || []) {
        if (!lt?.id) continue;
        await tx
          .insert(loanTypes)
          .values({
            id: lt.id.slice(0, 128),
            userId,
            name: String(lt.name || 'Mkopo').slice(0, 140),
            description: String(lt.description || '').slice(0, 500),
            defaultInterestType: String(lt.defaultInterestType || 'flat').slice(0, 30),
            defaultInterestValue: toSafeFloat(lt.defaultInterestValue, 20),
            defaultFrequency: String(lt.defaultFrequency || 'monthly').slice(0, 30),
            defaultDuration: Math.max(1, toSafeInt(lt.defaultDuration, 1)),
            defaultPenaltyPercent: toSafeFloat(lt.defaultPenaltyPercent, 5),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: loanTypes.id,
            set: {
              name: String(lt.name || 'Mkopo').slice(0, 140),
              description: String(lt.description || '').slice(0, 500),
              defaultInterestType: String(lt.defaultInterestType || 'flat').slice(0, 30),
              defaultInterestValue: toSafeFloat(lt.defaultInterestValue, 20),
              defaultFrequency: String(lt.defaultFrequency || 'monthly').slice(0, 30),
              defaultDuration: Math.max(1, toSafeInt(lt.defaultDuration, 1)),
              defaultPenaltyPercent: toSafeFloat(lt.defaultPenaltyPercent, 5),
              updatedAt: new Date(),
            },
            setWhere: eq(loanTypes.userId, userId),
          });
        syncedCount += 1;
      }

      const validCustomerIds = new Set<string>();
      for (const c of payload.customers || []) {
        if (!c?.id) continue;
        const cid = c.id.slice(0, 128);
        validCustomerIds.add(cid);
        await tx
          .insert(customers)
          .values({
            id: cid,
            userId,
            fullName: String(c.fullName || 'Mteja').slice(0, 140),
            phone: String(c.phone || '').slice(0, 40),
            email: String(c.email || '').slice(0, 160),
            idType: String(c.idType || '').slice(0, 30),
            idNumber: String(c.idNumber || '').slice(0, 80),
            idAttachmentName: String(c.idAttachmentName || '').slice(0, 160),
            idAttachmentDataUrl: String(c.idAttachmentDataUrl || '').slice(0, 350000),
            street: String(c.street || '').slice(0, 120),
            district: String(c.district || '').slice(0, 120),
            occupation: String(c.occupation || '').slice(0, 140),
            witnessName: String(c.witnessName || '').slice(0, 140),
            witnessPhone: String(c.witnessPhone || '').slice(0, 40),
            witnessStreet: String(c.witnessStreet || '').slice(0, 120),
            witnessDistrict: String(c.witnessDistrict || '').slice(0, 120),
            collateral: String(c.collateral || '').slice(0, 300),
            bankName: String(c.bankName || '').slice(0, 40),
            bankAccountNumber: String(c.bankAccountNumber || '').slice(0, 60),
            isGovernmentEmployee: Boolean(c.isGovernmentEmployee),
            checkNumber: String(c.checkNumber || '').slice(0, 60),
            bankMandateActive: Boolean(c.bankMandateActive),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: customers.id,
            set: {
              fullName: String(c.fullName || 'Mteja').slice(0, 140),
              phone: String(c.phone || '').slice(0, 40),
              email: String(c.email || '').slice(0, 160),
              idType: String(c.idType || '').slice(0, 30),
              idNumber: String(c.idNumber || '').slice(0, 80),
              idAttachmentName: String(c.idAttachmentName || '').slice(0, 160),
              idAttachmentDataUrl: String(c.idAttachmentDataUrl || '').slice(0, 350000),
              street: String(c.street || '').slice(0, 120),
              district: String(c.district || '').slice(0, 120),
              occupation: String(c.occupation || '').slice(0, 140),
              witnessName: String(c.witnessName || '').slice(0, 140),
              witnessPhone: String(c.witnessPhone || '').slice(0, 40),
              witnessStreet: String(c.witnessStreet || '').slice(0, 120),
              witnessDistrict: String(c.witnessDistrict || '').slice(0, 120),
              collateral: String(c.collateral || '').slice(0, 300),
              bankName: String(c.bankName || '').slice(0, 40),
              bankAccountNumber: String(c.bankAccountNumber || '').slice(0, 60),
              isGovernmentEmployee: Boolean(c.isGovernmentEmployee),
              checkNumber: String(c.checkNumber || '').slice(0, 60),
              bankMandateActive: Boolean(c.bankMandateActive),
              updatedAt: new Date(),
            },
            setWhere: eq(customers.userId, userId),
          });
        syncedCount += 1;
      }

      const validLoanIds = new Set<string>();
      for (const l of payload.loans || []) {
        if (!l?.id || !l?.customerId || !validCustomerIds.has(l.customerId)) continue;
        const lid = l.id.slice(0, 128);
        validLoanIds.add(lid);
        await tx
          .insert(loans)
          .values({
            id: lid,
            userId,
            customerId: l.customerId.slice(0, 128),
            loanTypeName: String(l.loanTypeName || 'Mkopo').slice(0, 140),
            principal: toSafeInt(l.principal),
            interestType: String(l.interestType || 'flat').slice(0, 30),
            interestValue: toSafeFloat(l.interestValue),
            totalInterest: toSafeInt(l.totalInterest),
            penaltyPercent: toSafeFloat(l.penaltyPercent, 5),
            penaltyApplied: toSafeInt(l.penaltyApplied),
            frequency: String(l.frequency || 'monthly').slice(0, 30),
            durationCount: Math.max(1, toSafeInt(l.durationCount, 1)),
            startDate: String(l.startDate || '').slice(0, 20),
            endDate: String(l.endDate || '').slice(0, 20),
            totalDue: toSafeInt(l.totalDue),
            totalPaidPrincipal: toSafeInt(l.totalPaidPrincipal),
            totalPaidInterest: toSafeInt(l.totalPaidInterest),
            totalPaidPenalty: toSafeInt(l.totalPaidPenalty),
            status: String(l.status || 'active').slice(0, 30),
            collateral: String(l.collateral || '').slice(0, 300),
            notes: String(l.notes || '').slice(0, 500),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: loans.id,
            set: {
              loanTypeName: String(l.loanTypeName || 'Mkopo').slice(0, 140),
              principal: toSafeInt(l.principal),
              interestType: String(l.interestType || 'flat').slice(0, 30),
              interestValue: toSafeFloat(l.interestValue),
              totalInterest: toSafeInt(l.totalInterest),
              penaltyPercent: toSafeFloat(l.penaltyPercent, 5),
              penaltyApplied: toSafeInt(l.penaltyApplied),
              frequency: String(l.frequency || 'monthly').slice(0, 30),
              durationCount: Math.max(1, toSafeInt(l.durationCount, 1)),
              startDate: String(l.startDate || '').slice(0, 20),
              endDate: String(l.endDate || '').slice(0, 20),
              totalDue: toSafeInt(l.totalDue),
              totalPaidPrincipal: toSafeInt(l.totalPaidPrincipal),
              totalPaidInterest: toSafeInt(l.totalPaidInterest),
              totalPaidPenalty: toSafeInt(l.totalPaidPenalty),
              status: String(l.status || 'active').slice(0, 30),
              collateral: String(l.collateral || '').slice(0, 300),
              notes: String(l.notes || '').slice(0, 500),
              updatedAt: new Date(),
            },
            setWhere: eq(loans.userId, userId),
          });
        syncedCount += 1;
      }

      const syncedRepaymentIds: string[] = [];
      for (const r of payload.repayments || []) {
        if (
          !r?.id ||
          !r?.loanId ||
          !r?.customerId ||
          !validLoanIds.has(r.loanId) ||
          !validCustomerIds.has(r.customerId)
        ) {
          continue;
        }
        const repId = r.id.slice(0, 128);
        syncedRepaymentIds.push(repId);
        await tx
          .insert(repayments)
          .values({
            id: repId,
            userId,
            loanId: r.loanId.slice(0, 128),
            customerId: r.customerId.slice(0, 128),
            receiptNumber: String(r.receiptNumber || '').slice(0, 60),
            amount: toSafeInt(r.amount),
            principalPortion: toSafeInt(r.principalPortion),
            interestPortion: toSafeInt(r.interestPortion),
            penaltyPortion: toSafeInt(r.penaltyPortion),
            paymentMethod: String(r.paymentMethod || 'cash').slice(0, 30),
            channelDetail: String(r.channelDetail || '').slice(0, 120),
            paymentDate: String(r.paymentDate || '').slice(0, 20),
            balanceAfter: toSafeInt(r.balanceAfter),
            notes: String(r.notes || '').slice(0, 400),
          })
          .onConflictDoUpdate({
            target: repayments.id,
            set: {
              receiptNumber: String(r.receiptNumber || '').slice(0, 60),
              amount: toSafeInt(r.amount),
              principalPortion: toSafeInt(r.principalPortion),
              interestPortion: toSafeInt(r.interestPortion),
              penaltyPortion: toSafeInt(r.penaltyPortion),
              paymentMethod: String(r.paymentMethod || 'cash').slice(0, 30),
              channelDetail: String(r.channelDetail || '').slice(0, 120),
              paymentDate: String(r.paymentDate || '').slice(0, 20),
              balanceAfter: toSafeInt(r.balanceAfter),
              notes: String(r.notes || '').slice(0, 400),
            },
            setWhere: eq(repayments.userId, userId),
          });
        syncedCount += 1;
      }

      if (Array.isArray(payload.repayments)) {
        if (syncedRepaymentIds.length > 0) {
          await tx
            .delete(repayments)
            .where(
              and(
                eq(repayments.userId, userId),
                notInArray(repayments.id, syncedRepaymentIds),
              ),
            );
        } else {
          await tx.delete(repayments).where(eq(repayments.userId, userId));
        }
      }

      for (const t of payload.tasks || []) {
        if (!t?.id) continue;
        await tx
          .insert(dailyTasks)
          .values({
            id: t.id.slice(0, 128),
            userId,
            title: String(t.title || 'Kazi').slice(0, 240),
            notes: String(t.notes || '').slice(0, 600),
            dueDate: String(t.dueDate || '').slice(0, 20),
            dueTime: String(t.dueTime || '').slice(0, 20),
            priority: String(t.priority || 'medium').slice(0, 20),
            category: String(t.category || 'general').slice(0, 40),
            customerId: String(t.customerId || '').slice(0, 128),
            customerName: String(t.customerName || '').slice(0, 140),
            assignedToUsername: String(t.assignedToUsername || '').slice(0, 80),
            assignedToName: String(t.assignedToName || '').slice(0, 140),
            createdByUsername: String(t.createdByUsername || '').slice(0, 80),
            createdByName: String(t.createdByName || '').slice(0, 140),
            completed: Boolean(t.completed),
            completedAt: String(t.completedAt || '').slice(0, 40),
            completedByName: String(t.completedByName || '').slice(0, 140),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: dailyTasks.id,
            set: {
              title: String(t.title || 'Kazi').slice(0, 240),
              notes: String(t.notes || '').slice(0, 600),
              dueDate: String(t.dueDate || '').slice(0, 20),
              dueTime: String(t.dueTime || '').slice(0, 20),
              priority: String(t.priority || 'medium').slice(0, 20),
              category: String(t.category || 'general').slice(0, 40),
              customerId: String(t.customerId || '').slice(0, 128),
              customerName: String(t.customerName || '').slice(0, 140),
              assignedToUsername: String(t.assignedToUsername || '').slice(0, 80),
              assignedToName: String(t.assignedToName || '').slice(0, 140),
              completed: Boolean(t.completed),
              completedAt: String(t.completedAt || '').slice(0, 40),
              completedByName: String(t.completedByName || '').slice(0, 140),
              updatedAt: new Date(),
            },
            setWhere: eq(dailyTasks.userId, userId),
          });
        syncedCount += 1;
      }

      for (const m of payload.messageLogs || []) {
        if (!m?.id) continue;
        await tx
          .insert(messageLogs)
          .values({
            id: m.id.slice(0, 128),
            userId,
            customerId: String(m.customerId || '').slice(0, 128),
            channel: String(m.channel || 'sms').slice(0, 30),
            recipientPhone: String(m.recipientPhone || '').slice(0, 40),
            messageBody: String(m.messageBody || '').slice(0, 2000),
            amountPaidSnapshot: toSafeInt(m.amountPaidSnapshot),
            amountOwedSnapshot: toSafeInt(m.amountOwedSnapshot),
            sentDate: String(m.sentDate || '').slice(0, 30),
          })
          .onConflictDoUpdate({
            target: messageLogs.id,
            set: {
              channel: String(m.channel || 'sms').slice(0, 30),
              recipientPhone: String(m.recipientPhone || '').slice(0, 40),
              messageBody: String(m.messageBody || '').slice(0, 2000),
              amountPaidSnapshot: toSafeInt(m.amountPaidSnapshot),
              amountOwedSnapshot: toSafeInt(m.amountOwedSnapshot),
              sentDate: String(m.sentDate || '').slice(0, 30),
            },
            setWhere: eq(messageLogs.userId, userId),
          });
        syncedCount += 1;
      }

      for (const appItem of payload.applications || []) {
        if (!appItem?.id) continue;
        await tx
          .insert(loanApplications)
          .values({
            id: appItem.id.slice(0, 128),
            userId,
            fullName: String(appItem.fullName || '').slice(0, 140),
            phone: String(appItem.phone || '').slice(0, 40),
            email: String(appItem.email || '').slice(0, 160),
            idType: String(appItem.idType || '').slice(0, 30),
            idNumber: String(appItem.idNumber || '').slice(0, 80),
            idAttachmentName: String(appItem.idAttachmentName || '').slice(0, 160),
            idAttachmentDataUrl: String(appItem.idAttachmentDataUrl || '').slice(0, 350000),
            street: String(appItem.street || '').slice(0, 120),
            district: String(appItem.district || '').slice(0, 120),
            occupation: String(appItem.occupation || '').slice(0, 140),
            witnessName: String(appItem.witnessName || '').slice(0, 140),
            witnessPhone: String(appItem.witnessPhone || '').slice(0, 40),
            collateral: String(appItem.collateral || '').slice(0, 300),
            bankName: String(appItem.bankName || '').slice(0, 40),
            bankAccountNumber: String(appItem.bankAccountNumber || '').slice(0, 60),
            isGovernmentEmployee: Boolean(appItem.isGovernmentEmployee),
            checkNumber: String(appItem.checkNumber || '').slice(0, 60),
            loanTypeName: String(appItem.loanTypeName || '').slice(0, 140),
            requestedAmount: toSafeInt(appItem.requestedAmount),
            interestType: String(appItem.interestType || 'flat').slice(0, 30),
            interestValue: toSafeFloat(appItem.interestValue),
            frequency: String(appItem.frequency || 'monthly').slice(0, 30),
            durationCount: Math.max(1, toSafeInt(appItem.durationCount, 1)),
            purpose: String(appItem.purpose || '').slice(0, 400),
            status: String(appItem.status || 'pending').slice(0, 30),
            reviewNote: String(appItem.reviewNote || '').slice(0, 400),
            approvedLoanId: String(appItem.approvedLoanId || '').slice(0, 128),
            submittedDate: String(appItem.submittedDate || '').slice(0, 20),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: loanApplications.id,
            set: {
              idType: String(appItem.idType || '').slice(0, 30),
              idAttachmentName: String(appItem.idAttachmentName || '').slice(0, 160),
              idAttachmentDataUrl: String(appItem.idAttachmentDataUrl || '').slice(0, 350000),
              status: String(appItem.status || 'pending').slice(0, 30),
              reviewNote: String(appItem.reviewNote || '').slice(0, 400),
              approvedLoanId: String(appItem.approvedLoanId || '').slice(0, 128),
              updatedAt: new Date(),
            },
            setWhere: eq(loanApplications.userId, userId),
          });
        syncedCount += 1;
      }

      for (const txItem of payload.bankDebitTransactions || []) {
        if (!txItem?.id) continue;
        await tx
          .insert(bankDebitTransactions)
          .values({
            id: txItem.id.slice(0, 128),
            userId,
            customerId: String(txItem.customerId || '').slice(0, 128),
            loanId: String(txItem.loanId || '').slice(0, 128),
            repaymentId: String(txItem.repaymentId || '').slice(0, 128),
            deductionType: String(txItem.deductionType || 'bank_direct_debit').slice(0, 40),
            bankCode: String(txItem.bankCode || 'NMB').slice(0, 30),
            accountOrCheckNumber: String(txItem.accountOrCheckNumber || '').slice(0, 60),
            amount: toSafeInt(txItem.amount),
            gatewayReference: String(txItem.gatewayReference || '').slice(0, 120),
            gatewayMode: String(txItem.gatewayMode || 'sandbox_api').slice(0, 30),
            status: String(txItem.status || 'completed').slice(0, 30),
            statusMessage: String(txItem.statusMessage || '').slice(0, 300),
            processedDate: String(txItem.processedDate || '').slice(0, 30),
          })
          .onConflictDoUpdate({
            target: bankDebitTransactions.id,
            set: {
              status: String(txItem.status || 'completed').slice(0, 30),
              statusMessage: String(txItem.statusMessage || '').slice(0, 300),
            },
            setWhere: eq(bankDebitTransactions.userId, userId),
          });
        syncedCount += 1;
      }

      for (const s of payload.staffAccounts || []) {
        if (!s?.id) continue;
        await tx
          .insert(staffAccounts)
          .values({
            id: s.id.slice(0, 128),
            userId,
            fullName: String(s.fullName || '').slice(0, 140),
            phone: String(s.phone || '').slice(0, 40),
            roleTitle: String(s.roleTitle || 'Afisa').slice(0, 100),
            username: String(s.username || '').slice(0, 60),
            usernameLower: String(s.usernameLower || s.username || '').toLowerCase().slice(0, 60),
            passwordHash: String(s.passwordHash || '').slice(0, 260),
            accountStatus: String(s.accountStatus || 'active').slice(0, 20),
            lockReason: String(s.lockReason || '').slice(0, 200),
            permissions: Array.isArray(s.permissions) ? s.permissions : [],
            lastLoginAt: String(s.lastLoginAt || '').slice(0, 40),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: staffAccounts.id,
            set: {
              fullName: String(s.fullName || '').slice(0, 140),
              phone: String(s.phone || '').slice(0, 40),
              roleTitle: String(s.roleTitle || 'Afisa').slice(0, 100),
              accountStatus: String(s.accountStatus || 'active').slice(0, 20),
              lockReason: String(s.lockReason || '').slice(0, 200),
              permissions: Array.isArray(s.permissions) ? s.permissions : [],
              lastLoginAt: String(s.lastLoginAt || '').slice(0, 40),
              updatedAt: new Date(),
            },
            setWhere: eq(staffAccounts.userId, userId),
          });
        syncedCount += 1;
      }

      return { syncedCount };
    });
  } catch (error) {
    console.error('Database snapshot sync failed:', error);
    throw new Error('Failed to save records to database.', { cause: error });
  }
}

export async function deleteRepaymentFromSql(
  userId: number,
  repaymentId: string,
): Promise<{ deleted: boolean }> {
  const safeId = String(repaymentId || '').trim().slice(0, 128);
  if (!safeId) return { deleted: false };
  try {
    return await db.transaction(async (tx) => {
      await tx
        .delete(bankDebitTransactions)
        .where(
          and(
            eq(bankDebitTransactions.userId, userId),
            eq(bankDebitTransactions.repaymentId, safeId),
          ),
        );
      await tx
        .delete(repayments)
        .where(and(eq(repayments.userId, userId), eq(repayments.id, safeId)));
      return { deleted: true };
    });
  } catch (error) {
    console.error('Database repayment delete failed:', error);
    throw new Error('Failed to delete repayment from database.', { cause: error });
  }
}

export async function deleteCustomerFromSql(
  userId: number,
  customerId: string,
  extraLoanIds: string[] = [],
): Promise<{ deleted: boolean; deletedLoanCount: number }> {
  const safeCustomerId = String(customerId || '').trim().slice(0, 128);
  if (!safeCustomerId) return { deleted: false, deletedLoanCount: 0 };

  const sanitizedExtraLoanIds = Array.isArray(extraLoanIds)
    ? extraLoanIds
        .map((id) => String(id || '').trim().slice(0, 128))
        .filter((id) => /^[a-zA-Z0-9_\-]{1,128}$/.test(id))
    : [];

  try {
    return await db.transaction(async (tx) => {
      const existingLoans = await tx
        .select({ id: loans.id })
        .from(loans)
        .where(and(eq(loans.userId, userId), eq(loans.customerId, safeCustomerId)));

      const allLoanIds = Array.from(
        new Set([...existingLoans.map((l) => l.id), ...sanitizedExtraLoanIds]),
      );

      if (allLoanIds.length > 0) {
        await tx
          .delete(bankDebitTransactions)
          .where(
            and(
              eq(bankDebitTransactions.userId, userId),
              or(
                eq(bankDebitTransactions.customerId, safeCustomerId),
                inArray(bankDebitTransactions.loanId, allLoanIds),
              ),
            ),
          );
        await tx
          .delete(repayments)
          .where(
            and(
              eq(repayments.userId, userId),
              or(
                eq(repayments.customerId, safeCustomerId),
                inArray(repayments.loanId, allLoanIds),
              ),
            ),
          );
        await tx
          .delete(loanApplications)
          .where(
            and(
              eq(loanApplications.userId, userId),
              inArray(loanApplications.approvedLoanId, allLoanIds),
            ),
          );
      } else {
        await tx
          .delete(bankDebitTransactions)
          .where(
            and(
              eq(bankDebitTransactions.userId, userId),
              eq(bankDebitTransactions.customerId, safeCustomerId),
            ),
          );
        await tx
          .delete(repayments)
          .where(
            and(
              eq(repayments.userId, userId),
              eq(repayments.customerId, safeCustomerId),
            ),
          );
      }

      await tx
        .delete(messageLogs)
        .where(
          and(
            eq(messageLogs.userId, userId),
            eq(messageLogs.customerId, safeCustomerId),
          ),
        );
      await tx
        .delete(dailyTasks)
        .where(
          and(
            eq(dailyTasks.userId, userId),
            eq(dailyTasks.customerId, safeCustomerId),
          ),
        );
      await tx
        .delete(loans)
        .where(and(eq(loans.userId, userId), eq(loans.customerId, safeCustomerId)));

      const deletedRows = await tx
        .delete(customers)
        .where(and(eq(customers.userId, userId), eq(customers.id, safeCustomerId)))
        .returning({ id: customers.id });

      return {
        deleted: deletedRows.length > 0,
        deletedLoanCount: allLoanIds.length,
      };
    });
  } catch (error) {
    console.error('Database customer cascade delete failed:', error);
    throw new Error('Failed to delete customer from database.', { cause: error });
  }
}

export interface PublicCompanyBranding {
  companyName: string;
  contractOrgName: string;
  district: string;
  region: string;
  phone: string;
  email: string;
  logoName: string;
  logoDataUrl: string;
  updatedAt: string;
}

function sanitizeLogoDataUrlServer(raw: unknown): string {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!val || val.length > 200_000) return '';
  if (
    val.startsWith('data:image/png;base64,') ||
    val.startsWith('data:image/jpeg;base64,') ||
    val.startsWith('data:image/webp;base64,')
  ) {
    return val;
  }
  return '';
}

export async function getPublicCompanyBrandingFromSql(): Promise<PublicCompanyBranding | null> {
  if (!(process.env.SQL_HOST || '').trim()) return null;
  try {
    const rows = await db
      .select({
        companyName: companySettings.companyName,
        contractOrgName: companySettings.contractOrgName,
        district: companySettings.district,
        region: companySettings.region,
        phone: companySettings.phone,
        email: companySettings.email,
        logoName: companySettings.logoName,
        logoDataUrl: companySettings.logoDataUrl,
        updatedAt: companySettings.updatedAt,
      })
      .from(companySettings)
      .orderBy(desc(companySettings.updatedAt))
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    const safeLogoDataUrl = sanitizeLogoDataUrlServer(row.logoDataUrl);
    return {
      companyName: row.companyName || 'MM-MICROFINANCE',
      contractOrgName: row.contractOrgName || '',
      district: row.district || 'TANDAHIMBA',
      region: row.region || 'MTAA WA AMANI-MTWARA',
      phone: row.phone || '',
      email: row.email || '',
      logoName: safeLogoDataUrl ? String(row.logoName || '').slice(0, 160) : '',
      logoDataUrl: safeLogoDataUrl,
      updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : new Date().toISOString(),
    };
  } catch (error) {
    console.error('Failed to query public company branding:', error);
    return null;
  }
}

export async function saveCompanyBrandingToSql(input: {
  companyName?: unknown;
  contractOrgName?: unknown;
  district?: unknown;
  region?: unknown;
  phone?: unknown;
  email?: unknown;
  logoName?: unknown;
  logoDataUrl?: unknown;
}): Promise<PublicCompanyBranding> {
  const safeLogoDataUrl = sanitizeLogoDataUrlServer(input.logoDataUrl);
  const safeLogoName = safeLogoDataUrl
    ? String(input.logoName || '').trim().slice(0, 160)
    : '';
  const now = new Date();

  const existingRows = await db
    .select()
    .from(companySettings)
    .orderBy(desc(companySettings.updatedAt))
    .limit(5);

  const cleanOptStr = (val: unknown, max: number, fallback: string) => {
    if (typeof val !== 'string') return fallback;
    return val.trim().slice(0, max);
  };

  if (existingRows.length > 0) {
    const primary = existingRows[0];
    const nextCompanyName = cleanOptStr(input.companyName, 160, primary.companyName) || primary.companyName;
    const nextContractOrg = cleanOptStr(input.contractOrgName, 160, primary.contractOrgName);
    const nextDistrict = cleanOptStr(input.district, 120, primary.district) || primary.district;
    const nextRegion = cleanOptStr(input.region, 160, primary.region);
    const nextPhone = cleanOptStr(input.phone, 80, primary.phone);
    const nextEmail = cleanOptStr(input.email, 160, primary.email);

    // Update all company_settings rows owned by the primary user so snapshot hydration stays consistent
    await db
      .update(companySettings)
      .set({
        companyName: nextCompanyName,
        contractOrgName: nextContractOrg,
        district: nextDistrict,
        region: nextRegion,
        phone: nextPhone,
        email: nextEmail,
        logoName: safeLogoName,
        logoDataUrl: safeLogoDataUrl,
        updatedAt: now,
      })
      .where(eq(companySettings.userId, primary.userId));

    return {
      companyName: nextCompanyName,
      contractOrgName: nextContractOrg,
      district: nextDistrict,
      region: nextRegion,
      phone: nextPhone,
      email: nextEmail,
      logoName: safeLogoName,
      logoDataUrl: safeLogoDataUrl,
      updatedAt: now.toISOString(),
    };
  }

  // Fallback when no company_settings row exists yet
  const userRows = await db.select().from(users).limit(1);
  let targetUserId = userRows[0]?.id;
  if (!targetUserId) {
    const insertedUser = await db
      .insert(users)
      .values({
        uid: 'local_admin',
        email: '',
        displayName: 'Msimamizi Mkuu',
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning();
    if (insertedUser[0]) {
      targetUserId = insertedUser[0].id;
    } else {
      const retry = await db.select().from(users).limit(1);
      targetUserId = retry[0]?.id;
    }
  }
  if (!targetUserId) {
    throw new Error('Imeshindwa kupata akaunti ya kuhifadhi logo kwenye hifadhidata.');
  }

  const nextCompanyName = cleanOptStr(input.companyName, 160, 'MM-MICROFINANCE') || 'MM-MICROFINANCE';
  const nextContractOrg = cleanOptStr(input.contractOrgName, 160, 'MHAIKI_ONLINE_MICRO-CREDIT');
  const nextDistrict = cleanOptStr(input.district, 120, 'TANDAHIMBA') || 'TANDAHIMBA';
  const nextRegion = cleanOptStr(input.region, 160, 'MTAA WA AMANI-MTWARA');
  const nextPhone = cleanOptStr(input.phone, 80, '0627583847 / 0628007659');
  const nextEmail = cleanOptStr(input.email, 160, '');

  await db
    .insert(companySettings)
    .values({
      id: 'company_local',
      userId: targetUserId,
      companyName: nextCompanyName,
      contractOrgName: nextContractOrg,
      district: nextDistrict,
      region: nextRegion,
      phone: nextPhone,
      email: nextEmail,
      lenderName: '',
      lenderWitnessName: '',
      defaultPenaltyPercent: 5,
      paymentChannelsNote: '',
      logoName: safeLogoName,
      logoDataUrl: safeLogoDataUrl,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: companySettings.id,
      set: {
        companyName: nextCompanyName,
        contractOrgName: nextContractOrg,
        district: nextDistrict,
        region: nextRegion,
        phone: nextPhone,
        email: nextEmail,
        logoName: safeLogoName,
        logoDataUrl: safeLogoDataUrl,
        updatedAt: now,
      },
    });

  return {
    companyName: nextCompanyName,
    contractOrgName: nextContractOrg,
    district: nextDistrict,
    region: nextRegion,
    phone: nextPhone,
    email: nextEmail,
    logoName: safeLogoName,
    logoDataUrl: safeLogoDataUrl,
    updatedAt: now.toISOString(),
  };
}
