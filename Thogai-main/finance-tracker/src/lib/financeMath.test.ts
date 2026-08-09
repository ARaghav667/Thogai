import { describe, expect, it } from 'vitest'
import { filterTransactions, getBudgetProgress, getTotals } from './financeMath'
import type { Budget, Transaction } from '../types'

const transactions: Transaction[] = [
  {
    id: '1',
    workspaceId: 'ws-default',
    type: 'income',
    amount: 2000,
    amountMinor: 200000,
    category: 'Salary',
    date: '2026-02-01',
    note: 'Primary job',
  },
  {
    id: '2',
    workspaceId: 'ws-default',
    type: 'expense',
    amount: 150,
    amountMinor: 15000,
    category: 'Food',
    date: '2026-02-03',
    note: 'Groceries',
  },
  {
    id: '3',
    workspaceId: 'ws-default',
    type: 'expense',
    amount: 200,
    amountMinor: 20000,
    category: 'Travel',
    date: '2026-01-10',
    note: 'Train tickets',
  },
]

describe('financeMath', () => {
  it('computes totals correctly', () => {
    expect(getTotals(transactions)).toEqual({
      income: 2000,
      expense: 350,
      net: 1650,
    })
  })

  it('filters transactions by type and search', () => {
    const result = filterTransactions(transactions, {
      search: 'groc',
      type: 'expense',
      category: 'all',
      startDate: '',
      endDate: '',
    })

    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('2')
  })

  it('returns budget progress for selected month', () => {
    const budgets: Budget[] = [
      {
        id: 'b1',
        workspaceId: 'ws-default',
        category: 'Food',
        month: '2026-02',
        limit: 120,
        limitMinor: 12000,
      },
    ]

    const result = getBudgetProgress(budgets, transactions, '2026-02')
    expect(result[0].spent).toBe(150)
    expect(result[0].isOver).toBe(true)
  })

  it('keeps decimal precision via minor units', () => {
    const decimalTransactions: Transaction[] = [
      {
        id: 'd1',
        workspaceId: 'ws-default',
        type: 'income',
        amount: 0.3,
        amountMinor: 30,
        category: 'Other',
        date: '2026-02-01',
        note: 'Test',
      },
      {
        id: 'd2',
        workspaceId: 'ws-default',
        type: 'expense',
        amount: 0.1,
        amountMinor: 10,
        category: 'Other',
        date: '2026-02-01',
        note: 'Test',
      },
    ]

    const totals = getTotals(decimalTransactions)
    expect(totals.net).toBe(0.2)
  })
})
