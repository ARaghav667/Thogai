import type { Budget, Transaction, TransactionFilters } from '../types'

export function toMinorUnits(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }

  return Math.round(value * 100)
}

export function fromMinorUnits(minor: number): number {
  if (!Number.isFinite(minor)) {
    return 0
  }

  return minor / 100
}

export function normalizeMajorAmount(value: number): number {
  return fromMinorUnits(toMinorUnits(value))
}

export function getTransactionAmountMinor(transaction: Transaction): number {
  if (typeof transaction.amountMinor === 'number' && Number.isFinite(transaction.amountMinor)) {
    return Math.round(transaction.amountMinor)
  }

  return toMinorUnits(transaction.amount)
}

export function getTransactionAmount(transaction: Transaction): number {
  return fromMinorUnits(getTransactionAmountMinor(transaction))
}

export function getBudgetLimitMinor(budget: Budget): number {
  if (typeof budget.limitMinor === 'number' && Number.isFinite(budget.limitMinor)) {
    return Math.round(budget.limitMinor)
  }

  return toMinorUnits(budget.limit)
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value)
}

export function getCurrentMonth(value = new Date()): string {
  return value.toISOString().slice(0, 7)
}

export function toMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number)
  return new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    year: 'numeric',
  }).format(new Date(year, month - 1, 1))
}

export function filterTransactions(
  transactions: Transaction[],
  filters: TransactionFilters,
): Transaction[] {
  const search = filters.search.trim().toLowerCase()

  return transactions.filter((transaction) => {
    const matchesSearch =
      search.length === 0 ||
      transaction.note.toLowerCase().includes(search) ||
      transaction.category.toLowerCase().includes(search)

    const matchesType = filters.type === 'all' || transaction.type === filters.type
    const matchesCategory = filters.category === 'all' || transaction.category === filters.category
    const matchesStart = filters.startDate.length === 0 || transaction.date >= filters.startDate
    const matchesEnd = filters.endDate.length === 0 || transaction.date <= filters.endDate

    return matchesSearch && matchesType && matchesCategory && matchesStart && matchesEnd
  })
}

export function getTotals(transactions: Transaction[]): {
  income: number
  expense: number
  net: number
} {
  const totals = transactions.reduce(
    (acc, transaction) => {
      const amountMinor = getTransactionAmountMinor(transaction)

      if (transaction.type === 'income') {
        acc.income += amountMinor
      } else {
        acc.expense += amountMinor
      }

      return acc
    },
    { income: 0, expense: 0 },
  )

  return {
    income: fromMinorUnits(totals.income),
    expense: fromMinorUnits(totals.expense),
    net: fromMinorUnits(totals.income - totals.expense),
  }
}

export function getMonthlySeries(transactions: Transaction[], numberOfMonths = 6): Array<{
  month: string
  income: number
  expense: number
}> {
  const now = new Date()
  const months = Array.from({ length: numberOfMonths }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (numberOfMonths - index - 1), 1)
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    return {
      key,
      label: toMonthLabel(key),
      income: 0,
      expense: 0,
    }
  })

  const byKey = new Map(months.map((month) => [month.key, month]))

  for (const transaction of transactions) {
    const key = transaction.date.slice(0, 7)
    const target = byKey.get(key)

    if (!target) {
      continue
    }

    if (transaction.type === 'income') {
      target.income += getTransactionAmountMinor(transaction)
    } else {
      target.expense += getTransactionAmountMinor(transaction)
    }
  }

  return months.map(({ label, income, expense }) => ({
    month: label,
    income: fromMinorUnits(income),
    expense: fromMinorUnits(expense),
  }))
}

export function getCategoryBreakdown(
  transactions: Transaction[],
  month: string,
): Array<{ category: string; amount: number }> {
  const bucket = new Map<string, number>()

  transactions.forEach((transaction) => {
    if (transaction.type !== 'expense') {
      return
    }

    if (transaction.date.slice(0, 7) !== month) {
      return
    }

    bucket.set(transaction.category, (bucket.get(transaction.category) ?? 0) + getTransactionAmountMinor(transaction))
  })

  return Array.from(bucket.entries())
    .map(([category, amount]) => ({ category, amount: fromMinorUnits(amount) }))
    .sort((a, b) => b.amount - a.amount)
}

export function getBudgetProgress(
  budgets: Budget[],
  transactions: Transaction[],
  month: string,
): Array<{
  id: string
  category: string
  limit: number
  spent: number
  remaining: number
  percentUsed: number
  isOver: boolean
}> {
  const expensesByCategory = new Map<string, number>()

  for (const transaction of transactions) {
    if (transaction.type !== 'expense') {
      continue
    }

    if (transaction.date.slice(0, 7) !== month) {
      continue
    }

    expensesByCategory.set(
      transaction.category,
      (expensesByCategory.get(transaction.category) ?? 0) + getTransactionAmountMinor(transaction),
    )
  }

  return budgets
    .filter((budget) => budget.month === month)
    .map((budget) => {
      const spentMinor = expensesByCategory.get(budget.category) ?? 0
      const limitMinor = getBudgetLimitMinor(budget)
      const remainingMinor = limitMinor - spentMinor
      const percentUsed = limitMinor > 0 ? Math.round((spentMinor / limitMinor) * 100) : 0

      return {
        id: budget.id,
        category: budget.category,
        limit: fromMinorUnits(limitMinor),
        spent: fromMinorUnits(spentMinor),
        remaining: fromMinorUnits(remainingMinor),
        percentUsed,
        isOver: spentMinor > limitMinor,
      }
    })
}
