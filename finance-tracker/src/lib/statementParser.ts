import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import * as pdfjs from 'pdfjs-dist'

// Set worker source for pdfjs
pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`

export interface ParsedTransaction {
    date: string
    amount: number
    note: string
    type: 'income' | 'expense'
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

    // PDF parsing is very bank-specific. We'll use a general line-based heuristic.
    const lines = fullText.split('\n')
    const transactions: ParsedTransaction[] = []

    lines.forEach(line => {
        if (!line.trim()) return

        // Heuristic: Find a date and then find an amount in the same line
        // Dates: DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, etc.
        const dateMatch = line.match(/(\d{1,4}[\/\-]\d{1,2}[\/\-]\d{2,4})/)
        // Amount: -1,234.56 or 1234 or -1234.5 etc.
        // We look for a number that isn't the date.
        const amountMatch = line.match(/(-?[\d,]+(\.\d{1,2})?)/g)

        if (dateMatch) {
            const date = formatDate(dateMatch[0])
            // Filter out the date itself from amount matches
            const potentialAmounts = amountMatch?.filter(a => a !== dateMatch[0] && /[\d]/.test(a)) || []

            // Usually the transaction amount is the last or second to last number in a line that isn't the date
            // (Avoiding balance column if possible)
            if (potentialAmounts.length > 0) {
                // Heuristic: Take the largest absolute value if multiple found, or just the one that looks most like a txn
                // For now, let's take the first one that isn't just a 1-2 digit number (likely day/month)
                let rawAmount = potentialAmounts[0]
                if (potentialAmounts.length > 1) {
                    // If there are multiple, usually the first is debit/credit and last is balance.
                    // We'll try to find one with a decimal point.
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
    return transactions
}

function interpretRow(row: any): ParsedTransaction | null {
    console.log('Interpreting Row:', row)
    const keys = Object.keys(row)

    // Better column mapping
    const dateKey = keys.find(k => /date|dt|time/i.test(k))
    const amountKey = keys.find(k => /amount|value|total|debit|credit|amt/i.test(k))
    const noteKey = keys.find(k => /note|desc|memo|payee|particulars|narration|details/i.test(k))

    if (!dateKey || !amountKey) {
        // Fallback: search for something that looks like a date and an amount in the row values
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

    // Handle excel serial dates
    if (typeof val === 'number') {
        const d = new Date((val - 25569) * 86400 * 1000)
        return d.toISOString().slice(0, 10)
    }

    const s = String(val).trim()

    // Try native parse
    const d = new Date(s)
    if (!isNaN(d.getTime()) && s.includes('-')) {
        return d.toISOString().slice(0, 10)
    }

    // Heuristic for DD/MM/YYYY or DD-MM-YYYY
    const dmMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/)
    if (dmMatch) {
        let [, day, month, year] = dmMatch
        if (year.length === 2) year = '20' + year
        return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
    }

    // YYYY/MM/DD
    const ymMatch = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/)
    if (ymMatch) {
        const [, year, month, day] = ymMatch
        return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
    }

    return ''
}
