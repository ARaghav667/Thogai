import { guessCategory } from './chatbotAgent'

export interface ParsedSMS {
  type: 'income' | 'expense'
  amount: number // in paise
  category: string
  date: string // YYYY-MM-DD
  note: string
  confidence: number // 1.0 if highly confident regex matches, 0.0 if needs AI escalation
}

// Helper to clean and parse amounts with commas
function parseCleanAmount(amtStr: string): number {
  const cleanStr = amtStr.replace(/,/g, '').trim()
  return Math.round(parseFloat(cleanStr) * 100)
}

// Helper to convert date formats like "19-Jun-26" or "19-06-26" to "2026-06-19"
function parseSmsDate(dateStr: string): string {
  const today = new Date().toISOString().slice(0, 10)
  if (!dateStr) return today

  try {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    // Split by common delimiters
    const parts = dateStr.split(/[-/.\s]/)
    if (parts.length < 3) return today

    let day = parseInt(parts[0])
    let monthIndex = -1
    let year = parseInt(parts[2])

    // Handle Month as text vs number
    const secondPart = parts[1].toLowerCase()
    if (isNaN(Number(secondPart))) {
      monthIndex = months.findIndex(m => secondPart.startsWith(m))
    } else {
      monthIndex = parseInt(secondPart) - 1
    }

    if (monthIndex < 0 || monthIndex > 11 || isNaN(day)) return today

    // Year correction (assume 20xx if 2 digits)
    if (year < 100) {
      year = 2000 + year
    }

    const monthStr = (monthIndex + 1).toString().padStart(2, '0')
    const dayStr = day.toString().padStart(2, '0')
    return `${year}-${monthStr}-${dayStr}`
  } catch {
    return today
  }
}

export function parseSMS(text: string): ParsedSMS {
  const lower = text.toLowerCase()
  
  // Standard Defaults
  let type: 'income' | 'expense' = 'expense'
  let amount = 0
  let note = 'UPI Transaction'
  let dateStr = ''
  let confidence = 0.0

  // 1. SBI Regexes
  // Example: Your a/c ...1234 debited by Rs.250.00 on 19-06-26 to VPA merchant@upi
  // Example: Your a/c ...1234 credited by Rs.10,000.00 on 19-06-26 by VPA salary@company
  const sbiDebit = /debited\s+by\s+(?:Rs\.?|INR)?\s*([\d,]+(?:\.\d+)?).*?on\s+([\d-/]+).*?to\s+(?:VPA\s+)?(\S+)/i
  const sbiCredit = /credited\s+by\s+(?:Rs\.?|INR)?\s*([\d,]+(?:\.\d+)?).*?on\s+([\d-/]+).*?by\s+(?:VPA\s+)?(\S+)/i

  // 2. HDFC Regexes
  // Example: Debited: Rs.1,200.00 from a/c ...5678 to VPA merchant@upi on 19-06-26
  // Example: Alert: You've spent Rs.150.00 on Credit Card ...4321 at Merchant on 19-06-26
  const hdfcDebit = /debited:\s*(?:Rs\.?|INR)?\s*([\d,]+(?:\.\d+)?).*?to\s+(?:VPA\s+)?(\S+).*?on\s+([\d-/]+)/i
  const hdfcCard = /(?:spent|spent:?)\s*(?:Rs\.?|INR)?\s*([\d,]+(?:\.\d+)?).*?at\s+(\S+).*?on\s+([\d-/]+)/i

  // 3. ICICI Regexes
  // Example: Dear Customer, your Ac ...7890 debited for INR 450.00 on 19-Jun-26. Info: UPI/Merchant/Ref.
  const iciciDebit = /debited\s+for\s+(?:Rs\.?|INR)?\s*([\d,]+(?:\.\d+)?).*?on\s+([\w-/]+).*?info:\s*(\S+)/i

  let match: RegExpMatchArray | null = null

  if ((match = text.match(sbiDebit))) {
    type = 'expense'
    amount = parseCleanAmount(match[1])
    dateStr = match[2]
    note = match[3]
    confidence = 1.0
  } else if ((match = text.match(sbiCredit))) {
    type = 'income'
    amount = parseCleanAmount(match[1])
    dateStr = match[2]
    note = match[3]
    confidence = 1.0
  } else if ((match = text.match(hdfcDebit))) {
    type = 'expense'
    amount = parseCleanAmount(match[1])
    note = match[2]
    dateStr = match[3]
    confidence = 1.0
  } else if ((match = text.match(hdfcCard))) {
    type = 'expense'
    amount = parseCleanAmount(match[1])
    note = match[2]
    dateStr = match[3]
    confidence = 1.0
  } else if ((match = text.match(iciciDebit))) {
    type = 'expense'
    amount = parseCleanAmount(match[1])
    dateStr = match[2]
    note = match[3]
    confidence = 1.0
  } else {
    // Heuristic Fallback
    // Extract any obvious amount e.g. "Rs. 500" or "INR 500"
    const amountMatch = text.match(/(?:rs\.?|inr|inr\.)\s*([\d,]+(?:\.\d+)?)/i)
    if (amountMatch) {
      amount = parseCleanAmount(amountMatch[1])
      confidence = 0.5 // Parsed amount but not sure of note/structure
    }

    if (lower.includes('credited') || lower.includes('received') || lower.includes('deposited')) {
      type = 'income'
    } else {
      type = 'expense'
    }

    // Try to guess a merchant
    const toMatch = text.match(/(?:to|at|info:)\s*([a-zA-Z0-9.@]+)/i)
    if (toMatch) {
      note = toMatch[1].trim()
    }
  }

  // Clean note
  note = note.replace(/[;,\s]+$/, '').trim()
  // Limit length of note
  if (note.length > 30) {
    note = note.slice(0, 30)
  }

  const category = guessCategory(note) || (type === 'income' ? 'Salary' : 'Other')

  return {
    type,
    amount,
    category,
    date: parseSmsDate(dateStr),
    note: note || 'Bank Transaction',
    confidence,
  }
}
