import { describe, expect, it, vi } from 'vitest'
import { processAgentTurn, detectIntent, parseAmount, guessCategory, type AgentContext } from './chatbotAgent'
import type { FinanceState } from '../types'

const mockState: FinanceState = {
  version: 1,
  workspaces: [
    { id: 'ws-1', name: 'Home', type: 'home' },
    { id: 'ws-2', name: 'Office', type: 'other' }
  ],
  activeWorkspaceId: 'ws-1',
  accounts: [
    { id: 'acc-1', name: 'HDFC Bank', type: 'savings', details: { bankName: 'HDFC', balance: 100000 } }
  ],
  transactions: [],
  budgets: [],
  goals: [],
  categories: ['Food', 'Transport', 'Housing', 'Shopping']
}

describe('chatbotAgent NLP Helpers', () => {
  it('parses amounts correctly', () => {
    expect(parseAmount('spent Rs. 500 on coffee')).toBe(500)
    expect(parseAmount('received 1.5k')).toBe(1500)
    expect(parseAmount('rupees 350')).toBe(350)
  })

  it('guesses categories correctly', () => {
    expect(guessCategory('had a tasty lunch')).toBe('Food')
    expect(guessCategory('booked a cab ride')).toBe('Transport')
    expect(guessCategory('electricity bill paid')).toBe('Housing')
  })

  it('detects intents correctly', () => {
    expect(detectIntent('log expense 500 for lunch')).toBe('add_transaction')
    expect(detectIntent('create workspace vacation')).toBe('create_workspace')
    expect(detectIntent('set a budget of 4000 for food')).toBe('add_budget')
    expect(detectIntent('switch to Office')).toBe('switch_workspace')
  })
})

describe('chatbotAgent Dialog Flow', () => {
  it('logs transaction directly when all slots are provided', () => {
    const updateState = vi.fn()
    const { reply, nextContext } = processAgentTurn(
      'log expense 250 for Starbucks Coffee',
      mockState,
      updateState,
      null
    )

    expect(nextContext).toBeNull()
    expect(reply).toContain('Successfully logged expense')
    expect(reply).toContain('Food')
    expect(updateState).toHaveBeenCalled()
  })

  it('asks for amount when transaction amount is missing', () => {
    const updateState = vi.fn()
    const { reply, nextContext } = processAgentTurn(
      'log expense for groceries',
      mockState,
      updateState,
      null
    )

    expect(nextContext).not.toBeNull()
    expect(nextContext?.intent).toBe('add_transaction')
    expect(nextContext?.awaitingSlot).toBe('amount')
    expect(reply).toContain('amount')
    expect(updateState).not.toHaveBeenCalled()

    // Second turn: fill the amount
    const turn2 = processAgentTurn(
      'Rs 300',
      mockState,
      updateState,
      nextContext
    )
    expect(turn2.nextContext).toBeNull()
    expect(turn2.reply.toLowerCase()).toContain('groceries')
    expect(updateState).toHaveBeenCalled()
  })

  it('resets dialog context when user cancels', () => {
    const context: AgentContext = {
      intent: 'add_transaction',
      slots: { type: 'expense' },
      awaitingSlot: 'amount'
    }
    const updateState = vi.fn()
    const { reply, nextContext } = processAgentTurn(
      'cancel',
      mockState,
      updateState,
      context
    )
    expect(nextContext).toBeNull()
    expect(reply).toContain('reset')
  })

  it('creates a goal and contributes to it via chatbot dialogue', () => {
    const updateState = vi.fn()
    
    // Test goal creation intent detection
    expect(detectIntent('create savings goal for laptop')).toBe('create_goal')
    
    // Create goal
    const res1 = processAgentTurn(
      'create savings goal for Laptop with target of 50000 💻',
      mockState,
      updateState,
      null
    )
    expect(res1.nextContext).toBeNull()
    expect(res1.reply).toContain('Laptop')
    expect(res1.reply).toContain('💻') // emoji matches
    expect(updateState).toHaveBeenCalled()

    // Test goal contribution intent detection
    expect(detectIntent('save 5000 for my laptop fund')).toBe('contribute_goal')

    // Contribute to goal
    const stateWithGoal: FinanceState = {
      ...mockState,
      goals: [{ id: 'goal-1', workspaceId: 'ws-1', name: 'Laptop', targetAmount: 5000000, savedAmount: 0, emoji: '💻' }]
    }
    const res2 = processAgentTurn(
      'save 5000 for my laptop fund',
      stateWithGoal,
      updateState,
      null
    )
    expect(res2.nextContext).toBeNull()
    expect(res2.reply).toContain('Successfully contributed')
    expect(updateState).toHaveBeenCalled()
  })
})
