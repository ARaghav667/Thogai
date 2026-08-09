import { vi, describe, it, expect } from 'vitest'

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {
    workerSrc: ''
  },
  version: '1.0.0'
}))

import { autoDetectColumns, parseRowsWithMapping } from './statementParser'

describe('statementParser helper tests', () => {
  it('should auto-detect standard columns correctly', () => {
    const headers = ['Txn Date', 'Amount (INR)', 'Description']
    const detected = autoDetectColumns(headers)
    expect(detected).not.toBeNull()
    expect(detected?.dateKey).toBe('Txn Date')
    expect(detected?.amountKey).toBe('Amount (INR)')
    expect(detected?.noteKey).toBe('Description')
  })

  it('should return null when auto-detection fails', () => {
    const headers = ['Column A', 'Column B']
    const detected = autoDetectColumns(headers)
    expect(detected).toBeNull()
  })

  it('should parse rows using custom mapping', () => {
    const rows = [
      { 'Date Col': '2026-06-19', 'Val Col': '150.50', 'Details': 'Coffee' },
      { 'Date Col': '2026-06-18', 'Val Col': '-45.00', 'Details': 'Bus ticket' },
      { 'Date Col': 'InvalidDate', 'Val Col': '10.00', 'Details': 'Skip' }
    ]
    const mapping = {
      dateKey: 'Date Col',
      amountKey: 'Val Col',
      noteKey: 'Details'
    }
    const results = parseRowsWithMapping(rows, mapping)
    expect(results).toHaveLength(2)
    
    expect(results[0].date).toBe('2026-06-19')
    expect(results[0].amount).toBe(150.50)
    expect(results[0].type).toBe('income')
    expect(results[0].note).toBe('Coffee')

    expect(results[1].date).toBe('2026-06-18')
    expect(results[1].amount).toBe(45.00)
    expect(results[1].type).toBe('expense')
    expect(results[1].note).toBe('Bus ticket')
  })
})
