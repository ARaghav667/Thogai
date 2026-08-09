import crypto from 'node:crypto'
import argon2 from 'argon2'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { env } from '../../config/env.js'

const REFRESH_COOKIE = 'thogai_rt'

function getCookieSecureFlag(): boolean {
  if (typeof env.COOKIE_SECURE === 'boolean') {
    return env.COOKIE_SECURE
  }

  return env.NODE_ENV === 'production'
}

export function getRefreshCookieName(): string {
  return REFRESH_COOKIE
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
  })
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  return argon2.verify(hash, password)
}

export function hashRefreshToken(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

export function createOpaqueRefreshToken(): string {
  return crypto.randomBytes(48).toString('hex')
}

export function addDays(base: Date, days: number): Date {
  const next = new Date(base)
  next.setDate(next.getDate() + days)
  return next
}

export async function issueSession(input: {
  app: FastifyInstance
  reply: FastifyReply
  userId: string
  email: string
}): Promise<{ accessToken: string }> {
  const accessToken = await input.reply.jwtSign(
    { email: input.email },
    {
      sign: {
        sub: input.userId,
        expiresIn: '15m',
      },
    },
  )

  const refreshToken = createOpaqueRefreshToken()
  const refreshTokenHash = hashRefreshToken(refreshToken)
  const expiresAt = addDays(new Date(), env.REFRESH_TOKEN_DAYS)

  await input.app.prisma.refreshToken.create({
    data: {
      userId: input.userId,
      tokenHash: refreshTokenHash,
      expiresAt,
    },
  })

  input.reply.setCookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: getCookieSecureFlag(),
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  })

  return { accessToken }
}

export async function rotateSession(input: {
  app: FastifyInstance
  reply: FastifyReply
  refreshTokenRaw: string
}): Promise<{ accessToken: string; userId: string; email: string } | null> {
  const currentHash = hashRefreshToken(input.refreshTokenRaw)
  const stored = await input.app.prisma.refreshToken.findFirst({
    where: {
      tokenHash: currentHash,
      revokedAt: null,
      expiresAt: {
        gt: new Date(),
      },
    },
    include: {
      user: true,
    },
  })

  if (!stored) {
    return null
  }

  const nextRaw = createOpaqueRefreshToken()
  const nextHash = hashRefreshToken(nextRaw)
  const nextExpiry = addDays(new Date(), env.REFRESH_TOKEN_DAYS)

  const replacement = await input.app.prisma.refreshToken.create({
    data: {
      userId: stored.userId,
      tokenHash: nextHash,
      expiresAt: nextExpiry,
    },
  })

  await input.app.prisma.refreshToken.update({
    where: { id: stored.id },
    data: {
      revokedAt: new Date(),
      replacedBy: replacement.id,
    },
  })

  input.reply.setCookie(REFRESH_COOKIE, nextRaw, {
    httpOnly: true,
    secure: getCookieSecureFlag(),
    sameSite: 'lax',
    path: '/',
    expires: nextExpiry,
  })

  const accessToken = await input.reply.jwtSign(
    { email: stored.user.email },
    {
      sign: {
        sub: stored.userId,
        expiresIn: '15m',
      },
    },
  )

  return {
    accessToken,
    userId: stored.userId,
    email: stored.user.email,
  }
}

export async function revokeSession(input: {
  app: FastifyInstance
  refreshTokenRaw: string
}): Promise<void> {
  const tokenHash = hashRefreshToken(input.refreshTokenRaw)

  await input.app.prisma.refreshToken.updateMany({
    where: {
      tokenHash,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  })
}
