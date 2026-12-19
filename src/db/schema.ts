import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const companySettings = pgTable('company_settings', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  companyName: text('company_name').notNull(),
  contractOrgName: text('contract_org_name').default('').notNull(),
  district: text('district').default('TANDAHIMBA').notNull(),
  region: text('region').default('MTAA WA AMANI-MTWARA').notNull(),
  phone: text('phone').default('').notNull(),
  email: text('email').default('').notNull(),
  lenderName: text('lender_name').default('').notNull(),
  lenderWitnessName: text('lender_witness_name').default('').notNull(),
  defaultPenaltyPercent: doublePrecision('default_penalty_percent').default(5).notNull(),
  paymentChannelsNote: text('payment_channels_note').default('').notNull(),
  logoName: text('logo_name').default('').notNull(),
  logoDataUrl: text('logo_data_url').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const loanTypes = pgTable('loan_types', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  defaultInterestType: text('default_interest_type').notNull(),
  defaultInterestValue: doublePrecision('default_interest_value').notNull(),
  defaultFrequency: text('default_frequency').notNull(),
  defaultDuration: integer('default_duration').notNull(),
  defaultPenaltyPercent: doublePrecision('default_penalty_percent').default(5).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const customers = pgTable('customers', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  email: text('email').default('').notNull(),
  idType: text('id_type').default('').notNull(),
  idNumber: text('id_number').default('').notNull(),
  idAttachmentName: text('id_attachment_name').default('').notNull(),
  idAttachmentDataUrl: text('id_attachment_data_url').default('').notNull(),
  street: text('street').notNull(),
  district: text('district').notNull(),
  occupation: text('occupation').default('').notNull(),
  witnessName: text('witness_name').notNull(),
  witnessPhone: text('witness_phone').notNull(),
  witnessStreet: text('witness_street').default('').notNull(),
  witnessDistrict: text('witness_district').default('').notNull(),
  collateral: text('collateral').default('').notNull(),
  bankName: text('bank_name').default('').notNull(),
  bankAccountNumber: text('bank_account_number').default('').notNull(),
  isGovernmentEmployee: boolean('is_government_employee').default(false).notNull(),
  checkNumber: text('check_number').default('').notNull(),
  bankMandateActive: boolean('bank_mandate_active').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const loans = pgTable('loans', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: text('customer_id')
    .references(() => customers.id, { onDelete: 'cascade' })
    .notNull(),
  loanTypeName: text('loan_type_name').notNull(),
  principal: bigint('principal', { mode: 'number' }).notNull(),
  interestType: text('interest_type').notNull(),
  interestValue: doublePrecision('interest_value').notNull(),
  totalInterest: bigint('total_interest', { mode: 'number' }).notNull(),
  penaltyPercent: doublePrecision('penalty_percent').default(5).notNull(),
  penaltyApplied: bigint('penalty_applied', { mode: 'number' }).default(0).notNull(),
  frequency: text('frequency').notNull(),
  durationCount: integer('duration_count').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  totalDue: bigint('total_due', { mode: 'number' }).notNull(),
  totalPaidPrincipal: bigint('total_paid_principal', { mode: 'number' }).default(0).notNull(),
  totalPaidInterest: bigint('total_paid_interest', { mode: 'number' }).default(0).notNull(),
  totalPaidPenalty: bigint('total_paid_penalty', { mode: 'number' }).default(0).notNull(),
  status: text('status').notNull(),
  collateral: text('collateral').default('').notNull(),
  notes: text('notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const repayments = pgTable('repayments', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  loanId: text('loan_id')
    .references(() => loans.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: text('customer_id')
    .references(() => customers.id, { onDelete: 'cascade' })
    .notNull(),
  receiptNumber: text('receipt_number').notNull(),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  principalPortion: bigint('principal_portion', { mode: 'number' }).notNull(),
  interestPortion: bigint('interest_portion', { mode: 'number' }).notNull(),
  penaltyPortion: bigint('penalty_portion', { mode: 'number' }).default(0).notNull(),
  paymentMethod: text('payment_method').notNull(),
  channelDetail: text('channel_detail').default('').notNull(),
  paymentDate: text('payment_date').notNull(),
  balanceAfter: bigint('balance_after', { mode: 'number' }).notNull(),
  notes: text('notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const dailyTasks = pgTable('daily_tasks', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  notes: text('notes').default('').notNull(),
  dueDate: text('due_date').notNull(),
  dueTime: text('due_time').default('').notNull(),
  priority: text('priority').notNull(),
  category: text('category').notNull(),
  customerId: text('customer_id').default('').notNull(),
  customerName: text('customer_name').default('').notNull(),
  assignedToUsername: text('assigned_to_username').default('').notNull(),
  assignedToName: text('assigned_to_name').default('').notNull(),
  createdByUsername: text('created_by_username').notNull(),
  createdByName: text('created_by_name').notNull(),
  completed: boolean('completed').default(false).notNull(),
  completedAt: text('completed_at').default('').notNull(),
  completedByName: text('completed_by_name').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const messageLogs = pgTable('message_logs', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: text('customer_id').notNull(),
  channel: text('channel').notNull(),
  recipientPhone: text('recipient_phone').notNull(),
  messageBody: text('message_body').notNull(),
  amountPaidSnapshot: bigint('amount_paid_snapshot', { mode: 'number' }).default(0).notNull(),
  amountOwedSnapshot: bigint('amount_owed_snapshot', { mode: 'number' }).default(0).notNull(),
  sentDate: text('sent_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const loanApplications = pgTable('loan_applications', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  email: text('email').default('').notNull(),
  idType: text('id_type').default('').notNull(),
  idNumber: text('id_number').default('').notNull(),
  idAttachmentName: text('id_attachment_name').default('').notNull(),
  idAttachmentDataUrl: text('id_attachment_data_url').default('').notNull(),
  street: text('street').notNull(),
  district: text('district').notNull(),
  occupation: text('occupation').default('').notNull(),
  witnessName: text('witness_name').notNull(),
  witnessPhone: text('witness_phone').notNull(),
  collateral: text('collateral').default('').notNull(),
  bankName: text('bank_name').default('').notNull(),
  bankAccountNumber: text('bank_account_number').default('').notNull(),
  isGovernmentEmployee: boolean('is_government_employee').default(false).notNull(),
  checkNumber: text('check_number').default('').notNull(),
  loanTypeName: text('loan_type_name').notNull(),
  requestedAmount: bigint('requested_amount', { mode: 'number' }).notNull(),
  interestType: text('interest_type').notNull(),
  interestValue: doublePrecision('interest_value').notNull(),
  frequency: text('frequency').notNull(),
  durationCount: integer('duration_count').notNull(),
  purpose: text('purpose').default('').notNull(),
  status: text('status').notNull(),
  reviewNote: text('review_note').default('').notNull(),
  approvedLoanId: text('approved_loan_id').default('').notNull(),
  submittedDate: text('submitted_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const bankDebitTransactions = pgTable('bank_debit_transactions', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: text('customer_id').notNull(),
  loanId: text('loan_id').notNull(),
  repaymentId: text('repayment_id').default('').notNull(),
  deductionType: text('deduction_type').notNull(),
  bankCode: text('bank_code').notNull(),
  accountOrCheckNumber: text('account_or_check_number').notNull(),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  gatewayReference: text('gateway_reference').notNull(),
  gatewayMode: text('gateway_mode').notNull(),
  status: text('status').notNull(),
  statusMessage: text('status_message').default('').notNull(),
  processedDate: text('processed_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const staffAccounts = pgTable('staff_accounts', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone').default('').notNull(),
  roleTitle: text('role_title').notNull(),
  username: text('username').notNull(),
  usernameLower: text('username_lower').notNull(),
  passwordHash: text('password_hash').notNull(),
  accountStatus: text('account_status').notNull(),
  lockReason: text('lock_reason').default('').notNull(),
  permissions: jsonb('permissions').$type<string[]>().default([]).notNull(),
  lastLoginAt: text('last_login_at').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  companySettings: many(companySettings),
  loanTypes: many(loanTypes),
  customers: many(customers),
  loans: many(loans),
  repayments: many(repayments),
  dailyTasks: many(dailyTasks),
  messageLogs: many(messageLogs),
  loanApplications: many(loanApplications),
  bankDebitTransactions: many(bankDebitTransactions),
  staffAccounts: many(staffAccounts),
}));

export const customersRelations = relations(customers, ({ one, many }) => ({
  owner: one(users, {
    fields: [customers.userId],
    references: [users.id],
  }),
  loans: many(loans),
  repayments: many(repayments),
}));

export const loansRelations = relations(loans, ({ one, many }) => ({
  owner: one(users, {
    fields: [loans.userId],
    references: [users.id],
  }),
  customer: one(customers, {
    fields: [loans.customerId],
    references: [customers.id],
  }),
  repayments: many(repayments),
}));

export const repaymentsRelations = relations(repayments, ({ one }) => ({
  owner: one(users, {
    fields: [repayments.userId],
    references: [users.id],
  }),
  loan: one(loans, {
    fields: [repayments.loanId],
    references: [loans.id],
  }),
  customer: one(customers, {
    fields: [repayments.customerId],
    references: [customers.id],
  }),
}));
