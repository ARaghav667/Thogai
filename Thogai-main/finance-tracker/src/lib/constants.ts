import type { FinanceState } from '../types'

export const DEFAULT_CATEGORIES = [
  'Salary',
  'Bonus',
  'Profit',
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

export const DEFAULT_WORKSPACE_ID = 'ws-default'

export const INITIAL_STATE: FinanceState = {
  workspaces: [
    { id: DEFAULT_WORKSPACE_ID, name: 'General', type: 'other' },
    { id: 'ws-home', name: 'Home', type: 'home' },
    { id: 'ws-business', name: 'Business', type: 'business' },
    { id: 'ws-trip', name: 'Trip', type: 'trip' },
  ],
  activeWorkspaceId: DEFAULT_WORKSPACE_ID,
  accounts: [],
  transactions: [
    {
      id: 'seed-1',
      workspaceId: DEFAULT_WORKSPACE_ID,
      type: 'income',
      amount: 3200,
      amountMinor: 320000,
      currencyCode: 'INR',
      category: 'Salary',
      date: new Date().toISOString().slice(0, 10),
      note: 'Monthly payroll',
    },
    {
      id: 'seed-2',
      workspaceId: DEFAULT_WORKSPACE_ID,
      type: 'expense',
      amount: 85,
      amountMinor: 8500,
      currencyCode: 'INR',
      category: 'Food',
      date: new Date().toISOString().slice(0, 10),
      note: 'Groceries',
    },
  ],
  recurringTemplates: [],
  budgets: [],
  categories: DEFAULT_CATEGORIES,
  merchantCategoryRules: {},
}

export const STORAGE_KEY = 'finance-tracker:v1'
