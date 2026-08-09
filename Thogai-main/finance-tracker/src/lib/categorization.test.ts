import { describe, expect, it } from 'vitest'
import { learnMerchantCategoryRule, resolveCategoryFromMerchant } from './categorization'

describe('categorization', () => {
  it('uses dictionary for common merchants', () => {
    const result = resolveCategoryFromMerchant({
      description: 'Zepto order',
      fallbackCategory: 'Other',
      workspaceId: 'ws-home',
      rulesByWorkspace: {},
    })

    expect(result.category).toBe('Food')
    expect(result.source).toBe('dictionary')
  })

  it('learns merchant category workspace-wise', () => {
    const rules = learnMerchantCategoryRule({
      workspaceId: 'ws-home',
      description: 'Sangeetha food',
      category: 'Food',
      rulesByWorkspace: {},
    })

    const secondTime = resolveCategoryFromMerchant({
      description: 'Sangeetha',
      fallbackCategory: 'Other',
      workspaceId: 'ws-home',
      rulesByWorkspace: rules,
    })

    expect(secondTime.category).toBe('Food')
    expect(secondTime.source).toBe('learned')
  })

  it('does not leak learned rules across workspaces', () => {
    const rules = learnMerchantCategoryRule({
      workspaceId: 'ws-home',
      description: 'Sangeetha food',
      category: 'Food',
      rulesByWorkspace: {},
    })

    const otherWorkspace = resolveCategoryFromMerchant({
      description: 'Sangeetha',
      fallbackCategory: 'Other',
      workspaceId: 'ws-business',
      rulesByWorkspace: rules,
    })

    expect(otherWorkspace.source).toBe('fallback')
    expect(otherWorkspace.category).toBe('Other')
  })
})
