import { describe, expect, it } from 'vitest'
import { filterTransactions, getBudgetProgress, getTotals, formatCurrency, calculateStreak } from './financeMath'
import type { Budget, Transaction } from '../types'

const transactions: Transaction[] = [
  {
    id: '1',
    workspaceId: 'ws1',
    type: 'income',
    amount: 200000, // ₹2000.00 in paise
    category: 'Salary',
    date: '2026-02-01',
    note: 'Primary job',
  },
  {
    id: '2',
    workspaceId: 'ws1',
    type: 'expense',
    amount: 15000, // ₹150.00 in paise
    category: 'Food',
    date: '2026-02-03',
    note: 'Groceries',
  },
  {
    id: '3',
    workspaceId: 'ws1',
    type: 'expense',
    amount: 20000, // ₹200.00 in paise
    category: 'Travel',
    date: '2026-01-10',
    note: 'Train tickets',
  },
]

describe('financeMath', () => {
  it('computes totals correctly', () => {
    expect(getTotals(transactions)).toEqual({
      income: 200000,
      expense: 35000,
      net: 165000,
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
        workspaceId: 'ws1',
        category: 'Food',
        month: '2026-02',
        limit: 12000, // ₹120.00 in paise
      },
    ]

    const result = getBudgetProgress(budgets, transactions, '2026-02')
    expect(result[0].spent).toBe(15000)
    expect(result[0].isOver).toBe(true)
  })

  it('formats currency as INR correctly', () => {
    // Note: spaces/characters in Intl output can include non-breaking spaces
    const formatted = formatCurrency(1550).replace(/\u00A0/g, ' ')
    expect(formatted).toContain('15.50')
    expect(formatted).toContain('₹')
  })

  describe('calculateStreak', () => {
    it('returns zero for empty transactions', () => {
      const res = calculateStreak([])
      expect(res.streakCurrent).toBe(0)
      expect(res.lastLoggedDate).toBeNull()
    })

    it('calculates active streak for consecutive daily logs', () => {
      const txs = [
        { date: '2026-06-20' },
        { date: '2026-06-19' },
        { date: '2026-06-18' }
      ]
      const res = calculateStreak(txs, 0, false, '2026-06-20')
      expect(res.streakCurrent).toBe(3)
      expect(res.streakLongest).toBe(3)
      expect(res.graceUsedThisMonth).toBe(false)
      expect(res.lastLoggedDate).toBe('2026-06-20')
    })

    it('applies monthly grace credit to preserve streak when one day is missed', () => {
      const txs = [
        { date: '2026-06-20' },
        { date: '2026-06-18' } // missed June 19
      ]
      const res = calculateStreak(txs, 0, false, '2026-06-20')
      expect(res.streakCurrent).toBe(2) // 20 and 18 are counted (19 is grace-skipped)
      expect(res.graceUsedThisMonth).toBe(true)
    })

    it('resets streak to 0 if multiple days are missed', () => {
      const txs = [
        { date: '2026-06-20' },
        { date: '2026-06-16' } // missed 17, 18, 19
      ]
      const res = calculateStreak(txs, 5, false, '2026-06-20')
      expect(res.streakCurrent).toBe(1) // today is logged, so current is 1
      expect(res.streakLongest).toBe(5) // preserves previous longest

      // If today and yesterday are both missed, current resets to 0
      const res2 = calculateStreak(txs, 5, false, '2026-06-22')
      expect(res2.streakCurrent).toBe(0)
    })
  })
})
