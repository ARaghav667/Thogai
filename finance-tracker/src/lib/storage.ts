import { DEFAULT_WORKSPACE_ID, INITIAL_STATE, STORAGE_KEY } from './constants'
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

    const version = typeof parsed.version === 'number' ? parsed.version : 0

    const workspaces = Array.isArray(parsed.workspaces)
      ? parsed.workspaces
      : INITIAL_STATE.workspaces

    const activeWorkspaceId = typeof parsed.activeWorkspaceId === 'string'
      ? parsed.activeWorkspaceId
      : INITIAL_STATE.activeWorkspaceId

    let accounts = Array.isArray(parsed.accounts)
      ? parsed.accounts
      : INITIAL_STATE.accounts

    let transactions = Array.isArray(parsed.transactions)
      ? parsed.transactions.map((t: any) => ({
        ...t,
        workspaceId: t.workspaceId || DEFAULT_WORKSPACE_ID
      }))
      : INITIAL_STATE.transactions

    let budgets = Array.isArray(parsed.budgets)
      ? parsed.budgets.map((b: any) => ({
        ...b,
        workspaceId: b.workspaceId || DEFAULT_WORKSPACE_ID
      }))
      : INITIAL_STATE.budgets

    let goals = Array.isArray(parsed.goals)
      ? parsed.goals.map((g: any) => ({
        ...g,
        workspaceId: g.workspaceId || DEFAULT_WORKSPACE_ID
      }))
      : INITIAL_STATE.goals

    const categories = Array.isArray(parsed.categories)
      ? parsed.categories.filter((item): item is string => typeof item === 'string')
      : INITIAL_STATE.categories

    let migrated = false
    if (version < 1) {
      // Migrate accounts: balance
      accounts = accounts.map((acc: any) => ({
        ...acc,
        details: {
          ...acc.details,
          balance: Math.round((acc.details.balance || 0) * 100)
        }
      }))

      // Migrate transactions: amount
      transactions = transactions.map((t: any) => ({
        ...t,
        amount: Math.round((t.amount || 0) * 100)
      }))

      // Migrate budgets: limit
      budgets = budgets.map((b: any) => ({
        ...b,
        limit: Math.round((b.limit || 0) * 100)
      }))

      migrated = true
    }

    const streakCurrent = typeof (parsed as any).streakCurrent === 'number' ? (parsed as any).streakCurrent : INITIAL_STATE.streakCurrent
    const streakLongest = typeof (parsed as any).streakLongest === 'number' ? (parsed as any).streakLongest : INITIAL_STATE.streakLongest
    const lastLoggedDate = typeof (parsed as any).lastLoggedDate === 'string' || (parsed as any).lastLoggedDate === null ? (parsed as any).lastLoggedDate : INITIAL_STATE.lastLoggedDate
    const graceUsedThisMonth = typeof (parsed as any).graceUsedThisMonth === 'boolean' ? (parsed as any).graceUsedThisMonth : INITIAL_STATE.graceUsedThisMonth
    const nudgeEnabled = typeof (parsed as any).nudgeEnabled === 'boolean' ? (parsed as any).nudgeEnabled : INITIAL_STATE.nudgeEnabled
    const nudgeTime = typeof (parsed as any).nudgeTime === 'string' ? (parsed as any).nudgeTime : INITIAL_STATE.nudgeTime

    const nextState: FinanceState = {
      version: 1,
      workspaces: workspaces as FinanceState['workspaces'],
      activeWorkspaceId: activeWorkspaceId as string,
      accounts: accounts as FinanceState['accounts'],
      transactions: transactions as FinanceState['transactions'],
      budgets: budgets as FinanceState['budgets'],
      goals: goals as FinanceState['goals'],
      categories: categories.length > 0 ? categories : INITIAL_STATE.categories,
      streakCurrent,
      streakLongest,
      lastLoggedDate,
      graceUsedThisMonth,
      nudgeEnabled,
      nudgeTime,
    }

    if (migrated) {
      saveState(nextState)
    }

    return nextState
  } catch {
    return INITIAL_STATE
  }
}

export function saveState(state: FinanceState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}
