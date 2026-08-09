export type TransactionType = 'income' | 'expense'

export interface Workspace {
  id: string
  name: string
  type: 'home' | 'business' | 'trip' | 'other'
}

export interface FinancialAccount {
  id: string
  name: string
  type: 'card' | 'loan' | 'savings' | 'deposit'
  details: {
    bankName?: string
    lastFour?: string
    interestRate?: number
    dueDate?: string
    balance: number
    balanceMinor?: number
    currencyCode?: string
  }
}

export interface Transaction {
  id: string
  workspaceId: string
  type: TransactionType
  amount: number
  amountMinor?: number
  currencyCode?: string
  category: string
  date: string
  note: string
  recurringTemplateId?: string
}

export interface RecurringTemplate {
  id: string
  workspaceId: string
  type: TransactionType
  amount: number
  amountMinor?: number
  currencyCode?: string
  category: string
  note: string
  cadence: 'weekly' | 'monthly'
  interval: number
  dayOfMonth?: number
  weekday?: number
  nthWeekdayInMonth?: number
  startDate: string
  isActive: boolean
}

export interface Budget {
  id: string
  workspaceId: string
  month: string
  category: string
  limit: number
  limitMinor?: number
  currencyCode?: string
}

export interface MerchantCategoryRule {
  merchantKey: string
  category: string
  hits: number
  updatedAt: string
}

export type WorkspaceMerchantRules = Record<string, MerchantCategoryRule>

export type MerchantCategoryRulesByWorkspace = Record<string, WorkspaceMerchantRules>

export interface FinanceState {
  workspaces: Workspace[]
  activeWorkspaceId: string
  accounts: FinancialAccount[]
  transactions: Transaction[]
  recurringTemplates: RecurringTemplate[]
  budgets: Budget[]
  categories: string[]
  merchantCategoryRules: MerchantCategoryRulesByWorkspace
}

export interface TransactionFilters {
  search: string
  type: 'all' | TransactionType
  category: string
  startDate: string
  endDate: string
}
