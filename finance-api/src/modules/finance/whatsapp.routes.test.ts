import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { app } from '../../server.js'

describe('WhatsApp integration routes', () => {
  let token = ''
  const testPhone = '919876543210'

  beforeAll(async () => {
    await app.ready()

    // Sign up a test user
    const signupRes = await app.inject({
      method: 'POST',
      url: '/auth/signup',
      payload: {
        email: `wa.test.${Date.now()}@example.com`,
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

  it('initially shows unlinked status', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/finance/whatsapp/status',
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.statusCode).toBe(200)
    const json = JSON.parse(res.body)
    expect(json.phone).toBeNull()
    expect(json.verified).toBe(false)
  })

  it('initiates link successfully and generates OTP', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/finance/whatsapp/link',
      headers: { Authorization: `Bearer ${token}` },
      payload: { phone: testPhone },
    })
    expect(res.statusCode).toBe(200)
    const json = JSON.parse(res.body)
    expect(json.ok).toBe(true)
    expect(json.pending).toBe(true)
  })

  it('polls the pending OTP', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/finance/whatsapp/poll',
    })
    expect(res.statusCode).toBe(200)
    const json = JSON.parse(res.body)
    expect(json.pending).toHaveLength(1)
    expect(json.pending[0].phone).toBe(testPhone)
    expect(json.pending[0].otp).toBeDefined()

    // Verify code
    const otp = json.pending[0].otp

    // Confirm verification code
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/finance/whatsapp/verify',
      headers: { Authorization: `Bearer ${token}` },
      payload: { code: otp },
    })
    expect(verifyRes.statusCode).toBe(200)
    const verifyJson = JSON.parse(verifyRes.body)
    expect(verifyJson.ok).toBe(true)
    expect(verifyJson.phone).toBe(testPhone)
  })

  it('shows verified status after successful linking', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/finance/whatsapp/status',
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.statusCode).toBe(200)
    const json = JSON.parse(res.body)
    expect(json.phone).toBe(testPhone)
    expect(json.verified).toBe(true)
  })

  it('rejects duplicate or invalid messages from unlinked phone numbers', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/finance/whatsapp/message',
      payload: { phone: '910000000000', message: 'add Lunch 120' },
    })
    expect(res.statusCode).toBe(200)
    const json = JSON.parse(res.body)
    expect(json.reply).toContain('Settings')
  })

  it('unlinks the number successfully', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/finance/whatsapp/unlink',
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(res.statusCode).toBe(200)

    const statusRes = await app.inject({
      method: 'GET',
      url: '/finance/whatsapp/status',
      headers: { Authorization: `Bearer ${token}` },
    })
    const json = JSON.parse(statusRes.body)
    expect(json.phone).toBeNull()
    expect(json.verified).toBe(false)
  })
})
