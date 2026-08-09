import type { TransactionType } from '../types'

export interface SmartTransaction {
    amount: number
    note: string
    category: string
    type: TransactionType
}

const CATEGORY_KEYWORDS: Record<string, string[]> = {
    Food: ['lunch', 'dinner', 'breakfast', 'coffee', 'starbucks', 'zomato', 'swiggy', 'restaurant', 'groceries', 'milk', 'bread', 'pizza', 'burger', 'tea', 'snacks'],
    Transport: ['uber', 'ola', 'taxi', 'bus', 'train', 'metro', 'petrol', 'fuel', 'diesel', 'parking', 'auto', 'rickshaw', 'flight', 'ticket'],
    Housing: ['rent', 'electricity', 'water', 'gas', 'internet', 'wifi', 'maintenance', 'repair', 'furniture', 'plumbing'],
    Shopping: ['amazon', 'flipkart', 'myntra', 'clothes', 'shoes', 'electronics', 'gadget', 'gift', 'mall', 'supermarket'],
    Entertainment: ['netflix', 'spotify', 'movie', 'cinema', 'theatre', 'game', 'gaming', 'concert', 'club', 'bar', 'subscription'],
    Health: ['hospital', 'doctor', 'medicine', 'pharmacy', 'gym', 'health', 'insurance', 'dental', 'clinic'],
    Salary: ['salary', 'bonus', 'freelance', 'dividend', 'interest', 'refund', 'credit'],
    Education: ['fee', 'course', 'book', 'stationery', 'training', 'workshop', 'tuition'],
    Investment: ['stock', 'crypto', 'mutual fund', 'gold', 'savings', 'deposit'],
}

/**
 * Analyzes a natural language string and extracts transaction details.
 * Example: "Lunch 20, Uber 15, Salary 5000"
 */
export function analyzeNaturalLanguage(input: string): SmartTransaction[] {
    if (!input.trim()) return []

    const transactions: SmartTransaction[] = []

    // Split by common delimiters like commas, newlines, or semicolons
    const lines = input.split(/[,\n;]/)

    for (const line of lines) {
        const trimmedLine = line.trim()
        if (!trimmedLine) continue

        // Regex to match amount (can be at start or end)
        // Matches patterns like "20 for lunch" or "Lunch 20"
        const amountMatch = trimmedLine.match(/(\d+(\.\d+)?)/)

        if (amountMatch) {
            const amount = parseFloat(amountMatch[0])
            const note = trimmedLine.replace(amountMatch[0], '').replace(/\s+/g, ' ').trim().replace(/^for\s+/i, '')

            if (amount > 0) {
                const category = guessCategory(note || 'Other')
                const type: TransactionType = category === 'Salary' || category === 'Investment' && note.toLowerCase().includes('dividend') ? 'income' : 'expense'

                transactions.push({
                    amount,
                    note: note || category,
                    category,
                    type
                })
            }
        }
    }

    return transactions
}

function guessCategory(note: string): string {
    const lowerNote = note.toLowerCase()

    for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
        if (keywords.some(keyword => lowerNote.includes(keyword))) {
            return category
        }
    }

    return 'Other'
}
