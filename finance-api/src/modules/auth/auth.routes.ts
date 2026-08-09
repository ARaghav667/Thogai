import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import {
  getRefreshCookieName,
  hashPassword,
  issueSession,
  revokeSession,
  rotateSession,
  verifyPassword,
} from './auth.service.js'
import { env } from '../../config/env.js'

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
})

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.post('/signup', async (request, reply) => {
    const parsed = credentialsSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid signup payload' })
    }

    const { email, password } = parsed.data
    const existing = await app.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    })

    if (existing) {
      return reply.code(409).send({ error: 'Email already in use' })
    }

    const passwordHash = await hashPassword(password)
    const user = await app.prisma.user.create({
      data: {
        email: email.toLowerCase(),
        passwordHash,
      },
    })

    const session = await issueSession({
      app,
      reply,
      userId: user.id,
      email: user.email,
    })

    return reply.code(201).send({
      user: {
        id: user.id,
        email: user.email,
      },
      accessToken: session.accessToken,
    })
  })

  app.post('/login', async (request, reply) => {
    const parsed = credentialsSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid login payload' })
    }

    const { email, password } = parsed.data
    const user = await app.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    })

    if (!user) {
      return reply.code(401).send({ error: 'Invalid credentials' })
    }

    const valid = await verifyPassword(user.passwordHash, password)
    if (!valid) {
      return reply.code(401).send({ error: 'Invalid credentials' })
    }

    const session = await issueSession({
      app,
      reply,
      userId: user.id,
      email: user.email,
    })

    return reply.send({
      user: {
        id: user.id,
        email: user.email,
      },
      accessToken: session.accessToken,
    })
  })

  app.post('/refresh', async (request, reply) => {
    const cookieName = getRefreshCookieName()
    const refreshTokenRaw = request.cookies[cookieName]

    if (!refreshTokenRaw) {
      return reply.code(401).send({ error: 'Missing refresh token' })
    }

    const session = await rotateSession({
      app,
      reply,
      refreshTokenRaw,
    })

    if (!session) {
      return reply.code(401).send({ error: 'Invalid refresh token' })
    }

    return reply.send({
      user: {
        id: session.userId,
        email: session.email,
      },
      accessToken: session.accessToken,
    })
  })

  app.post('/logout', async (request, reply) => {
    const cookieName = getRefreshCookieName()
    const refreshTokenRaw = request.cookies[cookieName]

    if (refreshTokenRaw) {
      await revokeSession({
        app,
        refreshTokenRaw,
      })
    }

    reply.clearCookie(cookieName, {
      path: '/',
      httpOnly: true,
      secure: typeof env.COOKIE_SECURE === 'boolean' ? env.COOKIE_SECURE : env.NODE_ENV === 'production',
      sameSite: 'lax',
    })

    return reply.code(204).send()
  })

  app.get('/me', { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = await app.prisma.user.findUnique({
      where: { id: request.authUser.sub },
      select: { id: true, email: true, createdAt: true },
    })

    if (!user) {
      return reply.code(404).send({ error: 'User not found' })
    }

    return reply.send({ user })
  })
}
