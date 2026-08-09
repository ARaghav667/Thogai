import type { MerchantCategoryRulesByWorkspace } from '../types'

const GENERIC_WORDS = new Set([
  'food',
  'transport',
  'transportation',
  'shopping',
  'bills',
  'utilities',
  'subscription',
  'subscriptions',
  'health',
  'entertainment',
  'household',
  'other',
  'expense',
  'income',
  'payment',
  'paid',
  'pay',
  'spent',
  'received',
  'credit',
  'debit',
])

const DICTIONARY_BY_CATEGORY: Record<string, readonly string[]> = {
  Food: [
    'swiggy', 'zomato', 'zepto', 'bigbasket', 'blinkit', 'instamart', 'dunzo', 'freshmenu', 'dominos',
    'pizza hut', 'kfc', 'mcdonalds', 'starbucks', 'subway', 'restaurant', 'cafe', 'coffee',
  ],
  Transportation: [
    'uber', 'ola', 'rapido', 'blusmart', 'redbus', 'irctc', 'metro', 'petrol', 'fuel', 'diesel',
    'taxi', 'bus', 'train', 'parking',
  ],
  Shopping: [
    'amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'meesho', 'croma', 'reliance digital', 'decathlon',
    'shopping', 'store', 'mall',
  ],
  Utilities: [
    'electricity', 'bescom', 'tneb', 'water bill', 'gas bill', 'broadband', 'internet', 'wifi',
    'airtel', 'jio', 'vi', 'vodafone', 'bsnl', 'utility',
  ],
  Subscriptions: [
    'netflix', 'spotify', 'amazon prime', 'prime video', 'hotstar', 'disney+', 'youtube premium',
    'apple music', 'notion', 'chatgpt', 'subscription',
  ],
  Entertainment: [
    'bookmyshow', 'movie', 'cinema', 'game', 'gaming', 'playstation', 'xbox', 'concert',
  ],
  Health: [
    'apollo', 'pharmeasy', '1mg', 'netmeds', 'hospital', 'clinic', 'doctor', 'pharmacy', 'medical',
  ],
  Housing: [
    'rent', 'maintenance', 'society', 'maid', 'ironing', 'laundry', 'cleaning', 'repair',
  ],
  Salary: ['salary', 'payroll', 'paycheck', 'stipend'],
  Bonus: ['bonus', 'incentive', 'reward'],
  Profit: ['profit', 'capital gain', 'pnl', 'returns'],
  Freelance: ['freelance', 'upwork', 'fiverr', 'client payment', 'consulting'],
  Investments: ['dividend', 'interest', 'mutual fund', 'stocks', 'investment'],
}

export interface CategorizationResult {
  category: string
  source: 'learned' | 'dictionary' | 'fallback'
  merchantKey: string | null
}

export function resolveCategoryFromMerchant(input: {
  description: string
  fallbackCategory: string
  workspaceId: string
  rulesByWorkspace: MerchantCategoryRulesByWorkspace
}): CategorizationResult {
  const merchantKey = getMerchantKey(input.description)

  if (!merchantKey) {
    return {
      category: input.fallbackCategory,
      source: 'fallback',
      merchantKey: null,
    }
  }

  const workspaceRules = input.rulesByWorkspace[input.workspaceId]
  const learnedRule = workspaceRules?.[merchantKey]
  if (learnedRule) {
    return {
      category: learnedRule.category,
      source: 'learned',
      merchantKey,
    }
  }

  const lowerDescription = input.description.toLowerCase()
  for (const [category, merchants] of Object.entries(DICTIONARY_BY_CATEGORY)) {
    for (const merchant of merchants) {
      if (lowerDescription.includes(merchant)) {
        return {
          category,
          source: 'dictionary',
          merchantKey,
        }
      }
    }
  }

  return {
    category: input.fallbackCategory,
    source: 'fallback',
    merchantKey,
  }
}

export function learnMerchantCategoryRule(input: {
  workspaceId: string
  description: string
  category: string
  rulesByWorkspace: MerchantCategoryRulesByWorkspace
}): MerchantCategoryRulesByWorkspace {
  const merchantKey = getMerchantKey(input.description)
  if (!merchantKey || input.category === 'Other') {
    return input.rulesByWorkspace
  }

  const workspaceRules = input.rulesByWorkspace[input.workspaceId] ?? {}
  const existing = workspaceRules[merchantKey]

  return {
    ...input.rulesByWorkspace,
    [input.workspaceId]: {
      ...workspaceRules,
      [merchantKey]: {
        merchantKey,
        category: input.category,
        hits: existing ? existing.hits + 1 : 1,
        updatedAt: new Date().toISOString(),
      },
    },
  }
}

function getMerchantKey(description: string): string | null {
  const normalized = description
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!normalized) {
    return null
  }

  const tokens = normalized.split(' ').filter(Boolean)
  const firstUsefulToken = tokens.find((token) => !GENERIC_WORDS.has(token))

  if (!firstUsefulToken || firstUsefulToken.length < 2) {
    return null
  }

  return firstUsefulToken
}
