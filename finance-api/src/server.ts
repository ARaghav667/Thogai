import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import { env } from './config/env.js'
import prismaPlugin from './plugins/prisma.js'
import authPlugin from './plugins/auth.js'
import { authRoutes } from './modules/auth/auth.routes.js'
import { financeRoutes } from './modules/finance/finance.routes.js'
import { transactionRoutes } from './modules/transactions/transactions.routes.js'
import { aiRoutes } from './modules/ai/ai.routes.js'

export const app = Fastify({ logger: true })

const allowedOrigins = env.CORS_ORIGIN.split(',').map((item) => item.trim()).filter(Boolean)

await app.register(cors, {
  origin: (origin, callback) => {
    if (!origin) {
      callback(null, true)
      return
    }

    callback(null, allowedOrigins.includes(origin))
  },
  credentials: true,
})

await app.register(cookie)
await app.register(prismaPlugin)
await app.register(authPlugin)

app.get('/health', async () => ({ status: 'ok' }))

await app.register(authRoutes, { prefix: '/auth' })
await app.register(financeRoutes, { prefix: '/finance' })
await app.register(transactionRoutes, { prefix: '/transactions' })
await app.register(aiRoutes, { prefix: '/ai' })

app.setErrorHandler((error, _request, reply) => {
  app.log.error(error)
  reply.code(500).send({ error: 'Internal server error' })
})

const shutdownSignals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM']

for (const signal of shutdownSignals) {
  process.on(signal, async () => {
    app.log.info({ signal }, 'Shutting down server')
    await app.close()
    process.exit(0)
  })
}

if (process.env.NODE_ENV !== 'test') {
  await app.listen({
    host: '0.0.0.0',
    port: env.PORT,
  })
}
