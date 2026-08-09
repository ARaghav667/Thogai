import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { app } from './server.js'

describe('Backend health endpoint', () => {
  beforeAll(async () => {
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  it('should return 200 and status ok', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health',
    })
    expect(res.statusCode).toBe(200)
    const json = JSON.parse(res.body)
    expect(json).toEqual({ status: 'ok' })
  })
})
