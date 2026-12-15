export const BADGE: Record<string, string> = {
  PENDING: 'badge-amber', SUBMITTED: 'badge-amber', REFERRED: 'badge-amber', CLAIMED: 'badge-amber', APPROVED: 'badge-green', DISBURSED: 'badge-green', CLOSED: '',
  REJECTED: 'badge-red', WRITTEN_OFF: 'badge-red', BLOCKED: 'badge-red', POSTED: 'badge-green', CANCELLED: 'badge-red',
};

export interface Terms {
  feeType: string; feeValue: number; interestRate: number; rateFrequency: string; method: string; repaymentFrequency: string; instalments: number;
  penaltyType: string; penaltyRate: number; penaltyBase: string; penaltyFrequency: string; graceDays: number;
}

export interface Product extends Terms { id: number; name: string; currencyCode: string; minAmount: number | null; maxAmount: number | null; active: boolean }

export interface LendingOptions { baseCurrency: string; currencies: { id: string; name: string }[]; accounts: { id: number; name: string }[]; paymentMethods: { id: number; name: string; accountId: number | null }[] }

/** The words people read for the codes the server uses. */
export const CHOICES = {
  feeType: [['FIXED', 'Fixed amount'], ['PERCENT', 'Percentage of the loan']],
  rateFrequency: [['PER_ANNUM', 'Per annum (p.a.)'], ['PER_MONTH', 'Per month'], ['PER_WEEK', 'Per week'], ['PER_DAY', 'Per day']],
  method: [['FLAT', 'Flat'], ['REDUCING', 'Reducing balance']],
  repaymentFrequency: [['DAILY', 'Daily'], ['WEEKLY', 'Weekly'], ['FORTNIGHTLY', 'Every two weeks'], ['MONTHLY', 'Monthly']],
  penaltyType: [['PERCENT', 'Percentage of base'], ['FIXED', 'Fixed amount']],
  penaltyBase: [['OVERDUE_PRINCIPAL', 'Overdue principal'], ['OVERDUE_INSTALMENT', 'Overdue principal and interest'], ['OUTSTANDING_LOAN', 'All principal still owed']],
  penaltyFrequency: [['ONCE', 'Once'], ['DAILY', 'Every working day'], ['WEEKLY', 'Every week'], ['MONTHLY', 'Every month']],
} as const;
