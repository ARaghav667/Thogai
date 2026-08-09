import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { app } from '../../server.js'

describe('AI chatbot routes', () => {
  let token = ''

  beforeAll(async () => {
    await app.ready()

    // Sign up a test user to get a token
    const signupRes = await app.inject({
      method: 'POST',
      url: '/auth/signup',
      payload: {
        email: `ai.test.${Date.now()}@example.com`,
        password: 'securePassword123',
      },
    })
    expect(signupRes.statusCode).toBe(201)
    const data = JSON.parse(signupRes.body)
    token = data.accessToken
  })

  afterAll(async () => {
    await app.close()
  })

  it('rejects unauthenticated chat requests with 401', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/ai/chat',
      payload: { message: 'hello' },
    })
    expect(res.statusCode).toBe(401)
  })

  it('accepts messages and processes mock logs successfully', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/ai/chat',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      payload: {
        message: 'log expense 350 for lunch groceries',
        state: {
          workspaces: [{ id: 'ws-1', name: 'Home' }],
          activeWorkspaceId: 'ws-1',
          transactions: [],
          budgets: [],
          accounts: [],
          goals: [],
        },
      },
    })

    expect(res.statusCode).toBe(200)
    const json = JSON.parse(res.body)
    expect(json.reply).toContain('logged')
    expect(json.executedAction).toContain('Logged expense of 350')
    expect(json.state.transactions).toHaveLength(1)
    expect(json.state.transactions[0].amount).toBe(35000)
  })

  it('supports presumptive taxation tax disclaimer response', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/ai/chat',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      payload: {
        message: 'what is presumptive tax rate under ADA?',
      },
    })

    expect(res.statusCode).toBe(200)
    const json = JSON.parse(res.body)
    expect(json.reply).toContain('ADA')
    expect(json.reply).toContain('SEBI') // disclaimer
  })
})
