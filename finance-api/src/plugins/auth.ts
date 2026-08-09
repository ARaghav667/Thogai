import fp from 'fastify-plugin'
import fastifyJwt from '@fastify/jwt'
import type { FastifyRequest } from 'fastify'
import { env } from '../config/env.js'

export interface AccessTokenPayload {
  sub: string
  email: string
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest) => Promise<void>
  }

  interface FastifyRequest {
    authUser: AccessTokenPayload
  }
}

export default fp(async (app) => {
  await app.register(fastifyJwt, {
    secret: env.JWT_ACCESS_SECRET,
  })

  app.decorate('authenticate', async (request: FastifyRequest) => {
    await request.jwtVerify<AccessTokenPayload>()
    request.authUser = request.user as AccessTokenPayload
  })
})
