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
  }
}

export interface Transaction {
  id: string
  workspaceId: string
  type: TransactionType
  amount: number
  category: string
  date: string
  note: string
}

export interface Budget {
  id: string
  workspaceId: string
  month: string
  category: string
  limit: number
}

export interface FinanceState {
  workspaces: Workspace[]
  activeWorkspaceId: string
  accounts: FinancialAccount[]
  transactions: Transaction[]
  budgets: Budget[]
  categories: string[]
}

export interface TransactionFilters {
  search: string
  type: 'all' | TransactionType
  category: string
  startDate: string
  endDate: string
}
