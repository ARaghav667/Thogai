import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'

const stateEnvelopeSchema = z.object({
  state: z.unknown(),
})

const importEnvelopeSchema = z.object({
  state: z.unknown(),
  overwrite: z.boolean().default(false),
})

export const financeRoutes: FastifyPluginAsync = async (app) => {
  app.get('/snapshot', { preHandler: [app.authenticate] }, async (request) => {
    const row = await app.prisma.userFinanceState.findUnique({
      where: { userId: request.authUser.sub },
      select: { state: true, updatedAt: true },
    })

    return {
      state: row?.state ?? null,
      updatedAt: row?.updatedAt ?? null,
    }
  })

  app.put('/snapshot', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = stateEnvelopeSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid snapshot payload' })
    }

    const saved = await app.prisma.userFinanceState.upsert({
      where: { userId: request.authUser.sub },
      update: { state: parsed.data.state as Prisma.InputJsonValue },
      create: {
        userId: request.authUser.sub,
        state: parsed.data.state as Prisma.InputJsonValue,
      },
      select: { updatedAt: true },
    })

    return {
      ok: true,
      updatedAt: saved.updatedAt,
    }
  })

  app.post('/snapshot/import', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = importEnvelopeSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid import payload' })
    }

    const existing = await app.prisma.userFinanceState.findUnique({
      where: { userId: request.authUser.sub },
      select: { id: true },
    })

    if (existing && !parsed.data.overwrite) {
      return reply.code(409).send({ error: 'Snapshot already exists. Pass overwrite=true to replace.' })
    }

    const saved = await app.prisma.userFinanceState.upsert({
      where: { userId: request.authUser.sub },
      update: { state: parsed.data.state as Prisma.InputJsonValue },
      create: {
        userId: request.authUser.sub,
        state: parsed.data.state as Prisma.InputJsonValue,
      },
      select: { updatedAt: true },
    })

    return {
      ok: true,
      updatedAt: saved.updatedAt,
    }
  })

  // --- WhatsApp Sync & Verification Services ---

  // In-memory queue of pending OTPs to be polled by the WhatsApp bot
  const pendingOtps = new Map<string, string>()

  const whatsappLinkSchema = z.object({
    phone: z.string().min(5),
  })

  const whatsappVerifySchema = z.object({
    code: z.string().min(6),
  })

  const whatsappMessageSchema = z.object({
    phone: z.string().min(5),
    message: z.string().min(1),
  })

  // Link number
  app.post('/whatsapp/link', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = whatsappLinkSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid phone number' })
    }

    const { phone } = parsed.data
    const normalized = phone.replace(/\D/g, '')

    // Generate random 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString()

    await app.prisma.user.update({
      where: { id: request.authUser.sub },
      data: {
        whatsappNumber: normalized,
        whatsappVerified: false,
        whatsappOtp: otp,
      },
    })

    // Queue the OTP to be sent via WhatsApp bot
    pendingOtps.set(normalized, otp)

    return { ok: true, pending: true }
  })

  // Verify number
  app.post('/whatsapp/verify', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = whatsappVerifySchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid verification code' })
    }

    const { code } = parsed.data
    const user = await app.prisma.user.findUnique({
      where: { id: request.authUser.sub },
    })

    if (!user || user.whatsappOtp !== code) {
      return reply.code(400).send({ error: 'Invalid verification code' })
    }

    await app.prisma.user.update({
      where: { id: request.authUser.sub },
      data: {
        whatsappVerified: true,
        whatsappOtp: null,
      },
    })

    return { ok: true, phone: user.whatsappNumber }
  })

  // Unlink number
  app.post('/whatsapp/unlink', { preHandler: [app.authenticate] }, async (request) => {
    await app.prisma.user.update({
      where: { id: request.authUser.sub },
      data: {
        whatsappNumber: null,
        whatsappVerified: false,
        whatsappOtp: null,
      },
    })

    return { ok: true }
  })

  // Status
  app.get('/whatsapp/status', { preHandler: [app.authenticate] }, async (request) => {
    const user = await app.prisma.user.findUnique({
      where: { id: request.authUser.sub },
      select: { whatsappNumber: true, whatsappVerified: true },
    })

    return {
      phone: user?.whatsappNumber ?? null,
      verified: user?.whatsappVerified ?? false,
    }
  })

  // Bot poll pending OTPs
  app.get('/whatsapp/poll', async () => {
    const list = Array.from(pendingOtps.entries()).map(([phone, otp]) => ({ phone, otp }))
    pendingOtps.clear() // ack
    return { pending: list }
  })

  // Bot incoming message (routes through AI pipeline)
  app.post('/whatsapp/message', async (request, reply) => {
    const parsed = whatsappMessageSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid message payload' })
    }

    const { phone, message } = parsed.data
    const normalized = phone.replace(/\D/g, '')

    const user = await app.prisma.user.findFirst({
      where: { whatsappNumber: normalized, whatsappVerified: true },
    })

    if (!user) {
      return { reply: '❌ Please link your phone number in Thogai Settings first.' }
    }

    const stateRow = await app.prisma.userFinanceState.findUnique({
      where: { userId: user.id },
    })

    const clientState = stateRow?.state as any
    if (!clientState) {
      return { reply: '❌ No active wallet found. Please open Thogai web app first.' }
    }

    let replyText = ''
    let executedActionSummary: string | null = null
    let updatedState = clientState
    let newTxnPayload: any = null

    const lower = message.toLowerCase()
    if (lower.startsWith('add ') || lower.includes('spent') || lower.includes('expense') || lower.includes('income')) {
      const amtMatch = message.match(/\d+/)
      const amount = amtMatch ? parseInt(amtMatch[0]) : 500
      const isIncome = lower.includes('income')
      const note = message.replace(/add/i, '').replace(/\d+/g, '').trim() || 'WhatsApp Log'

      newTxnPayload = {
        type: isIncome ? 'income' : 'expense',
        amount: amount * 100, // paise
        category: isIncome ? 'Salary' : 'Other',
        date: new Date().toISOString().slice(0, 10),
        note: note,
      }

      try {
        const { logTransaction } = await import('../ai/financeActions.js')
        updatedState = logTransaction(clientState, newTxnPayload)
        executedActionSummary = `✓ Logged ${newTxnPayload.type} of ₹${amount} — ${newTxnPayload.note}`
        replyText = `Successfully logged transaction of ₹${amount} for "${newTxnPayload.note}".`
      } catch (err) {
        replyText = `Failed to record transaction.`
      }
    } else {
      replyText = `Hello! I received your message: "${message}". You can type "add Coffee 50" to log a transaction.`
    }

    if (updatedState !== clientState) {
      await app.prisma.userFinanceState.update({
        where: { userId: user.id },
        data: { state: updatedState },
      })
    }

    return {
      reply: replyText,
      executedAction: executedActionSummary,
      transaction: newTxnPayload,
    }
  })
}
