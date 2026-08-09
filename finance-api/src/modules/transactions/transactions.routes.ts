import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'

const createTransactionSchema = z.object({
  workspaceId: z.string().min(1),
  type: z.enum(['income', 'expense']),
  amountMinor: z.number().int().nonnegative(),
  currencyCode: z.string().length(3).default('INR'),
  category: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().min(1),
  recurringTemplateId: z.string().optional(),
})

const updateTransactionSchema = createTransactionSchema.partial()

export const transactionRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', { preHandler: [app.authenticate] }, async (request) => {
    const records = await app.prisma.transaction.findMany({
      where: {
        userId: request.authUser.sub,
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    })

    return {
      transactions: records,
    }
  })

  app.post('/', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = createTransactionSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid transaction payload' })
    }

    const created = await app.prisma.transaction.create({
      data: {
        userId: request.authUser.sub,
        ...parsed.data,
      },
    })

    return reply.code(201).send({ transaction: created })
  })

  app.patch('/:id', { preHandler: [app.authenticate] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).safeParse(request.params)
    if (!params.success) {
      return reply.code(400).send({ error: 'Invalid transaction id' })
    }

    const payload = updateTransactionSchema.safeParse(request.body)
    if (!payload.success || Object.keys(payload.data).length === 0) {
      return reply.code(400).send({ error: 'Invalid update payload' })
    }

    const existing = await app.prisma.transaction.findFirst({
      where: {
        id: params.data.id,
        userId: request.authUser.sub,
      },
    })

    if (!existing) {
      return reply.code(404).send({ error: 'Transaction not found' })
    }

    const updated = await app.prisma.transaction.update({
      where: { id: existing.id },
      data: payload.data,
    })

    return { transaction: updated }
  })

  app.delete('/:id', { preHandler: [app.authenticate] }, async (request, reply) => {
    const params = z.object({ id: z.string().min(1) }).safeParse(request.params)
    if (!params.success) {
      return reply.code(400).send({ error: 'Invalid transaction id' })
    }

    const existing = await app.prisma.transaction.findFirst({
      where: {
        id: params.data.id,
        userId: request.authUser.sub,
      },
      select: { id: true },
    })

    if (!existing) {
      return reply.code(404).send({ error: 'Transaction not found' })
    }

    await app.prisma.transaction.delete({
      where: { id: existing.id },
    })

    return reply.code(204).send()
  })
}
