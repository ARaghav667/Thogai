import { describe, expect, it } from 'vitest'
import { parseSMS } from './smsParser'

describe('smsParser regex extraction', () => {
  it('parses SBI debited SMS correctly', () => {
    const sms = 'Your a/c ...1234 debited by Rs.250.00 on 19-06-26 to VPA swiggy@upi'
    const result = parseSMS(sms)
    expect(result.type).toBe('expense')
    expect(result.amount).toBe(25000)
    expect(result.date).toBe('2026-06-19')
    expect(result.note).toBe('swiggy@upi')
    expect(result.confidence).toBe(1.0)
    expect(result.category).toBe('Food')
  })

  it('parses SBI credited SMS correctly', () => {
    const sms = 'Your a/c ...1234 credited by Rs.75,000.00 on 10-05-26 by VPA company@sbi'
    const result = parseSMS(sms)
    expect(result.type).toBe('income')
    expect(result.amount).toBe(7500000)
    expect(result.date).toBe('2026-05-10')
    expect(result.note).toBe('company@sbi')
    expect(result.confidence).toBe(1.0)
  })

  it('parses HDFC debited SMS correctly', () => {
    const sms = 'Debited: Rs.1,200.00 from a/c ...5678 to VPA amazon@upi on 12-12-25'
    const result = parseSMS(sms)
    expect(result.type).toBe('expense')
    expect(result.amount).toBe(120000)
    expect(result.date).toBe('2025-12-12')
    expect(result.note).toBe('amazon@upi')
    expect(result.confidence).toBe(1.0)
  })

  it('parses HDFC spent card SMS correctly', () => {
    const sms = 'Alert: You\'ve spent Rs.150.00 on Credit Card ...4321 at uber@india on 19-06-26'
    const result = parseSMS(sms)
    expect(result.type).toBe('expense')
    expect(result.amount).toBe(15000)
    expect(result.date).toBe('2026-06-19')
    expect(result.note).toBe('uber@india')
    expect(result.confidence).toBe(1.0)
    expect(result.category).toBe('Transport')
  })

  it('parses ICICI debited SMS correctly', () => {
    const sms = 'Dear Customer, your Ac ...7890 debited for INR 450.00 on 19-Jun-26. Info: Zomato'
    const result = parseSMS(sms)
    expect(result.type).toBe('expense')
    expect(result.amount).toBe(45000)
    expect(result.date).toBe('2026-06-19')
    expect(result.note).toBe('Zomato')
    expect(result.confidence).toBe(1.0)
    expect(result.category).toBe('Food')
  })

  it('handles ambiguous SMS with lower confidence', () => {
    const sms = 'Transaction done of Rs. 600 at some store.'
    const result = parseSMS(sms)
    expect(result.amount).toBe(60000)
    expect(result.type).toBe('expense')
    expect(result.confidence).toBe(0.5)
  })
})
