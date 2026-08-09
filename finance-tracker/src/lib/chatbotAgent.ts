import type { FinanceState, Transaction, Budget, FinancialAccount, Goal, Workspace } from '../types'
import { formatCurrency, getTotals, getBudgetProgress } from './financeMath'

export interface AgentContext {
  intent: 'add_transaction' | 'add_budget' | 'add_account' | 'create_workspace' | 'switch_workspace' | 'switch_account' | 'view_analytics' | 'list_transactions' | 'create_goal' | 'contribute_goal' | 'none';
  slots: Record<string, any>;
  awaitingSlot: string | null;
}

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  Food: ['lunch', 'dinner', 'breakfast', 'coffee', 'starbucks', 'zomato', 'swiggy', 'restaurant', 'groceries', 'milk', 'bread', 'pizza', 'burger', 'tea', 'snacks', 'food', 'cafe', 'eat'],
  Transport: ['uber', 'ola', 'taxi', 'bus', 'train', 'metro', 'petrol', 'fuel', 'diesel', 'parking', 'auto', 'rickshaw', 'flight', 'ticket', 'transport', 'cab', 'travel', 'car'],
  Housing: ['rent', 'electricity', 'water', 'gas', 'internet', 'wifi', 'maintenance', 'repair', 'furniture', 'plumbing', 'housing', 'bills', 'bill'],
  Shopping: ['amazon', 'flipkart', 'myntra', 'clothes', 'shoes', 'electronics', 'gadget', 'gift', 'mall', 'supermarket', 'shopping', 'store'],
  Entertainment: ['netflix', 'spotify', 'movie', 'cinema', 'theatre', 'game', 'gaming', 'concert', 'club', 'bar', 'subscription', 'entertainment'],
  Health: ['hospital', 'doctor', 'medicine', 'pharmacy', 'gym', 'health', 'insurance', 'dental', 'clinic', 'dentist'],
  Salary: ['salary', 'bonus', 'freelance', 'dividend', 'interest', 'refund', 'credit', 'income', 'paycheck'],
  Education: ['fee', 'course', 'book', 'stationery', 'training', 'workshop', 'tuition', 'education', 'school', 'college', 'class'],
  Investment: ['stock', 'crypto', 'mutual fund', 'gold', 'savings', 'deposit', 'investment', 'invest'],
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100_000)}`
}

export function guessCategory(text: string): string | null {
  const lower = text.toLowerCase()
  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    if (keywords.some(k => lower.includes(k))) {
      return category
    }
  }
  return null
}

export function parseAmount(text: string): number | null {
  const match = text.match(/(?:rs\.?|rupees|inr)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|lakh)?/i)
  if (match) {
    let num = parseFloat(match[1])
    const multiplier = match[2]?.toLowerCase()
    if (multiplier === 'k' || multiplier === 'thousand') {
      num *= 1000
    } else if (multiplier === 'lakh') {
      num *= 100_000
    }
    return num
  }
  return null
}

export function detectIntent(text: string): AgentContext['intent'] {
  const lower = text.toLowerCase()
  
  if (lower.includes('goal') || lower.includes('save for') || lower.includes('savings target') || lower.includes('save toward')) {
    if (lower.includes('add') || lower.includes('contribute') || lower.includes('put') || lower.includes('save') && parseAmount(text) !== null) {
      return 'contribute_goal'
    }
    return 'create_goal'
  }
  if (lower.includes('contribute') || (lower.includes('save') && (lower.includes('for my') || lower.includes('for the') || lower.includes('fund')))) {
    return 'contribute_goal'
  }
  if (lower.includes('switch') || lower.includes('select') || lower.includes('change') || lower.includes('go to')) {
    if (lower.includes('account') || lower.includes('card') || lower.includes('bank') || lower.includes('savings')) {
      return 'switch_account'
    }
    return 'switch_workspace'
  }
  if (lower.includes('budget') || lower.includes('limit')) {
    return 'add_budget'
  }
  if (lower.includes('account') || lower.includes('card') || lower.includes('bank') || lower.includes('savings')) {
    return 'add_account'
  }
  if (lower.includes('workspace') || lower.includes('folder')) {
    return 'create_workspace'
  }
  if (lower.includes('stats') || lower.includes('analytics') || lower.includes('report') || lower.includes('how much') || lower.includes('spent') || lower.includes('income') || lower.includes('net') || lower.includes('summary') || lower.includes('total') || lower.includes('budget health')) {
    return 'view_analytics'
  }
  if (lower.includes('list') || lower.includes('show') || lower.includes('transactions') || lower.includes('entries') || lower.includes('logs')) {
    return 'list_transactions'
  }
  if (lower.includes('log') || lower.includes('add') || lower.includes('spent') || lower.includes('expense') || lower.includes('income') || lower.includes('paid') || lower.includes('received') || parseAmount(text) !== null) {
    return 'add_transaction'
  }
  return 'none'
}

function extractSlots(intent: AgentContext['intent'], text: string, state: FinanceState): Record<string, any> {
  const slots: Record<string, any> = {}
  const lower = text.toLowerCase()
  
  if (intent === 'add_transaction') {
    slots.type = (lower.includes('received') || lower.includes('income') || lower.includes('salary') || lower.includes('earned') || lower.includes('refund')) ? 'income' : 'expense'
    slots.amount = parseAmount(text)
    slots.category = guessCategory(text)
    
    // Attempt clean note
    let cleanNote = text
      .replace(/(?:rs\.?|rupees|inr)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|lakh)?/gi, '')
      .replace(/\b(add|log|spent|paid|received|expense|income|for|on|in|rs|rupees|lakh|thousand)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (cleanNote) {
      slots.note = cleanNote.charAt(0).toUpperCase() + cleanNote.slice(1)
    }
  } else if (intent === 'add_budget') {
    slots.category = guessCategory(text)
    slots.limit = parseAmount(text)
    slots.month = new Date().toISOString().slice(0, 7)
  } else if (intent === 'add_account') {
    slots.balance = parseAmount(text)
    if (lower.includes('card') || lower.includes('credit')) {
      slots.type = 'card'
    } else if (lower.includes('savings')) {
      slots.type = 'savings'
    } else if (lower.includes('loan')) {
      slots.type = 'loan'
    } else if (lower.includes('deposit')) {
      slots.type = 'deposit'
    }
    
    let cleanName = text
      .replace(/(?:rs\.?|rupees|inr)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|lakh)?/gi, '')
      .replace(/\b(add|create|new|account|card|savings|loan|deposit|balance|of|with)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (cleanName) {
      slots.name = cleanName.charAt(0).toUpperCase() + cleanName.slice(1)
    }
  } else if (intent === 'create_workspace') {
    let cleanName = text
      .replace(/\b(create|add|new|workspace|folder|named|called)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (cleanName) {
      slots.name = cleanName
    }
  } else if (intent === 'switch_workspace') {
    for (const ws of state.workspaces) {
      if (lower.includes(ws.name.toLowerCase())) {
        slots.name = ws.name
        slots.id = ws.id
        break
      }
    }
    if (!slots.name) {
      const match = text.match(/(?:switch|change|select|go)\s+(?:to\s+)?(?:workspace\s+)?(.*)/i)
      if (match) {
        slots.name = match[1].trim()
      }
    }
  } else if (intent === 'switch_account') {
    for (const acc of state.accounts) {
      if (lower.includes(acc.name.toLowerCase())) {
        slots.name = acc.name
        slots.id = acc.id
        break
      }
    }
    if (!slots.name) {
      const match = text.match(/(?:switch|change|select|go)\s+(?:to\s+)?(?:account\s+)?(.*)/i)
      if (match) {
        slots.name = match[1].trim()
      }
    }
  } else if (intent === 'create_goal') {
    slots.targetAmount = parseAmount(text)
    const emojiMatch = text.match(/[\u{1F300}-\u{1F9FF}]/u)
    if (emojiMatch) {
      slots.emoji = emojiMatch[0]
    }
    let cleanName = text
      .replace(/(?:rs\.?|rupees|inr)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|lakh)?/gi, '')
      .replace(/[\u{1F300}-\u{1F9FF}]/gu, '')
      .replace(/\b(create|add|new|goal|savings|target|for|of|with|emoji)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (cleanName) {
      slots.name = cleanName.charAt(0).toUpperCase() + cleanName.slice(1)
    }
  } else if (intent === 'contribute_goal') {
    slots.amount = parseAmount(text)
    let matchedGoal = null
    for (const g of state.goals) {
      if (lower.includes(g.name.toLowerCase())) {
        matchedGoal = g
        break
      }
    }
    if (matchedGoal) {
      slots.name = matchedGoal.name
      slots.id = matchedGoal.id
    } else {
      let cleanName = text
        .replace(/(?:rs\.?|rupees|inr)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|lakh)?/gi, '')
        .replace(/\b(contribute|add|put|save|to|goal|for|my|fund)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
      if (cleanName) {
        slots.name = cleanName.charAt(0).toUpperCase() + cleanName.slice(1)
      }
    }
  }
  
  return slots
}

export function processAgentTurn(
  message: string,
  state: FinanceState,
  updateState: (s: FinanceState) => void,
  context: AgentContext | null
): { reply: string; nextContext: AgentContext | null } {
  const lowerMsg = message.toLowerCase()

  // Support cancellation
  if (lowerMsg === 'cancel' || lowerMsg === 'reset' || lowerMsg === 'stop') {
    return {
      reply: 'Dialog reset. What can I help you with today? (e.g. log expense, add account, create workspace, show stats)',
      nextContext: null
    }
  }

  let activeContext: AgentContext

  if (context && context.intent !== 'none') {
    activeContext = { ...context }
    
    // Fill the slot we were actively awaiting
    if (activeContext.awaitingSlot) {
      const slot = activeContext.awaitingSlot
      if (slot === 'amount') {
        const amt = parseAmount(message)
        if (amt !== null) {
          activeContext.slots.amount = amt
          activeContext.awaitingSlot = null
        }
      } else if (slot === 'category') {
        const cat = guessCategory(message) || message.trim()
        if (cat) {
          activeContext.slots.category = cat.charAt(0).toUpperCase() + cat.slice(1)
          activeContext.awaitingSlot = null
        }
      } else if (slot === 'note') {
        activeContext.slots.note = message.trim()
        activeContext.awaitingSlot = null
      } else if (slot === 'targetAmount') {
        const amt = parseAmount(message)
        if (amt !== null) {
          activeContext.slots.targetAmount = amt
          activeContext.awaitingSlot = null
        }
      } else if (slot === 'limit') {
        const lim = parseAmount(message)
        if (lim !== null) {
          activeContext.slots.limit = lim
          activeContext.awaitingSlot = null
        }
      } else if (slot === 'name') {
        activeContext.slots.name = message.trim()
        activeContext.awaitingSlot = null
      } else if (slot === 'type') {
        if (lowerMsg.includes('card') || lowerMsg.includes('credit')) {
          activeContext.slots.type = 'card'
        } else if (lowerMsg.includes('savings')) {
          activeContext.slots.type = 'savings'
        } else if (lowerMsg.includes('loan')) {
          activeContext.slots.type = 'loan'
        } else if (lowerMsg.includes('deposit')) {
          activeContext.slots.type = 'deposit'
        } else {
          activeContext.slots.type = 'savings'
        }
        activeContext.awaitingSlot = null
      } else if (slot === 'balance') {
        const bal = parseAmount(message)
        if (bal !== null) {
          activeContext.slots.balance = bal
          activeContext.awaitingSlot = null
        }
      }
    } else {
      // General slot updates from response
      const intentSlots = extractSlots(activeContext.intent, message, state)
      activeContext.slots = { ...activeContext.slots, ...intentSlots }
    }
  } else {
    // Detect new intent
    const detected = detectIntent(message)
    if (detected === 'none') {
      return {
        reply: "I'm not sure what you mean. You can tell me things like:\n* 'Add expense 500 for Food'\n* 'Create a budget of 5000 for Transport'\n* 'Show monthly analytics'\n* 'Create a workspace called Vacation'\n* 'Switch to Home workspace'",
        nextContext: null
      }
    }
    
    activeContext = {
      intent: detected,
      slots: extractSlots(detected, message, state),
      awaitingSlot: null
    }
  }

  // --- Process Dialog State for each Intent ---

  if (activeContext.intent === 'add_transaction') {
    if (activeContext.slots.amount === undefined || activeContext.slots.amount === null) {
      activeContext.awaitingSlot = 'amount'
      return {
        reply: 'How much was the transaction amount?',
        nextContext: activeContext
      }
    }
    
    if (!activeContext.slots.category) {
      activeContext.awaitingSlot = 'category'
      return {
        reply: 'What category is this for? (e.g. Food, Transport, Housing, Shopping, Entertainment, Health, Salary, Investment)',
        nextContext: activeContext
      }
    }

    if (!activeContext.slots.note) {
      activeContext.slots.note = activeContext.slots.category
    }

    // Execute!
    const amtMinor = Math.round(activeContext.slots.amount * 100)
    const newTxn: Transaction = {
      id: createId('txn'),
      workspaceId: state.activeWorkspaceId,
      type: activeContext.slots.type || 'expense',
      amount: amtMinor,
      category: activeContext.slots.category,
      date: new Date().toISOString().slice(0, 10),
      note: activeContext.slots.note
    }

    updateState({
      ...state,
      transactions: [newTxn, ...state.transactions]
    })

    return {
      reply: `✓ Successfully logged ${newTxn.type} of ${formatCurrency(newTxn.amount)} for "${newTxn.note}" in the category "${newTxn.category}".`,
      nextContext: null
    }
  }

  if (activeContext.intent === 'add_budget') {
    if (!activeContext.slots.category) {
      activeContext.awaitingSlot = 'category'
      return {
        reply: 'Which category is this budget limit for? (e.g. Food, Transport, Rent)',
        nextContext: activeContext
      }
    }

    if (activeContext.slots.limit === undefined || activeContext.slots.limit === null) {
      activeContext.awaitingSlot = 'limit'
      return {
        reply: 'What is the maximum limit amount for this budget?',
        nextContext: activeContext
      }
    }

    // Execute!
    const limitMinor = Math.round(activeContext.slots.limit * 100)
    const activeWorkspaceId = state.activeWorkspaceId
    const dup = state.budgets.find(b => b.workspaceId === activeWorkspaceId && b.month === activeContext.slots.month && b.category === activeContext.slots.category)
    
    let nextBudgets: Budget[]
    if (dup) {
      nextBudgets = state.budgets.map(b => b.id === dup.id ? { ...b, limit: limitMinor } : b)
    } else {
      nextBudgets = [
        ...state.budgets,
        {
          id: createId('bgt'),
          workspaceId: activeWorkspaceId,
          month: activeContext.slots.month,
          category: activeContext.slots.category,
          limit: limitMinor
        }
      ]
    }

    updateState({ ...state, budgets: nextBudgets })

    return {
      reply: `✓ Successfully set a monthly budget limit of ${formatCurrency(limitMinor)} for "${activeContext.slots.category}".`,
      nextContext: null
    }
  }

  if (activeContext.intent === 'add_account') {
    if (!activeContext.slots.name) {
      activeContext.awaitingSlot = 'name'
      return {
        reply: 'What is the name of this account? (e.g. HDFC Credit, SBI Savings)',
        nextContext: activeContext
      }
    }

    if (!activeContext.slots.type) {
      activeContext.awaitingSlot = 'type'
      return {
        reply: 'What type of account is this? (savings, card, loan, deposit)',
        nextContext: activeContext
      }
    }

    if (activeContext.slots.balance === undefined || activeContext.slots.balance === null) {
      activeContext.awaitingSlot = 'balance'
      return {
        reply: 'What is the starting balance or limit for this account?',
        nextContext: activeContext
      }
    }

    // Execute!
    const balanceMinor = Math.round(activeContext.slots.balance * 100)
    const newAcc: FinancialAccount = {
      id: createId('acc'),
      name: activeContext.slots.name,
      type: activeContext.slots.type,
      details: {
        bankName: activeContext.slots.name.split(' ')[0],
        lastFour: '',
        interestRate: 0,
        dueDate: '',
        balance: balanceMinor
      }
    }

    updateState({
      ...state,
      accounts: [...state.accounts, newAcc]
    })

    return {
      reply: `✓ Successfully created the financial account "${newAcc.name}" (${newAcc.type.toUpperCase()}) with starting balance ${formatCurrency(balanceMinor)}.`,
      nextContext: null
    }
  }

  if (activeContext.intent === 'create_workspace') {
    if (!activeContext.slots.name) {
      activeContext.awaitingSlot = 'name'
      return {
        reply: 'What is the name of the new workspace folder?',
        nextContext: activeContext
      }
    }

    // Execute!
    const newWs: Workspace = {
      id: createId('ws'),
      name: activeContext.slots.name,
      type: 'other'
    }

    updateState({
      ...state,
      workspaces: [...state.workspaces, newWs],
      activeWorkspaceId: newWs.id // automatically switch to it
    })

    return {
      reply: `✓ Created and switched to the new workspace folder: "${newWs.name}".`,
      nextContext: null
    }
  }

  if (activeContext.intent === 'switch_workspace') {
    if (!activeContext.slots.name) {
      activeContext.awaitingSlot = 'name'
      return {
        reply: 'Which workspace folder would you like to switch to?',
        nextContext: activeContext
      }
    }

    const ws = state.workspaces.find(w => w.name.toLowerCase() === activeContext.slots.name.toLowerCase())
    if (ws) {
      updateState({
        ...state,
        activeWorkspaceId: ws.id
      })
      return {
        reply: `✓ Switched workspace to "${ws.name}".`,
        nextContext: null
      }
    } else {
      return {
        reply: `I couldn't find a workspace folder named "${activeContext.slots.name}". Current folders are:\n${state.workspaces.map(w => `• ${w.name}`).join('\n')}`,
        nextContext: null
      }
    }
  }

  if (activeContext.intent === 'switch_account') {
    if (!activeContext.slots.name) {
      activeContext.awaitingSlot = 'name'
      return {
        reply: 'Which financial account would you like to select?',
        nextContext: activeContext
      }
    }

    const acc = state.accounts.find(a => a.name.toLowerCase() === activeContext.slots.name.toLowerCase())
    if (acc) {
      // In Thogai, selecting an account is handled by selectedAccountId state in the UI. 
      // We will switch workspace or trigger a success message for mock selector.
      // We return context or instructions. Since selectedAccountId is a direct view state in App.tsx, 
      // we can return a directive so that App.tsx knows to switch selectedAccountId!
      return {
        reply: `✓ Selected the account "${acc.name}".`,
        nextContext: {
          intent: 'switch_account',
          slots: { id: acc.id, name: acc.name },
          awaitingSlot: null
        }
      }
    } else {
      return {
        reply: `I couldn't find an account named "${activeContext.slots.name}". Active accounts are:\n${state.accounts.map(a => `• ${a.name}`).join('\n')}`,
        nextContext: null
      }
    }
  }

  if (activeContext.intent === 'view_analytics') {
    const currentMonth = new Date().toISOString().slice(0, 7)
    const workspaceTransactions = state.transactions.filter(t => t.workspaceId === state.activeWorkspaceId)
    const monthTransactions = workspaceTransactions.filter(t => t.date.slice(0, 7) === currentMonth)
    const totals = getTotals(monthTransactions)
    
    // Budgets progress
    const activeBudgets = state.budgets.filter(b => b.workspaceId === state.activeWorkspaceId && b.month === currentMonth)
    const budgetProgress = getBudgetProgress(activeBudgets, workspaceTransactions, currentMonth)
    
    let budgetText = ''
    if (budgetProgress.length > 0) {
      budgetText = '\n\n🎯 Budget Health:' + budgetProgress.map(bp => `\n• ${bp.category}: ${formatCurrency(bp.spent)} spent of ${formatCurrency(bp.limit)} (${Math.round(bp.percentUsed)}% used) ${bp.isOver ? '⚠️ OVER LIMIT!' : '✓'}`).join('')
    }

    const activeWorkspace = state.workspaces.find(w => w.id === state.activeWorkspaceId) || state.workspaces[0]

    return {
      reply: `📊 **Monthly Summary for ${activeWorkspace.name}** (${currentMonth}):\n` +
             `* **Total Income**: ${formatCurrency(totals.income)}\n` +
             `* **Total Expenses**: ${formatCurrency(totals.expense)}\n` +
             `* **Net Flow**: ${formatCurrency(totals.net)}${budgetText}`,
      nextContext: null
    }
  }

  if (activeContext.intent === 'list_transactions') {
    const workspaceTransactions = state.transactions.filter(t => t.workspaceId === state.activeWorkspaceId)
    const recent = workspaceTransactions.slice(0, 5)
    
    if (recent.length === 0) {
      return {
        reply: 'There are no transactions logged in your active workspace yet.',
        nextContext: null
      }
    }

    const listText = recent.map(t => `• [${t.date}] ${t.type.toUpperCase()}: ${formatCurrency(t.amount)} for "${t.note}" (${t.category})`).join('\n')
    return {
      reply: `📝 **Recent transactions in your workspace:**\n${listText}`,
      nextContext: null
    }
  }

  if (activeContext.intent === 'create_goal') {
    if (!activeContext.slots.name) {
      activeContext.awaitingSlot = 'name'
      return {
        reply: 'What is the name of the savings goal? (e.g. New Phone, Vacation)',
        nextContext: activeContext
      }
    }

    if (activeContext.slots.targetAmount === undefined || activeContext.slots.targetAmount === null) {
      activeContext.awaitingSlot = 'targetAmount'
      return {
        reply: `What is the target savings amount for "${activeContext.slots.name}"?`,
        nextContext: activeContext
      }
    }

    const targetPaise = Math.round(activeContext.slots.targetAmount * 100)
    const newGoal: Goal = {
      id: createId('goal'),
      workspaceId: state.activeWorkspaceId,
      name: activeContext.slots.name,
      targetAmount: targetPaise,
      savedAmount: 0,
      emoji: activeContext.slots.emoji || '🎯'
    }

    updateState({
      ...state,
      goals: [...state.goals, newGoal]
    })

    return {
      reply: `✓ Successfully created savings goal "${newGoal.name}" with a target of ${formatCurrency(newGoal.targetAmount)} ${newGoal.emoji}.`,
      nextContext: null
    }
  }

  if (activeContext.intent === 'contribute_goal') {
    if (activeContext.slots.amount === undefined || activeContext.slots.amount === null) {
      activeContext.awaitingSlot = 'amount'
      return {
        reply: 'How much would you like to contribute to the goal?',
        nextContext: activeContext
      }
    }

    let goal = state.goals.find(g => g.id === activeContext.slots.id)
    if (!goal && activeContext.slots.name) {
      goal = state.goals.find(g => g.name.toLowerCase() === activeContext.slots.name.toLowerCase())
    }

    if (!goal) {
      if (state.goals.length === 0) {
        return {
          reply: "You don't have any savings goals set up yet. Would you like to create one first?",
          nextContext: null
        }
      }
      activeContext.awaitingSlot = 'name'
      return {
        reply: `Which goal would you like to save toward?\nActive goals:\n${state.goals.map(g => `• ${g.name}`).join('\n')}`,
        nextContext: activeContext
      }
    }

    const contributePaise = Math.round(activeContext.slots.amount * 100)
    const updatedGoals = state.goals.map(g => g.id === goal.id ? { ...g, savedAmount: g.savedAmount + contributePaise } : g)

    const newTxn: Transaction = {
      id: createId('txn'),
      workspaceId: state.activeWorkspaceId,
      type: 'expense',
      amount: contributePaise,
      category: 'Investment',
      date: new Date().toISOString().slice(0, 10),
      note: `Contributed to goal: ${goal.name}`,
      source: 'ai_chat'
    }

    updateState({
      ...state,
      goals: updatedGoals,
      transactions: [newTxn, ...state.transactions]
    })

    return {
      reply: `✓ Successfully contributed ${formatCurrency(contributePaise)} to "${goal.name}". New progress: ${formatCurrency(goal.savedAmount + contributePaise)} / ${formatCurrency(goal.targetAmount)}.`,
      nextContext: null
    }
  }

  return {
    reply: "I'm here to help. What would you like me to do? (e.g. log transaction, create budget, view stats)",
    nextContext: null
  }
}
