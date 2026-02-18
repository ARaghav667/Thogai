import { INITIAL_STATE, STORAGE_KEY } from './constants'
import type { FinanceState } from '../types'

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function loadState(): FinanceState {
  const raw = localStorage.getItem(STORAGE_KEY)

  if (!raw) {
    return INITIAL_STATE
  }

  try {
    const parsed: unknown = JSON.parse(raw)

    if (!isObject(parsed)) {
      return INITIAL_STATE
    }

    const transactions = Array.isArray(parsed.transactions)
      ? parsed.transactions
      : INITIAL_STATE.transactions
    const budgets = Array.isArray(parsed.budgets)
      ? parsed.budgets
      : INITIAL_STATE.budgets
    const categories = Array.isArray(parsed.categories)
      ? parsed.categories.filter((item): item is string => typeof item === 'string')
      : INITIAL_STATE.categories

    return {
      transactions: transactions as FinanceState['transactions'],
      budgets: budgets as FinanceState['budgets'],
      categories: categories.length > 0 ? categories : INITIAL_STATE.categories,
    }
  } catch {
    return INITIAL_STATE
  }
}

export function saveState(state: FinanceState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}
