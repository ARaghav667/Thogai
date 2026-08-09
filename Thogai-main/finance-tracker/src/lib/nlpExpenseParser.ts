const EXPENSE_CATEGORY_KEYWORDS: Record<ExpenseCategory, readonly string[]> = {
  Food: ['food', 'dinner', 'lunch', 'breakfast', 'snack', 'meal', 'restaurant', 'swiggy', 'zomato', 'cafe', 'coffee'],
  Transport: ['transport', 'petrol', 'fuel', 'diesel', 'uber', 'ola', 'taxi', 'bus', 'metro', 'train', 'auto', 'parking'],
  Shopping: ['shopping', 'amazon', 'flipkart', 'myntra', 'store', 'mall', 'purchase'],
  Bills: ['bill', 'electricity', 'water', 'gas', 'internet', 'wifi', 'broadband', 'mobile', 'phone', 'rent', 'utility'],
  Subscriptions: ['subscription', 'netflix', 'spotify', 'prime', 'hotstar', 'youtube premium', 'apple music'],
  Health: ['health', 'medicine', 'hospital', 'doctor', 'clinic', 'pharmacy', 'medical', 'dentist', 'gym'],
  Entertainment: ['movie', 'cinema', 'entertainment', 'game', 'gaming', 'concert', 'party'],
  Household: ['household', 'ironing', 'laundry', 'cleaning', 'maid', 'repair', 'maintenance', 'grocery'],
  Other: [],
}

const INCOME_CATEGORY_KEYWORDS: Record<IncomeCategory, readonly string[]> = {
  Salary: ['salary', 'payroll', 'paycheck', 'stipend'],
  Bonus: ['bonus', 'incentive', 'reward'],
  Profit: ['profit', 'gain', 'pnl', 'returns'],
  Freelance: ['freelance', 'client payment', 'project payment', 'consulting'],
  Investments: ['investment', 'dividend', 'interest', 'capital gain', 'mutual fund'],
  Other: ['cashback', 'refund', 'rebate'],
}

const INCOME_HINTS = [
  'income',
  'salary',
  'bonus',
  'profit',
  'credit',
  'received',
  'earn',
  'earned',
  'cashback',
  'refund',
  'freelance',
  'dividend',
  'interest',
]

const RELATIVE_DATE_TOKENS = ['day after tomorrow', 'tomorrow', 'today'] as const

export type ExpenseCategory =
  | 'Food'
  | 'Transport'
  | 'Shopping'
  | 'Bills'
  | 'Subscriptions'
  | 'Health'
  | 'Entertainment'
  | 'Household'
  | 'Other'

export type IncomeCategory =
  | 'Salary'
  | 'Bonus'
  | 'Profit'
  | 'Freelance'
  | 'Investments'
  | 'Other'

export type ParsedCategory = ExpenseCategory | IncomeCategory
export type ParsedTransactionType = 'income' | 'expense'

export interface ParsedRecurrence {
  cadence: 'weekly' | 'monthly'
  interval: number
  weekday?: number
  nthWeekdayInMonth?: number
  sourceText: string
}

export interface ParsedExpenseInput {
  description: string
  category: ParsedCategory
  type: ParsedTransactionType
  amount: number
  date: string
  time: string | null
  recurrence: ParsedRecurrence | null
  confidence: number
  sourceText: string
}

interface ExtractedDate {
  value: string
  matchedText: string | null
  usedDefault: boolean
}

interface ExtractedTime {
  value: string | null
  matchedText: string | null
}

interface AmountCandidate {
  amount: number
  rawMatch: string
}

export function parseExpenseInput(input: string, now = new Date()): ParsedExpenseInput | null {
  const sourceText = input.trim()
  if (!sourceText) {
    return null
  }

  const normalized = normalizeWhitespace(sourceText)
  const date = extractDate(normalized, now)
  const time = extractTime(normalized)
  const recurrence = extractRecurrence(normalized)

  let entityStripped = normalized
  if (date.matchedText) {
    entityStripped = removeFirstIgnoreCase(entityStripped, date.matchedText)
  }
  if (time.matchedText) {
    entityStripped = removeFirstIgnoreCase(entityStripped, time.matchedText)
  }
  if (recurrence?.sourceText) {
    entityStripped = removeFirstIgnoreCase(entityStripped, recurrence.sourceText)
  }

  const amountCandidate = extractAmount(entityStripped)
  if (!amountCandidate) {
    return null
  }

  let descriptionRaw = removeFirstIgnoreCase(entityStripped, amountCandidate.rawMatch)
  descriptionRaw = cleanupDescription(descriptionRaw)
  const description = descriptionRaw.length > 0 ? descriptionRaw : 'Expense'

  const type = inferType(sourceText, description)
  const category = inferCategory(description, type)
  const confidence = getConfidence({
    category,
    usedDefaultDate: date.usedDefault,
    hasTime: time.value !== null,
  })

  return {
    description,
    category,
    type,
    amount: amountCandidate.amount,
    date: date.value,
    time: time.value,
    recurrence,
    confidence,
    sourceText,
  }
}

