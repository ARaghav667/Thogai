import { DEFAULT_WORKSPACE_ID, INITIAL_STATE, STORAGE_KEY } from './constants'
import type { FinanceState } from '../types'
import { fromMinorUnits, normalizeMajorAmount, toMinorUnits } from './financeMath'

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

    const workspaces = Array.isArray(parsed.workspaces)
      ? parsed.workspaces
      : INITIAL_STATE.workspaces

    const activeWorkspaceId = typeof parsed.activeWorkspaceId === 'string'
      ? parsed.activeWorkspaceId
      : INITIAL_STATE.activeWorkspaceId

    const accounts = Array.isArray(parsed.accounts)
      ? parsed.accounts.map((account: any) => {
        const balanceMinor = typeof account?.details?.balanceMinor === 'number'
          ? Math.round(account.details.balanceMinor)
          : toMinorUnits(Number(account?.details?.balance ?? 0))

        return {
          ...account,
          details: {
            ...(account?.details ?? {}),
            balanceMinor,
            balance: normalizeMajorAmount(fromMinorUnits(balanceMinor)),
            currencyCode: typeof account?.details?.currencyCode === 'string' ? account.details.currencyCode : 'INR',
          },
        }
      })
      : INITIAL_STATE.accounts

    const transactions = Array.isArray(parsed.transactions)
      ? parsed.transactions.map((t: any) => ({
        ...t,
        workspaceId: t.workspaceId || DEFAULT_WORKSPACE_ID,
        amountMinor: typeof t.amountMinor === 'number' ? Math.round(t.amountMinor) : toMinorUnits(Number(t.amount ?? 0)),
        amount: normalizeMajorAmount(
          fromMinorUnits(typeof t.amountMinor === 'number' ? Math.round(t.amountMinor) : toMinorUnits(Number(t.amount ?? 0))),
        ),
        currencyCode: typeof t.currencyCode === 'string' ? t.currencyCode : 'INR',
      }))
      : INITIAL_STATE.transactions

    const recurringTemplates = Array.isArray(parsed.recurringTemplates)
      ? parsed.recurringTemplates.map((template: any) => ({
        ...template,
        workspaceId: template.workspaceId || DEFAULT_WORKSPACE_ID,
        amountMinor:
          typeof template.amountMinor === 'number'
            ? Math.round(template.amountMinor)
            : toMinorUnits(Number(template.amount ?? 0)),
        amount: normalizeMajorAmount(
          fromMinorUnits(
            typeof template.amountMinor === 'number'
              ? Math.round(template.amountMinor)
              : toMinorUnits(Number(template.amount ?? 0)),
          ),
        ),
        currencyCode: typeof template.currencyCode === 'string' ? template.currencyCode : 'INR',
        cadence: template.cadence || 'monthly',
        interval: typeof template.interval === 'number' && template.interval > 0 ? template.interval : 1,
        dayOfMonth: typeof template.dayOfMonth === 'number' ? template.dayOfMonth : undefined,
        weekday: typeof template.weekday === 'number' ? template.weekday : undefined,
        nthWeekdayInMonth: typeof template.nthWeekdayInMonth === 'number' ? template.nthWeekdayInMonth : undefined,
        isActive: template.isActive !== false,
      }))
      : INITIAL_STATE.recurringTemplates

    const budgets = Array.isArray(parsed.budgets)
      ? parsed.budgets.map((b: any) => ({
        ...b,
        workspaceId: b.workspaceId || DEFAULT_WORKSPACE_ID,
        limitMinor: typeof b.limitMinor === 'number' ? Math.round(b.limitMinor) : toMinorUnits(Number(b.limit ?? 0)),
        limit: normalizeMajorAmount(
          fromMinorUnits(typeof b.limitMinor === 'number' ? Math.round(b.limitMinor) : toMinorUnits(Number(b.limit ?? 0))),
        ),
        currencyCode: typeof b.currencyCode === 'string' ? b.currencyCode : 'INR',
      }))
      : INITIAL_STATE.budgets

    const categories = Array.isArray(parsed.categories)
      ? parsed.categories.filter((item): item is string => typeof item === 'string')
      : INITIAL_STATE.categories

    const merchantCategoryRules = isObject(parsed.merchantCategoryRules)
      ? parsed.merchantCategoryRules
      : INITIAL_STATE.merchantCategoryRules

    return {
      workspaces: workspaces as FinanceState['workspaces'],
      activeWorkspaceId: activeWorkspaceId as string,
      accounts: accounts as FinanceState['accounts'],
      transactions: transactions as FinanceState['transactions'],
      recurringTemplates: recurringTemplates as FinanceState['recurringTemplates'],
      budgets: budgets as FinanceState['budgets'],
      categories: categories.length > 0 ? categories : INITIAL_STATE.categories,
      merchantCategoryRules: merchantCategoryRules as FinanceState['merchantCategoryRules'],
    }
  } catch {
    return INITIAL_STATE
  }
}

export function saveState(state: FinanceState): void {
  const normalizedState: FinanceState = {
    ...state,
    accounts: state.accounts.map((account) => {
      const balanceMinor = typeof account.details.balanceMinor === 'number'
        ? Math.round(account.details.balanceMinor)
        : toMinorUnits(account.details.balance)

      return {
        ...account,
        details: {
          ...account.details,
          balanceMinor,
          balance: normalizeMajorAmount(fromMinorUnits(balanceMinor)),
          currencyCode: account.details.currencyCode ?? 'INR',
        },
      }
    }),
    transactions: state.transactions.map((transaction) => {
      const amountMinor = typeof transaction.amountMinor === 'number'
        ? Math.round(transaction.amountMinor)
        : toMinorUnits(transaction.amount)

      return {
        ...transaction,
        amountMinor,
        amount: normalizeMajorAmount(fromMinorUnits(amountMinor)),
        currencyCode: transaction.currencyCode ?? 'INR',
      }
    }),
    recurringTemplates: state.recurringTemplates.map((template) => {
      const amountMinor = typeof template.amountMinor === 'number'
        ? Math.round(template.amountMinor)
        : toMinorUnits(template.amount)

      return {
        ...template,
        amountMinor,
        amount: normalizeMajorAmount(fromMinorUnits(amountMinor)),
        currencyCode: template.currencyCode ?? 'INR',
      }
    }),
    budgets: state.budgets.map((budget) => {
      const limitMinor = typeof budget.limitMinor === 'number'
        ? Math.round(budget.limitMinor)
        : toMinorUnits(budget.limit)

      return {
        ...budget,
        limitMinor,
        limit: normalizeMajorAmount(fromMinorUnits(limitMinor)),
        currencyCode: budget.currencyCode ?? 'INR',
      }
    }),
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizedState))
}
