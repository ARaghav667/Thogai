import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { env } from '../../config/env.js'
import * as financeActions from './financeActions.js'

const chatRequestSchema = z.object({
  message: z.string().min(1),
  state: z.any().optional(),
})

const chatResponseSchema = z.object({
  reply: z.string(),
  action: z.object({
    type: z.enum([
      'LOG_TRANSACTION',
      'SET_BUDGET',
      'CREATE_ACCOUNT',
      'CREATE_WORKSPACE',
      'SWITCH_WORKSPACE',
      'SELECT_ACCOUNT',
      'CREATE_GOAL',
      'CONTRIBUTE_GOAL',
      'NONE',
    ]),
    payload: z.any().optional(),
  }).nullable(),
  confidence: z.number().min(0).max(1),
  followUp: z.string().nullable(),
})

// In-memory conversation history map keyed by user ID
const conversationHistories = new Map<string, { role: 'user' | 'assistant'; content: string }[]>()
// In-memory rolling memory updates keyed by user ID
const userMemories = new Map<string, string>()

export const aiRoutes: FastifyPluginAsync = async (app) => {
  app.post('/chat', { preHandler: [app.authenticate] }, async (request, reply) => {
    const userId = request.authUser.sub
    const parsed = chatRequestSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid chat payload' })
    }

    const { message, state: clientState } = parsed.data

    // 1. Get or create conversation history
    if (!conversationHistories.has(userId)) {
      conversationHistories.set(userId, [])
    }
    const history = conversationHistories.get(userId)!

    // Cap history at last 20 turns
    if (history.length > 20) {
      history.splice(0, history.length - 20)
    }

    // 2. Load user memory
    const userMemory = userMemories.get(userId) || 'User is starting their tracking journey.'

    // 3. Assemble dynamic context bundle from state
    let contextPreamble = `System Date/Time: ${new Date().toISOString()}\nUser Profile: ${request.authUser.email}\nRolling Memory: ${userMemory}\n`
    if (clientState) {
      const activeWs = clientState.workspaces?.find((w: any) => w.id === clientState.activeWorkspaceId) || { name: 'Default' }
      contextPreamble += `Active Workspace: ${activeWs.name}\n`
      contextPreamble += `Accounts: ${JSON.stringify(clientState.accounts || [])}\n`
      contextPreamble += `Budgets: ${JSON.stringify(clientState.budgets || [])}\n`
      contextPreamble += `Goals: ${JSON.stringify(clientState.goals || [])}\n`
      // Limit transactions to last 15 for prompt size efficiency
      contextPreamble += `Recent Transactions (last 15): ${JSON.stringify((clientState.transactions || []).slice(0, 15))}\n`
    }

    let responseJson: any = null

    // 4. Check if we should mock or call Anthropic
    if (env.ANTHROPIC_API_KEY === 'mock-key' || !env.ANTHROPIC_API_KEY) {
      // Mock parsing for testing and dry-run
      const lower = message.toLowerCase()
      if (lower.includes('log') || lower.includes('spent') || lower.includes('expense') || lower.includes('income')) {
        const amtMatch = message.match(/\d+/)
        const amount = amtMatch ? parseInt(amtMatch[0]) : 500
        const isIncome = lower.includes('income')
        responseJson = {
          reply: `Sure, I've logged an ${isIncome ? 'income' : 'expense'} of ₹${amount} for groceries.`,
          action: {
            type: 'LOG_TRANSACTION',
            payload: {
              type: isIncome ? 'income' : 'expense',
              amount: amount * 100, // paise
              category: 'Food',
              date: new Date().toISOString().slice(0, 10),
              note: 'Groceries',
            },
          },
          confidence: 0.9,
          followUp: null,
        }
      } else if (lower.includes('suggest') || lower.includes('stock') || lower.includes('regime') || lower.includes('tax')) {
        responseJson = {
          reply: `I am not a SEBI-registered advisor, so this is for educational purposes. Under presumptive taxation (Section 44ADA), freelancers can declare 50% of gross receipts as income. For stocks, consult a professional.`,
          action: null,
          confidence: 1.0,
          followUp: null,
        }
      } else {
        responseJson = {
          reply: `Vanakkam! I'm your Thogai advisor. How can I help you manage your accounts in ${clientState?.workspaces?.[0]?.name || 'Home'} workspace?`,
          action: null,
          confidence: 1.0,
          followUp: null,
        }
      }
    } else {
      // Real Anthropic API Call
      try {
        const systemPrompt = `You are Thog-AI, the financial assistant inside the Thogai app. You think and respond like an experienced, approachable Indian chartered accountant.
Frame suggestions as general education, never regulated stock-picking advice.
Always respond with ONLY a JSON object, no markdown fences, shaped exactly:
{
  "reply": "string — reply text",
  "action": null | {
    "type": "LOG_TRANSACTION" | "SET_BUDGET" | "CREATE_ACCOUNT" | "CREATE_WORKSPACE" | "SWITCH_WORKSPACE" | "SELECT_ACCOUNT" | "CREATE_GOAL" | "CONTRIBUTE_GOAL" | "NONE",
    "payload": { ...fields matching actions }
  },
  "confidence": 0.0-1.0,
  "followUp": null | "string"
}
Only set "action" when confidence >= 0.7.`

        const messagesPayload = [
          ...history.map(h => ({ role: h.role === 'user' ? 'user' as const : 'assistant' as const, content: h.content })),
          { role: 'user' as const, content: `${contextPreamble}\nUser Message: ${message}` }
        ]

        const apiResponse = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'x-api-key': env.ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            model: 'claude-3-5-sonnet-20241022',
            system: systemPrompt,
            messages: messagesPayload,
            max_tokens: 1024,
          }),
        })

        if (!apiResponse.ok) {
          throw new Error(`Anthropic API error: ${apiResponse.statusText}`)
        }

        const data: any = await apiResponse.json()
        const textContent = data.content?.[0]?.text || ''
        responseJson = JSON.parse(textContent.trim())
      } catch (err) {
        app.log.error(err)
        return reply.code(502).send({ error: 'Failed to communicate with AI model' })
      }
    }

    // 5. Zod Validate the parsed response
    const valid = chatResponseSchema.safeParse(responseJson)
    if (!valid.success) {
      return reply.code(502).send({ error: 'AI model returned invalid JSON structure' })
    }

    const { reply: aiReply, action, confidence } = valid.data

    // 6. If action present and confidence >= 0.7, execute it
    let updatedState = clientState || null
    let executedActionSummary: string | null = null

    if (action && action.type !== 'NONE' && confidence >= 0.7 && clientState) {
      try {
        if (action.type === 'LOG_TRANSACTION') {
          updatedState = financeActions.logTransaction(clientState, action.payload)
          executedActionSummary = `✓ Logged ${action.payload.type} of ${action.payload.amount / 100} — ${action.payload.note}`
        } else if (action.type === 'SET_BUDGET') {
          updatedState = financeActions.setBudget(clientState, action.payload)
          executedActionSummary = `✓ Set budget limit to ${action.payload.limit / 100} for ${action.payload.category}`
        } else if (action.type === 'CREATE_WORKSPACE') {
          updatedState = financeActions.createWorkspace(clientState, action.payload.name)
          executedActionSummary = `✓ Created workspace ${action.payload.name}`
        } else if (action.type === 'SWITCH_WORKSPACE') {
          updatedState = financeActions.switchWorkspace(clientState, action.payload.id)
          executedActionSummary = `✓ Switched workspace`
        } else if (action.type === 'CREATE_ACCOUNT') {
          updatedState = financeActions.createAccount(clientState, action.payload)
          executedActionSummary = `✓ Created account ${action.payload.name}`
        } else if (action.type === 'CREATE_GOAL') {
          updatedState = financeActions.createGoal(clientState, action.payload)
          executedActionSummary = `✓ Created goal ${action.payload.name}`
        } else if (action.type === 'CONTRIBUTE_GOAL') {
          updatedState = financeActions.contributeToGoal(clientState, action.payload.id, action.payload.amount)
          executedActionSummary = `✓ Contributed to goal`
        }
      } catch (mutationErr) {
        app.log.error(mutationErr, 'Failed to execute AI mutation')
      }
    }

    // Save conversation turn
    history.push({ role: 'user', content: message })
    history.push({ role: 'assistant', content: JSON.stringify(valid.data) })

    // 7. Update UserFinanceState on the database if state changed
    if (updatedState) {
      await app.prisma.userFinanceState.upsert({
        where: { userId },
        update: { state: updatedState },
        create: { userId, state: updatedState },
      })
    }

    // Every 10 turns, generate a memory update asynchronously
    if (history.length > 0 && history.length % 10 === 0 && env.ANTHROPIC_API_KEY !== 'mock-key') {
      // Async trigger for memory updating
      (async () => {
        try {
          const apiResponse = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
              'x-api-key': env.ANTHROPIC_API_KEY!,
              'anthropic-version': '2023-06-01',
              'content-type': 'application/json',
            },
            body: JSON.stringify({
              model: 'claude-3-5-sonnet-20241022',
              system: 'You are Thog-AI. Summarize the user preferences, goals, and recurring themes in this conversation history in 1-2 sentences.',
              messages: history.map(h => ({ role: h.role === 'user' ? 'user' as const : 'assistant' as const, content: h.content })),
              max_tokens: 100,
            }),
          })
          if (apiResponse.ok) {
            const data: any = await apiResponse.json()
            const summary = data.content?.[0]?.text || ''
            userMemories.set(userId, summary.trim())
          }
        } catch (e) {
          // ignore memory update failures silently
        }
      })()
    }

    return reply.send({
      reply: aiReply,
      executedAction: executedActionSummary,
      state: updatedState,
    })
  })
}
