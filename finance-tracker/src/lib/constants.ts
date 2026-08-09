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

export const DEFAULT_WORKSPACE_ID = 'ws-default'

export const INITIAL_STATE: FinanceState = {
  version: 1,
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
      amount: 5000000,
      category: 'Salary',
      date: new Date().toISOString().slice(0, 10),
      note: 'Monthly payroll',
    },
    {
      id: 'seed-2',
      workspaceId: DEFAULT_WORKSPACE_ID,
      type: 'expense',
      amount: 150000,
      category: 'Food',
      date: new Date().toISOString().slice(0, 10),
      note: 'Groceries',
    },
  ],
  budgets: [],
  goals: [],
  categories: DEFAULT_CATEGORIES,
  streakCurrent: 0,
  streakLongest: 0,
  lastLoggedDate: null,
  graceUsedThisMonth: false,
  nudgeEnabled: true,
  nudgeTime: '20:00',
}

export const STORAGE_KEY = 'finance-tracker:v1'
