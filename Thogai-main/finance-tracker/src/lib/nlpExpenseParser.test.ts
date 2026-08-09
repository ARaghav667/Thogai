import { describe, expect, it } from 'vitest'
import { parseExpenseInput } from './nlpExpenseParser'

const FIXED_NOW = new Date(2026, 2, 6, 10, 0, 0)

describe('parseExpenseInput', () => {
  it('parses relative date with amount and household category', () => {
    const parsed = parseExpenseInput('Ironing 100 tomorrow', FIXED_NOW)

    expect(parsed).toEqual(
      expect.objectContaining({
        description: 'Ironing',
        category: 'Household',
        type: 'expense',
        amount: 100,
        date: '2026-03-07',
        time: null,
        recurrence: null,
      }),
    )
  })

  it('parses today correctly for transport entries', () => {
    const parsed = parseExpenseInput('Petrol 2000 today', FIXED_NOW)

    expect(parsed).toEqual(
      expect.objectContaining({
        description: 'Petrol',
        category: 'Transport',
        type: 'expense',
        amount: 2000,
        date: '2026-03-06',
        time: null,
        recurrence: null,
      }),
    )
  })

  it('parses time and category for dinner', () => {
    const parsed = parseExpenseInput('Dinner 450 at 9pm', FIXED_NOW)

    expect(parsed).toEqual(
      expect.objectContaining({
        description: 'Dinner',
        category: 'Food',
        type: 'expense',
        amount: 450,
        date: '2026-03-06',
        time: '21:00',
        recurrence: null,
      }),
    )
  })

  it('parses subscription without explicit date', () => {
    const parsed = parseExpenseInput('Netflix subscription 499', FIXED_NOW)

    expect(parsed).toEqual(
      expect.objectContaining({
        description: 'Netflix subscription',
        category: 'Subscriptions',
        type: 'expense',
        amount: 499,
        date: '2026-03-06',
        time: null,
        recurrence: null,
      }),
    )
  })

  it('supports rupee-prefixed amounts and explicit ISO date', () => {
    const parsed = parseExpenseInput('Paid electricity bill Rs 1,250 on 2026-03-09', FIXED_NOW)

    expect(parsed).toEqual(
      expect.objectContaining({
        category: 'Bills',
        type: 'expense',
        amount: 1250,
        date: '2026-03-09',
      }),
    )
  })

  it('detects income with bonus and tomorrow date', () => {
    const parsed = parseExpenseInput('Bonus 2500 tomorrow', FIXED_NOW)

    expect(parsed).toEqual(
      expect.objectContaining({
        description: 'Bonus',
        category: 'Bonus',
        type: 'income',
        amount: 2500,
        date: '2026-03-07',
      }),
    )
  })

  it('detects income with profit keyword', () => {
    const parsed = parseExpenseInput('Profit 12000', FIXED_NOW)

    expect(parsed).toEqual(
      expect.objectContaining({
        category: 'Profit',
        type: 'income',
      }),
    )
  })

  it('returns null when amount is missing', () => {
    const parsed = parseExpenseInput('Lunch tomorrow', FIXED_NOW)
    expect(parsed).toBeNull()
  })

  it('parses monthly recurrence and strips token from description', () => {
    const parsed = parseExpenseInput('Amazon Prime monthly 500', FIXED_NOW)

    expect(parsed).toEqual(
      expect.objectContaining({
        description: 'Amazon Prime',
        amount: 500,
        recurrence: expect.objectContaining({
          cadence: 'monthly',
          interval: 1,
        }),
      }),
    )
  })

  it('parses biweekly recurrence', () => {
    const parsed = parseExpenseInput('Gym biweekly 800', FIXED_NOW)

    expect(parsed).toEqual(
      expect.objectContaining({
        recurrence: expect.objectContaining({
          cadence: 'weekly',
          interval: 2,
        }),
      }),
    )
  })

  it('parses monthly nth weekday expression', () => {
    const parsed = parseExpenseInput('Mutual fund every 3 tuesday 5000', FIXED_NOW)

    expect(parsed).toEqual(
      expect.objectContaining({
        recurrence: expect.objectContaining({
          cadence: 'monthly',
          nthWeekdayInMonth: 3,
          weekday: 2,
        }),
      }),
    )
  })
})
