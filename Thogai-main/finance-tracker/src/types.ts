export type TransactionType = 'income' | 'expense'

export interface Transaction {
  id: string
  type: TransactionType
  amount: number
  category: string
  date: string
  note: string
}

export interface Budget {
  id: string
  month: string
  category: string
  limit: number
}

export interface FinanceState {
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