function extractRecurrence(text: string): ParsedRecurrence | null {
  const lower = text.toLowerCase()

  const everyNWeeks = lower.match(/\bevery\s+(\d+)\s+weeks?\b/)
  if (everyNWeeks) {
    const interval = Number(everyNWeeks[1])
    if (interval >= 1) {
      return {
        cadence: 'weekly',
        interval,
        sourceText: everyNWeeks[0],
      }
    }
  }

  const biweeklyMatch = lower.match(/\bbiweekly\b|\bevery\s+2\s+weeks\b/)
  if (biweeklyMatch) {
    return {
      cadence: 'weekly',
      interval: 2,
      sourceText: biweeklyMatch[0],
    }
  }

  const ordinalWeekdayMatch = lower.match(/\bevery\s+(\d(?:st|nd|rd|th)?|first|second|third|fourth|fifth|[1-5])\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/)
  if (ordinalWeekdayMatch) {
    const nth = parseOrdinalToNumber(ordinalWeekdayMatch[1])
    const weekday = parseWeekdayToNumber(ordinalWeekdayMatch[2])
    if (nth && weekday !== null) {
      return {
        cadence: 'monthly',
        interval: 1,
        nthWeekdayInMonth: nth,
        weekday,
        sourceText: ordinalWeekdayMatch[0],
      }
    }
  }

  const weeklyWeekdayMatch = lower.match(/\bevery\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/)
  if (weeklyWeekdayMatch) {
    const weekday = parseWeekdayToNumber(weeklyWeekdayMatch[1])
    if (weekday !== null) {
      return {
        cadence: 'weekly',
        interval: 1,
        weekday,
        sourceText: weeklyWeekdayMatch[0],
      }
    }
  }

  const weeklyMatch = lower.match(/\bweekly\b/)
  if (weeklyMatch) {
    return {
      cadence: 'weekly',
      interval: 1,
      sourceText: weeklyMatch[0],
    }
  }

  const monthlyMatch = lower.match(/\bmonthly\b|\bevery\s+month\b/)
  if (monthlyMatch) {
    return {
      cadence: 'monthly',
      interval: 1,
      sourceText: monthlyMatch[0],
    }
  }

  return null
}

function parseWeekdayToNumber(value: string): number | null {
  const day = value.toLowerCase()
  if (day === 'sunday') return 0
  if (day === 'monday') return 1
  if (day === 'tuesday') return 2
  if (day === 'wednesday') return 3
  if (day === 'thursday') return 4
  if (day === 'friday') return 5
  if (day === 'saturday') return 6
  return null
}

function parseOrdinalToNumber(value: string): number | null {
  const normalized = value.toLowerCase()
  if (normalized === '1' || normalized === '1st' || normalized === 'first') return 1
  if (normalized === '2' || normalized === '2nd' || normalized === 'second') return 2
  if (normalized === '3' || normalized === '3rd' || normalized === 'third') return 3
  if (normalized === '4' || normalized === '4th' || normalized === 'fourth') return 4
  if (normalized === '5' || normalized === '5th' || normalized === 'fifth') return 5
  return null
}

