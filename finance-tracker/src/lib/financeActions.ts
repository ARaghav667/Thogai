import type { FinanceState, Transaction, Budget, FinancialAccount, Goal, Workspace } from '../types'

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100_000)}`
}

export function logTransaction(state: FinanceState, transaction: Omit<Transaction, 'id' | 'workspaceId'>): FinanceState {
  const newTxn: Transaction = {
    ...transaction,
    id: createId('txn'),
    workspaceId: state.activeWorkspaceId,
  }
  return {
    ...state,
    transactions: [newTxn, ...state.transactions],
  }
}

export function updateTransaction(state: FinanceState, id: string, updates: Partial<Omit<Transaction, 'id' | 'workspaceId'>>): FinanceState {
  return {
    ...state,
    transactions: state.transactions.map((t) => (t.id === id ? { ...t, ...updates } : t)),
  }
}

export function deleteTransaction(state: FinanceState, id: string): FinanceState {
  return {
    ...state,
    transactions: state.transactions.filter((t) => t.id !== id),
  }
}

export function setBudget(state: FinanceState, budget: Omit<Budget, 'id' | 'workspaceId'>): FinanceState {
  const activeWsId = state.activeWorkspaceId
  const dup = state.budgets.find(
    (b) => b.workspaceId === activeWsId && b.month === budget.month && b.category === budget.category
  )

  if (dup) {
    return {
      ...state,
      budgets: state.budgets.map((b) => (b.id === dup.id ? { ...b, limit: budget.limit } : b)),
    }
  }

  const newBudget: Budget = {
    ...budget,
    id: createId('bgt'),
    workspaceId: activeWsId,
  }

  return {
    ...state,
    budgets: [...state.budgets, newBudget],
  }
}

export function createAccount(state: FinanceState, account: Omit<FinancialAccount, 'id'>): FinanceState {
  const newAccount: FinancialAccount = {
    ...account,
    id: createId('acc'),
  }
  return {
    ...state,
    accounts: [...state.accounts, newAccount],
  }
}

export function createGoal(state: FinanceState, goal: Omit<Goal, 'id' | 'workspaceId' | 'savedAmount'>): FinanceState {
  const newGoal: Goal = {
    ...goal,
    id: createId('goal'),
    workspaceId: state.activeWorkspaceId,
    savedAmount: 0,
  }
  return {
    ...state,
    goals: [...state.goals, newGoal],
  }
}

export function contributeToGoal(state: FinanceState, id: string, amount: number): FinanceState {
  return {
    ...state,
    goals: state.goals.map((g) => (g.id === id ? { ...g, savedAmount: g.savedAmount + amount } : g)),
  }
}

export function switchWorkspace(state: FinanceState, id: string): FinanceState {
  return {
    ...state,
    activeWorkspaceId: id,
  }
}

export function createWorkspace(state: FinanceState, name: string): FinanceState {
  const newWs: Workspace = {
    id: createId('ws'),
    name,
    type: 'other',
  }
  return {
    ...state,
    workspaces: [...state.workspaces, newWs],
  }
}
