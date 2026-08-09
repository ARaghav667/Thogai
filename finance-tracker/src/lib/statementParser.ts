import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import * as pdfjs from 'pdfjs-dist'

// Set worker source for pdfjs
pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`

export interface ParsedTransaction {
    date: string
    amount: number
    type: 'income' | 'expense'
    note: string
    category?: string
}

export async function parseStatement(file: File): Promise<ParsedTransaction[]> {
    const extension = file.name.split('.').pop()?.toLowerCase()

    if (extension === 'csv') {
        return parseCSV(file)
    } else if (extension === 'xlsx' || extension === 'xls') {
        return parseExcel(file)
    } else if (extension === 'pdf') {
        return parsePDF(file)
    }

    throw new Error('Unsupported file format')
}

export function getCSVHeadersAndRows(file: File): Promise<{ headers: string[], rows: any[] }> {
    return new Promise((resolve, reject) => {
        Papa.parse(file, {
            header: true,
            skipEmptyLines: true,
            complete: (results) => {
                const headers = results.meta.fields || []
                resolve({ headers, rows: results.data })
            },
            error: (err) => reject(err)
        })
    })
}

export async function getExcelHeadersAndRows(file: File): Promise<{ headers: string[], rows: any[] }> {
    const data = await file.arrayBuffer()
    const workbook = XLSX.read(data)
    const firstSheetName = workbook.SheetNames[0]
    const worksheet = workbook.Sheets[firstSheetName]
    const json: any[] = XLSX.utils.sheet_to_json(worksheet, { defval: '' })
    if (json.length === 0) {
        return { headers: [], rows: [] }
    }
    const headersSet = new Set<string>()
    json.forEach(row => {
        Object.keys(row).forEach(k => headersSet.add(k))
    })
    return { headers: Array.from(headersSet), rows: json }
}

export function autoDetectColumns(headers: string[]): { dateKey: string; amountKey: string; noteKey: string } | null {
    const dateKey = headers.find(k => /date|dt|time/i.test(k))
    const amountKey = headers.find(k => /amount|value|total|debit|credit|amt/i.test(k))
    const noteKey = headers.find(k => /note|desc|memo|payee|particulars|narration|details/i.test(k)) || ''

    if (dateKey && amountKey) {
        return { dateKey, amountKey, noteKey }
    }
    return null
}

export function parseRowsWithMapping(rows: any[], mapping: { dateKey: string; amountKey: string; noteKey: string }): ParsedTransaction[] {
    const transactions: ParsedTransaction[] = []
    rows.forEach(row => {
        const rawDate = row[mapping.dateKey]
        const rawAmount = row[mapping.amountKey]
        const rawNote = mapping.noteKey ? row[mapping.noteKey] : 'Imported'

        const date = formatDate(rawDate)
        const amountStr = String(rawAmount).replace(/[^\d\.-]/g, '')
        const amount = parseFloat(amountStr)

        if (!date || isNaN(amount)) return

        transactions.push({
            date,
            amount: Math.abs(amount),
            type: amount < 0 || String(rawAmount).toLowerCase().includes('dr') ? 'expense' : 'income',
            note: String(rawNote)
        })
    })
    return transactions
}

function parseCSV(file: File): Promise<ParsedTransaction[]> {
    return new Promise((resolve, reject) => {
        Papa.parse(file, {
            header: true,
            skipEmptyLines: true,
            complete: (results) => {
                const transactions: ParsedTransaction[] = []
                results.data.forEach((row: any) => {
                    const parsed = interpretRow(row)
                    if (parsed) transactions.push(parsed)
                })
                resolve(transactions)
            },
            error: (err) => reject(err)
        })
    })
}

async function parseExcel(file: File): Promise<ParsedTransaction[]> {
    const data = await file.arrayBuffer()
    const workbook = XLSX.read(data)
    const firstSheetName = workbook.SheetNames[0]
    const worksheet = workbook.Sheets[firstSheetName]
    const json: any[] = XLSX.utils.sheet_to_json(worksheet)

    const transactions: ParsedTransaction[] = []
    json.forEach(row => {
        const parsed = interpretRow(row)
        if (parsed) transactions.push(parsed)
    })
    return transactions
}

async function parsePDF(file: File): Promise<ParsedTransaction[]> {
    const data = await file.arrayBuffer()
    const pdf = await pdfjs.getDocument({ data }).promise
    let fullText = ''

    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i)
        const content = await page.getTextContent()
        const strings = content.items.map((item: any) => item.str)
        fullText += strings.join(' ') + '\n'
    }

    console.log('PDF Raw Text Extracted:', fullText)

    const lines = fullText.split('\n')
    const transactions: ParsedTransaction[] = []

    lines.forEach(line => {
        if (!line.trim()) return

        const dateMatch = line.match(/(\d{1,4}[\/\-]\d{1,2}[\/\-]\d{2,4})/)
        const amountMatch = line.match(/(-?[\d,]+(\.\d{1,2})?)/g)

        if (dateMatch) {
            const date = formatDate(dateMatch[0])
            const potentialAmounts = amountMatch?.filter(a => a !== dateMatch[0] && /[\d]/.test(a)) || []

            if (potentialAmounts.length > 0) {
                let rawAmount = potentialAmounts[0]
                if (potentialAmounts.length > 1) {
                    const withDecimal = potentialAmounts.find(a => a.includes('.'))
                    if (withDecimal) rawAmount = withDecimal
                }

                const amount = parseFloat(rawAmount.replace(/,/g, ''))
                const note = line.replace(dateMatch[0], '').replace(rawAmount, '').trim()

                if (!isNaN(amount) && Math.abs(amount) > 0) {
                    transactions.push({
                        date,
                        amount: Math.abs(amount),
                        type: rawAmount.startsWith('-') || line.toLowerCase().includes('dr') ? 'expense' : 'income',
                        note: note || 'Bank Transaction'
                    })
                }
            }
        }
    })

    console.log('Parsed Transactions from PDF:', transactions)
    if (transactions.length === 0) {
        throw new Error('Could not identify any valid transactions in the PDF. Please check the PDF format.')
    }
    return transactions
}

function interpretRow(row: any): ParsedTransaction | null {
    console.log('Interpreting Row:', row)
    const keys = Object.keys(row)

    const dateKey = keys.find(k => /date|dt|time/i.test(k))
    const amountKey = keys.find(k => /amount|value|total|debit|credit|amt/i.test(k))
    const noteKey = keys.find(k => /note|desc|memo|payee|particulars|narration|details/i.test(k))

    if (!dateKey || !amountKey) {
        const values = Object.values(row).map(String)
        const d = values.find(v => formatDate(v))
        const a = values.find(v => {
            const num = parseFloat(v.replace(/[^\d\.-]/g, ''))
            return !isNaN(num) && v.replace(/[^\d\.-]/g, '').length > 0 && Math.abs(num) > 0.1
        })

        if (d && a) {
            const amountVal = parseFloat(a.replace(/[^\d\.-]/g, ''))
            return {
                date: formatDate(d),
                amount: Math.abs(amountVal),
                type: amountVal < 0 || values.some(v => v.toLowerCase().includes('dr')) ? 'expense' : 'income',
                note: values.filter(v => v !== d && v !== a).join(' ').slice(0, 50) || 'Imported'
            }
        }
        return null
    }

    const rawDate = row[dateKey]
    const rawAmount = row[amountKey]
    const rawNote = noteKey ? row[noteKey] : 'Imported'

    const date = formatDate(rawDate)
    const amountStr = String(rawAmount).replace(/[^\d\.-]/g, '')
    const amount = parseFloat(amountStr)

    if (!date || isNaN(amount)) return null

    return {
        date,
        amount: Math.abs(amount),
        type: amount < 0 || String(rawAmount).toLowerCase().includes('dr') ? 'expense' : 'income',
        note: String(rawNote)
    }
}

function formatDate(val: any): string {
    if (!val) return ''

    if (typeof val === 'number') {
        const d = new Date((val - 25569) * 86400 * 1000)
        return d.toISOString().slice(0, 10)
    }

    const s = String(val).trim()

    const d = new Date(s)
    if (!isNaN(d.getTime()) && s.includes('-')) {
        return d.toISOString().slice(0, 10)
    }

    const dmMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/)
    if (dmMatch) {
        let [, day, month, year] = dmMatch
        if (year.length === 2) year = '20' + year
        return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
    }

    const ymMatch = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/)
    if (ymMatch) {
        const [, year, month, day] = ymMatch
        return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
    }

    return ''
}