function extractDate(text: string, now: Date): ExtractedDate {
  const lower = text.toLowerCase()

  for (const token of RELATIVE_DATE_TOKENS) {
    if (!lower.includes(token)) {
      continue
    }

    const base = startOfLocalDay(now)
    if (token === 'tomorrow') {
      base.setDate(base.getDate() + 1)
    } else if (token === 'day after tomorrow') {
      base.setDate(base.getDate() + 2)
    }

    return {
      value: toIsoDate(base),
      matchedText: token,
      usedDefault: false,
    }
  }

  const isoDateMatch = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/)
  if (isoDateMatch) {
    const parsed = buildIsoDate(Number(isoDateMatch[1]), Number(isoDateMatch[2]), Number(isoDateMatch[3]))
    if (parsed) {
      return {
        value: parsed,
        matchedText: isoDateMatch[0],
        usedDefault: false,
      }
    }
  }

  const slashDateMatch = text.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})\b/)
  if (slashDateMatch) {
    const day = Number(slashDateMatch[1])
    const month = Number(slashDateMatch[2])
    const yearRaw = Number(slashDateMatch[3])
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw
    const parsed = buildIsoDate(year, month, day)

    if (parsed) {
      return {
        value: parsed,
        matchedText: slashDateMatch[0],
        usedDefault: false,
      }
    }
  }

  return {
    value: toIsoDate(now),
    matchedText: null,
    usedDefault: true,
  }
}

function extractTime(text: string): ExtractedTime {
  const amPmMatch = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i)
  if (amPmMatch) {
    const hours12 = Number(amPmMatch[1])
    const minutes = Number(amPmMatch[2] ?? '0')
    const period = amPmMatch[3].toLowerCase()

    if (hours12 >= 1 && hours12 <= 12 && minutes >= 0 && minutes <= 59) {
      let hours24 = hours12 % 12
      if (period === 'pm') {
        hours24 += 12
      }

      return {
        value: `${String(hours24).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
        matchedText: amPmMatch[0],
      }
    }
  }

  const twentyFourHourMatch = text.match(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/)
  if (twentyFourHourMatch) {
    return {
      value: `${String(Number(twentyFourHourMatch[1])).padStart(2, '0')}:${twentyFourHourMatch[2]}`,
      matchedText: twentyFourHourMatch[0],
    }
  }

  return {
    value: null,
    matchedText: null,
  }
}

function extractAmount(text: string): AmountCandidate | null {
  const candidates: AmountCandidate[] = []
  const amountRegex = /\b(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b/gi
  let match: RegExpExecArray | null = amountRegex.exec(text)

  while (match) {
    const amount = Number(match[1].replace(/,/g, ''))
    if (Number.isFinite(amount) && amount > 0) {
      candidates.push({
        amount,
        rawMatch: match[0],
      })
    }
    match = amountRegex.exec(text)
  }

  if (candidates.length === 0) {
    return null
  }

  return candidates.reduce((best, current) => {
    if (!best) {
      return current
    }
    return current.amount > best.amount ? current : best
  }, candidates[0] as AmountCandidate)
}

function inferCategory(description: string, type: ParsedTransactionType): ParsedCategory {
  const lower = description.toLowerCase()

  if (type === 'income') {
    for (const [category, keywords] of Object.entries(INCOME_CATEGORY_KEYWORDS) as Array<[
      IncomeCategory,
      readonly string[],
    ]>) {
      for (const keyword of keywords) {
        if (lower.includes(keyword)) {
          return category
        }
      }
    }

    return 'Other'
  }

  for (const [category, keywords] of Object.entries(EXPENSE_CATEGORY_KEYWORDS) as Array<[
    ExpenseCategory,
    readonly string[],
  ]>) {
    if (category === 'Other') {
      continue
    }

    for (const keyword of keywords) {
      if (lower.includes(keyword)) {
        return category
      }
    }
  }

  return 'Other'
}

function inferType(source: string, description: string): ParsedTransactionType {
  const lower = `${source} ${description}`.toLowerCase()
  return INCOME_HINTS.some((hint) => lower.includes(hint)) ? 'income' : 'expense'
}

function cleanupDescription(text: string): string {
  const withoutConnectors = text
    .replace(/\b(for|on|at|from|to|in|paid|pay|spent)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!withoutConnectors) {
    return ''
  }

  return withoutConnectors.charAt(0).toUpperCase() + withoutConnectors.slice(1)
}

function getConfidence(input: {
  category: ParsedCategory
  usedDefaultDate: boolean
  hasTime: boolean
}): number {
  let score = 0.6

  if (!input.usedDefaultDate) {
    score += 0.1
  }

  if (input.hasTime) {
    score += 0.05
  }

  if (input.category !== 'Other') {
    score += 0.2
  }

  return Math.min(0.98, Number(score.toFixed(2)))
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function removeFirstIgnoreCase(text: string, token: string): string {
  const escaped = escapeRegex(token)
  return normalizeWhitespace(text.replace(new RegExp(escaped, 'i'), ' '))
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function toIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function buildIsoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }

  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }

  return toIsoDate(date)
}
