import { describe, it, expect } from 'vitest'
import { INITIAL_STATE } from './constants'
import {
  logTransaction,
  updateTransaction,
  deleteTransaction,
  setBudget,
  createAccount,
  createGoal,
  contributeToGoal,
  switchWorkspace,
  createWorkspace,
} from './financeActions'

describe('financeActions pure mutations', () => {
  it('logs a transaction', () => {
    const state = logTransaction(INITIAL_STATE, {
      type: 'expense',
      amount: 100,
      category: 'Food',
      date: '2026-02-01',
      note: 'Lunch',
    })
    expect(state.transactions).toHaveLength(INITIAL_STATE.transactions.length + 1)
    expect(state.transactions[0].note).toBe('Lunch')
    expect(state.transactions[0].workspaceId).toBe(INITIAL_STATE.activeWorkspaceId)
  })

  it('updates a transaction', () => {
    const state = updateTransaction(INITIAL_STATE, 'seed-1', { note: 'Updated note' })
    const updated = state.transactions.find((t) => t.id === 'seed-1')
    expect(updated?.note).toBe('Updated note')
  })

  it('deletes a transaction', () => {
    const state = deleteTransaction(INITIAL_STATE, 'seed-1')
    expect(state.transactions.find((t) => t.id === 'seed-1')).toBeUndefined()
  })

  it('sets a budget (adds new or updates existing)', () => {
    const budgetData = { month: '2026-02', category: 'Food', limit: 50000 }
    let state = setBudget(INITIAL_STATE, budgetData)
    expect(state.budgets).toHaveLength(1)
    expect(state.budgets[0].limit).toBe(50000)

    // Update existing budget limit
    state = setBudget(state, { month: '2026-02', category: 'Food', limit: 60000 })
    expect(state.budgets).toHaveLength(1)
    expect(state.budgets[0].limit).toBe(60000)
  })

  it('creates an account', () => {
    const state = createAccount(INITIAL_STATE, {
      name: 'SBI Bank',
      type: 'savings',
      details: { balance: 1000000 },
    })
    expect(state.accounts).toHaveLength(1)
    expect(state.accounts[0].name).toBe('SBI Bank')
  })

  it('creates and contributes to a goal', () => {
    let state = createGoal(INITIAL_STATE, {
      name: 'New Car',
      targetAmount: 500000,
      emoji: '🚗',
    })
    expect(state.goals).toHaveLength(1)
    expect(state.goals[0].name).toBe('New Car')
    expect(state.goals[0].savedAmount).toBe(0)

    const goalId = state.goals[0].id
    state = contributeToGoal(state, goalId, 5000)
    expect(state.goals[0].savedAmount).toBe(5000)
  })

  it('creates and switches workspace', () => {
    let state = createWorkspace(INITIAL_STATE, 'Trip to Goa')
    expect(state.workspaces).toHaveLength(INITIAL_STATE.workspaces.length + 1)
    const newWsId = state.workspaces[state.workspaces.length - 1].id

    state = switchWorkspace(state, newWsId)
    expect(state.activeWorkspaceId).toBe(newWsId)
  })
})
