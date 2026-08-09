import type { Budget, Transaction, TransactionFilters } from '../types'

export function formatCurrency(valuePaise: number): string {
  const valueRupees = valuePaise / 100
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(valueRupees)
}

export function getCurrentMonth(value = new Date()): string {
  return value.toISOString().slice(0, 7)
}

export function toMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', {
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
      if (transaction.type === 'income') {
        acc.income += transaction.amount
      } else {
        acc.expense += transaction.amount
      }

      return acc
    },
    { income: 0, expense: 0 },
  )

  return {
    ...totals,
    net: totals.income - totals.expense,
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
      target.income += transaction.amount
    } else {
      target.expense += transaction.amount
    }
  }

  return months.map(({ label, income, expense }) => ({
    month: label,
    income,
    expense,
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

    bucket.set(transaction.category, (bucket.get(transaction.category) ?? 0) + transaction.amount)
  })

  return Array.from(bucket.entries())
    .map(([category, amount]) => ({ category, amount }))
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
      (expensesByCategory.get(transaction.category) ?? 0) + transaction.amount,
    )
  }

  return budgets
    .filter((budget) => budget.month === month)
    .map((budget) => {
      const spent = expensesByCategory.get(budget.category) ?? 0
      const remaining = budget.limit - spent
      const percentUsed = budget.limit > 0 ? Math.round((spent / budget.limit) * 100) : 0

      return {
        id: budget.id,
        category: budget.category,
        limit: budget.limit,
        spent,
        remaining,
        percentUsed,
        isOver: spent > budget.limit,
      }
    })
}

export function calculateStreak(
  transactions: { date: string }[],
  previousStreakLongest = 0,
  previousGraceUsed = false,
  todayStr = new Date().toISOString().slice(0, 10)
): { streakCurrent: number; streakLongest: number; graceUsedThisMonth: boolean; lastLoggedDate: string | null } {
  if (transactions.length === 0) {
    return { streakCurrent: 0, streakLongest: previousStreakLongest, graceUsedThisMonth: previousGraceUsed, lastLoggedDate: null }
  }

  const uniqueDates = Array.from(new Set(transactions.map(t => t.date.slice(0, 10))))
    .sort((a, b) => b.localeCompare(a))

  if (uniqueDates.length === 0) {
    return { streakCurrent: 0, streakLongest: previousStreakLongest, graceUsedThisMonth: previousGraceUsed, lastLoggedDate: null }
  }

  const latestLoggedDate = uniqueDates[0]
  let current = 0
  let graceUsed = previousGraceUsed

  const today = new Date(todayStr)
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const yesterdayStr = yesterday.toISOString().slice(0, 10)

  const hasToday = uniqueDates.includes(todayStr)
  const hasYesterday = uniqueDates.includes(yesterdayStr)

  if (!hasToday && !hasYesterday) {
    let tempCheck = new Date(today)
    let missedCount = 0

    for (let i = 0; i < 30; i++) {
      const dStr = tempCheck.toISOString().slice(0, 10)
      if (uniqueDates.includes(dStr)) {
        break
      } else {
        missedCount++
      }
      tempCheck.setDate(tempCheck.getDate() - 1)
    }

    if (missedCount === 1 && !graceUsed && uniqueDates.some(d => d < todayStr)) {
      graceUsed = true
      current = 1
      let countCheck = new Date(today)
      countCheck.setDate(countCheck.getDate() - 2)
      while (true) {
        const checkStr = countCheck.toISOString().slice(0, 10)
        if (uniqueDates.includes(checkStr)) {
          current++
          countCheck.setDate(countCheck.getDate() - 1)
        } else {
          break
        }
      }
    } else {
      current = 0
    }
  } else {
    let countCheck = hasToday ? new Date(today) : new Date(yesterday)
    let missedGraceAllowed = !graceUsed

    while (true) {
      const checkStr = countCheck.toISOString().slice(0, 10)
      if (uniqueDates.includes(checkStr)) {
        current++
        countCheck.setDate(countCheck.getDate() - 1)
      } else if (missedGraceAllowed && uniqueDates.some(d => d < checkStr)) {
        missedGraceAllowed = false
        graceUsed = true
        countCheck.setDate(countCheck.getDate() - 1)
      } else {
        break
      }
    }
  }

  const longest = Math.max(current, previousStreakLongest)

  return {
    streakCurrent: current,
    streakLongest: longest,
    graceUsedThisMonth: graceUsed,
    lastLoggedDate: latestLoggedDate
  }
}

