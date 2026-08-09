import dotenv from 'dotenv'
import { z } from 'zod'

dotenv.config()

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173,http://localhost:5174'),
  JWT_ACCESS_SECRET: z.string().min(32),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().positive().default(30),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  COOKIE_SECURE: z.coerce.boolean().optional(),
  ANTHROPIC_API_KEY: z.string().default('mock-key'),
})

const parsed = schema.safeParse(process.env)

if (!parsed.success) {
  throw new Error(`Invalid environment configuration: ${parsed.error.message}`)
}

export const env = parsed.data
