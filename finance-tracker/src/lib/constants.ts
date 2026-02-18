import type { FinanceState } from '../types'

export const DEFAULT_CATEGORIES = [
  'Salary',
  'Freelance',
  'Investments',
  'Housing',
  'Food',
  'Transportation',
  'Utilities',
  'Entertainment',
  'Health',
  'Education',
  'Travel',
  'Shopping',
  'Other',
]

export const INITIAL_STATE: FinanceState = {
  transactions: [
    {
      id: 'seed-1',
      type: 'income',
      amount: 3200,
      category: 'Salary',
      date: new Date().toISOString().slice(0, 10),
      note: 'Monthly payroll',
    },
    {
      id: 'seed-2',
      type: 'expense',
      amount: 85,
      category: 'Food',
      date: new Date().toISOString().slice(0, 10),
      note: 'Groceries',
    },
  ],
  budgets: [],
  categories: DEFAULT_CATEGORIES,
}

export const STORAGE_KEY = 'finance-tracker:v1'
