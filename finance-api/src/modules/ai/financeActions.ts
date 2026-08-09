export interface Workspace {
  id: string
  name: string
  type: string
}

export interface FinancialAccount {
  id: string
  name: string
  type: string
  details: {
    bankName?: string
    lastFour?: string
    interestRate?: number
    dueDate?: string
    balance: number
  }
}

export interface Transaction {
  id: string
  workspaceId: string
  type: 'income' | 'expense'
  amount: number
  category: string
  date: string
  note: string
  whatsappId?: string
}

export interface Budget {
  id: string
  workspaceId: string
  month: string
  category: string
  limit: number
}

export interface Goal {
  id: string
  workspaceId: string
  name: string
  targetAmount: number
  savedAmount: number
  emoji?: string
}

export interface FinanceState {
  version?: number
  workspaces: Workspace[]
  activeWorkspaceId: string
  accounts: FinancialAccount[]
  transactions: Transaction[]
  budgets: Budget[]
  goals: Goal[]
  categories: string[]
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100_000)}`
}

export function logTransaction(state: FinanceState, transaction: any): FinanceState {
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

export function updateTransaction(state: FinanceState, id: string, updates: any): FinanceState {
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

export function setBudget(state: FinanceState, budget: any): FinanceState {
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

export function createAccount(state: FinanceState, account: any): FinanceState {
  const newAccount: FinancialAccount = {
    ...account,
    id: createId('acc'),
  }
  return {
    ...state,
    accounts: [...state.accounts, newAccount],
  }
}

export function createGoal(state: FinanceState, goal: any): FinanceState {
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
