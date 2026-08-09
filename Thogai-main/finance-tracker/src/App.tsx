import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import './App.css'
import { INITIAL_STATE } from './lib/constants'
import {
  filterTransactions,
  formatCurrency,
  fromMinorUnits,
  getTransactionAmount,
  getTransactionAmountMinor,
  getBudgetProgress,
  getCategoryBreakdown,
  getCurrentMonth,
  getMonthlySeries,
  getTotals,
  normalizeMajorAmount,
  toMinorUnits,
} from './lib/financeMath'
import { loadState } from './lib/storage'
import { parseStatement, type ParsedTransaction } from './lib/statementParser'
import { parseExpenseInput, type ParsedRecurrence } from './lib/nlpExpenseParser'
import { learnMerchantCategoryRule, resolveCategoryFromMerchant } from './lib/categorization'
import { getSnapshot, importSnapshot, login, logout, refreshSession, saveSnapshot, signup, type AuthUser } from './lib/apiClient'
import type { Budget, FinanceState, FinancialAccount, RecurringTemplate, Transaction, TransactionFilters, TransactionType, Workspace } from './types'

type View = 'dashboard' | 'transactions' | 'budgets' | 'reports' | 'accounts' | 'chatbot'

const CATEGORY_COLORS: Record<string, string> = {
  Food: '#ea580c',
  Transportation: '#2563eb',
  Shopping: '#7c3aed',
  Utilities: '#0f766e',
  Entertainment: '#db2777',
  Health: '#dc2626',
  Housing: '#0369a1',
  Travel: '#0f766e',
  Education: '#1d4ed8',
  Salary: '#15803d',
  Bonus: '#16a34a',
  Profit: '#059669',
  Freelance: '#22c55e',
  Investments: '#10b981',
  Subscriptions: '#9333ea',
  Other: '#64748b',
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100_000)}`
}

const baseFilters: TransactionFilters = {
  search: '',
  type: 'all',
  category: 'all',
  startDate: '',
  endDate: '',
}

function normalizeParsedCategory(category: string): string {
  if (category === 'Transport') {
    return 'Transportation'
  }

  if (category === 'Bills') {
    return 'Utilities'
  }

  if (category === 'Household') {
    return 'Housing'
  }

  return category
}

function getCategoryColor(category: string): string {
  return CATEGORY_COLORS[category] ?? CATEGORY_COLORS.Other
}

function withAlpha(hexColor: string, alpha: number): string {
  const hex = hexColor.replace('#', '')
  if (hex.length !== 6) {
    return hexColor
  }

  const red = Number.parseInt(hex.slice(0, 2), 16)
  const green = Number.parseInt(hex.slice(2, 4), 16)
  const blue = Number.parseInt(hex.slice(4, 6), 16)
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

function hasExplicitDateToken(text: string): boolean {
  return /\b(today|tomorrow|day after tomorrow|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})\b/i.test(text)
}

function toIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getOccurrenceDate(year: number, monthIndex: number, dayOfMonth: number): Date {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  return new Date(year, monthIndex, Math.min(dayOfMonth, daysInMonth))
}

function getNthWeekdayOfMonth(year: number, monthIndex: number, weekday: number, nth: number): Date | null {
  let count = 0
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()

  for (let day = 1; day <= daysInMonth; day += 1) {
    const candidate = new Date(year, monthIndex, day)
    if (candidate.getDay() !== weekday) {
      continue
    }
    count += 1
    if (count === nth) {
      return candidate
    }
  }

  return null
}

function toRecurrenceLabel(template: RecurringTemplate): string {
  if (template.cadence === 'monthly') {
    if (template.nthWeekdayInMonth && typeof template.weekday === 'number') {
      const ordinal = ['1st', '2nd', '3rd', '4th', '5th'][template.nthWeekdayInMonth - 1] ?? `${template.nthWeekdayInMonth}th`
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      return `${ordinal} ${days[template.weekday]} each month`
    }

    return `day ${template.dayOfMonth ?? 1} each month`
  }

  if (template.interval === 2) {
    return 'every 2 weeks'
  }

  if (template.interval > 1) {
    return `every ${template.interval} weeks`
  }

  return 'every week'
}

function getMonetaryMinor(value: { amount: number; amountMinor?: number }): number {
  if (typeof value.amountMinor === 'number' && Number.isFinite(value.amountMinor)) {
    return Math.round(value.amountMinor)
  }

  return toMinorUnits(value.amount)
}

function App() {
  const [view, setView] = useState<View>('dashboard')
  const [showCalendar, setShowCalendar] = useState(false)
  const [authStatus, setAuthStatus] = useState<'loading' | 'unauthenticated' | 'authenticated'>('loading')
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login')
  const [authForm, setAuthForm] = useState({ email: '', password: '' })
  const [authError, setAuthError] = useState<string | null>(null)
  const [authUser, setAuthUser] = useState<AuthUser | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [isPersisting, setIsPersisting] = useState(false)
  const [didImportLocalData, setDidImportLocalData] = useState(false)
  const [legacyLocalState] = useState<FinanceState>(() => {
    if (typeof window === 'undefined') {
      return INITIAL_STATE
    }

    return loadState()
  })
  const [state, setState] = useState<FinanceState>(() => {
    return INITIAL_STATE
  })

  const [month, setMonth] = useState(getCurrentMonth())
  const [filters, setFilters] = useState<TransactionFilters>(baseFilters)
  const [transactionDraft, setTransactionDraft] = useState<Omit<Transaction, 'id' | 'workspaceId'>>({
    type: 'expense',
    amount: 0,
    amountMinor: 0,
    currencyCode: 'INR',
    category: 'Food',
    date: new Date().toISOString().slice(0, 10),
    note: '',
  })
  const [budgetDraft, setBudgetDraft] = useState<Omit<Budget, 'id' | 'workspaceId'>>({
    category: 'Food',
    limit: 0,
    month: getCurrentMonth(),
  })
  const [accountDraft, setAccountDraft] = useState<Omit<FinancialAccount, 'id'>>({
    name: '',
    type: 'card',
    details: { bankName: '', lastFour: '', interestRate: 0, dueDate: '', balance: 0 }
  })
  const [chatMessages, setChatMessages] = useState<{ role: 'ai' | 'user'; text: string }[]>([
    { role: 'ai', text: 'Hello! I can parse natural text too. Try "Dinner 450 at 9pm" or "Bonus 5000 tomorrow".' }
  ])
  const [chatInput, setChatInput] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [calendarDate, setCalendarDate] = useState(new Date())
  const [calendarScale, setCalendarScale] = useState<'month' | 'year'>('month')
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [dailyNote, setDailyNote] = useState('')
  const [importPreview, setImportPreview] = useState<ParsedTransaction[]>([])
  const [showImporter, setShowImporter] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [manualPaste, setManualPaste] = useState('')
  const [repeatMonthly, setRepeatMonthly] = useState(false)
  const [draftRecurrence, setDraftRecurrence] = useState<ParsedRecurrence | null>(null)
  const [quickAddInput, setQuickAddInput] = useState('')
  const [selectedTransactionIds, setSelectedTransactionIds] = useState<string[]>([])

  const activeWorkspace = useMemo(
    () => state.workspaces.find((w: Workspace) => w.id === state.activeWorkspaceId) || state.workspaces[0],
    [state.workspaces, state.activeWorkspaceId],
  )

  const categories = useMemo(() => [...state.categories].sort((a, b) => a.localeCompare(b)), [state.categories])

  const workspaceTransactions = useMemo(
    () => state.transactions.filter((t: Transaction) => t.workspaceId === state.activeWorkspaceId),
    [state.transactions, state.activeWorkspaceId],
  )

  const workspaceBudgets = useMemo(
    () => state.budgets.filter((b: Budget) => b.workspaceId === state.activeWorkspaceId),
    [state.budgets, state.activeWorkspaceId],
  )

  const workspaceRecurringTemplates = useMemo(
    () => state.recurringTemplates.filter((template) => template.workspaceId === state.activeWorkspaceId && template.isActive),
    [state.recurringTemplates, state.activeWorkspaceId],
  )

  const filteredTransactions = useMemo(
    () => filterTransactions(workspaceTransactions, filters),
    [workspaceTransactions, filters],
  )

  const scaleTotals = useMemo(() => {
    const year = calendarDate.getFullYear()
    const month = calendarDate.getMonth()

    const yearTransactions = workspaceTransactions.filter(t => new Date(t.date).getFullYear() === year && t.type === 'expense')
    const monthTransactions = yearTransactions.filter(t => new Date(t.date).getMonth() === month)

    const yearMinor = yearTransactions.reduce((acc, t) => acc + getTransactionAmountMinor(t), 0)
    const monthMinor = monthTransactions.reduce((acc, t) => acc + getTransactionAmountMinor(t), 0)

    return {
      year: fromMinorUnits(yearMinor),
      month: fromMinorUnits(monthMinor),
      months: Array.from({ length: 12 }, (_, i) => {
        const mTxns = yearTransactions.filter(t => new Date(t.date).getMonth() === i)
        const minor = mTxns.reduce((acc, t) => acc + getTransactionAmountMinor(t), 0)
        return fromMinorUnits(minor)
      })
    }
  }, [workspaceTransactions, calendarDate])

  const totals = useMemo(() => getTotals(filteredTransactions), [filteredTransactions])

  const monthlySeries = useMemo(() => getMonthlySeries(workspaceTransactions), [workspaceTransactions])

  const categoryBreakdown = useMemo(
    () => getCategoryBreakdown(workspaceTransactions, month),
    [workspaceTransactions, month],
  )

  const categoryTotal = useMemo(
    () => categoryBreakdown.reduce((sum: number, item: any) => sum + item.amount, 0),
    [categoryBreakdown],
  )

  const budgetProgress = useMemo(
    () => getBudgetProgress(workspaceBudgets, workspaceTransactions, month),
    [workspaceBudgets, workspaceTransactions, month],
  )

  function syncRecurringTransactions(baseState: FinanceState): FinanceState {
    if (baseState.recurringTemplates.length === 0) {
      return baseState
    }

    const today = new Date()
    const todayIso = toIsoDate(today)
    const existingKeys = new Set(
      baseState.transactions
        .filter((transaction) => Boolean(transaction.recurringTemplateId))
        .map((transaction) => `${transaction.recurringTemplateId}|${transaction.date}`),
    )

    const generated: Transaction[] = []

    for (const template of baseState.recurringTemplates) {
      if (!template.isActive) {
        continue
      }

      const start = new Date(template.startDate)
      if (Number.isNaN(start.getTime())) {
        continue
      }

      if (template.cadence === 'weekly') {
        let cursor = new Date(start)
        const intervalDays = Math.max(1, template.interval) * 7

        if (typeof template.weekday === 'number') {
          while (cursor.getDay() !== template.weekday) {
            cursor.setDate(cursor.getDate() + 1)
          }
        }

        while (toIsoDate(cursor) <= todayIso) {
          const occurrenceIso = toIsoDate(cursor)
          if (occurrenceIso >= template.startDate) {
            const key = `${template.id}|${occurrenceIso}`
            if (!existingKeys.has(key)) {
              generated.push({
                id: createId('txn'),
                workspaceId: template.workspaceId,
                type: template.type,
                amount: normalizeMajorAmount(fromMinorUnits(getMonetaryMinor(template))),
                amountMinor: getMonetaryMinor(template),
                currencyCode: template.currencyCode ?? 'INR',
                category: template.category,
                date: occurrenceIso,
                note: template.note,
                recurringTemplateId: template.id,
              })
              existingKeys.add(key)
            }
          }

          cursor.setDate(cursor.getDate() + intervalDays)
        }
        continue
      }

      let year = start.getFullYear()
      let monthIndex = start.getMonth()
      const endYear = today.getFullYear()
      const endMonthIndex = today.getMonth()

      while (year < endYear || (year === endYear && monthIndex <= endMonthIndex)) {
        let occurrence: Date | null = null
        if (template.nthWeekdayInMonth && typeof template.weekday === 'number') {
          occurrence = getNthWeekdayOfMonth(year, monthIndex, template.weekday, template.nthWeekdayInMonth)
        } else {
          occurrence = getOccurrenceDate(year, monthIndex, template.dayOfMonth ?? start.getDate())
        }

        const occurrenceIso = occurrence ? toIsoDate(occurrence) : null

        if (occurrenceIso && occurrenceIso >= template.startDate && occurrenceIso <= todayIso) {
          const key = `${template.id}|${occurrenceIso}`
          if (!existingKeys.has(key)) {
            generated.push({
              id: createId('txn'),
              workspaceId: template.workspaceId,
              type: template.type,
              amount: normalizeMajorAmount(fromMinorUnits(getMonetaryMinor(template))),
              amountMinor: getMonetaryMinor(template),
              currencyCode: template.currencyCode ?? 'INR',
              category: template.category,
              date: occurrenceIso,
              note: template.note,
              recurringTemplateId: template.id,
            })
            existingKeys.add(key)
          }
        }

        monthIndex += 1
        if (monthIndex > 11) {
          monthIndex = 0
          year += 1
        }
      }
    }

    if (generated.length === 0) {
      return baseState
    }

    return {
      ...baseState,
      transactions: [...generated, ...baseState.transactions],
    }
  }

  function updateState(nextState: FinanceState): void {
    const synced = syncRecurringTransactions(nextState)
    setState(synced)

    if (authStatus !== 'authenticated' || !accessToken) {
      return
    }

    setIsPersisting(true)
    saveSnapshot(accessToken, synced)
      .catch((error) => {
        setAuthError(error instanceof Error ? error.message : 'Failed to save data')
      })
      .finally(() => {
        setIsPersisting(false)
      })
  }

  useEffect(() => {
    let active = true

    async function bootstrapSession(): Promise<void> {
      try {
        const session = await refreshSession()
        if (!active) {
          return
        }

        setAccessToken(session.accessToken)
        setAuthUser(session.user)

        let snapshot = await getSnapshot(session.accessToken)
        if (!snapshot) {
          snapshot = INITIAL_STATE
        }

        if (!didImportLocalData && legacyLocalState.transactions.length > 0 && snapshot.transactions.length === 0) {
          await importSnapshot(session.accessToken, legacyLocalState, false)
          snapshot = legacyLocalState
          setDidImportLocalData(true)
        }

        const synced = syncRecurringTransactions(snapshot)
        setState(synced)
        setAuthStatus('authenticated')
        setAuthError(null)
      } catch {
        if (!active) {
          return
        }

        setAuthStatus('unauthenticated')
        setAccessToken(null)
        setAuthUser(null)
      }
    }

    bootstrapSession()

    return () => {
      active = false
    }
  }, [])

  function resolveCategoryAndRules(
    description: string,
    fallbackCategory: string,
    learnRule = false,
  ): {
    category: string
    merchantRules: FinanceState['merchantCategoryRules']
  } {
    const resolved = resolveCategoryFromMerchant({
      description,
      fallbackCategory,
      workspaceId: state.activeWorkspaceId,
      rulesByWorkspace: state.merchantCategoryRules,
    })

    const normalizedCategory = normalizeParsedCategory(resolved.category)
    const nextRules = learnRule
      ? learnMerchantCategoryRule({
        workspaceId: state.activeWorkspaceId,
        description,
        category: normalizedCategory,
        rulesByWorkspace: state.merchantCategoryRules,
      })
      : state.merchantCategoryRules

    return {
      category: normalizedCategory,
      merchantRules: nextRules,
    }
  }

  function setActiveWorkspace(id: string): void {
    updateState({ ...state, activeWorkspaceId: id })
  }

  function buildRecurringTemplate(input: {
    type: TransactionType
    amount: number
    category: string
    note: string
    date: string
    workspaceId: string
    recurrence: ParsedRecurrence | null
    fallbackMonthly: boolean
  }): RecurringTemplate | null {
    const dayOfMonth = Number(input.date.slice(8, 10))
    const baseNote = input.note || (input.type === 'income' ? 'Recurring income' : 'Recurring expense')
    const amountMinor = toMinorUnits(input.amount)
    const amount = normalizeMajorAmount(input.amount)

    if (input.recurrence) {
      if (input.recurrence.cadence === 'weekly') {
        return {
          id: createId('rtpl'),
          workspaceId: input.workspaceId,
          type: input.type,
          amount,
          amountMinor,
          currencyCode: 'INR',
          category: input.category,
          note: baseNote,
          cadence: 'weekly',
          interval: input.recurrence.interval,
          weekday: input.recurrence.weekday,
          startDate: input.date,
          isActive: true,
        }
      }

      return {
        id: createId('rtpl'),
        workspaceId: input.workspaceId,
        type: input.type,
        amount,
        amountMinor,
        currencyCode: 'INR',
        category: input.category,
        note: baseNote,
        cadence: 'monthly',
        interval: 1,
        dayOfMonth,
        weekday: input.recurrence.weekday,
        nthWeekdayInMonth: input.recurrence.nthWeekdayInMonth,
        startDate: input.date,
        isActive: true,
      }
    }

    if (!input.fallbackMonthly) {
      return null
    }

    return {
      id: createId('rtpl'),
      workspaceId: input.workspaceId,
      type: input.type,
      amount,
      amountMinor,
      currencyCode: 'INR',
      category: input.category,
      note: baseNote,
      cadence: 'monthly',
      interval: 1,
      dayOfMonth,
      startDate: input.date,
      isActive: true,
    }
  }

  function findMatchingRecurringTemplate(template: RecurringTemplate): RecurringTemplate | null {
    return state.recurringTemplates.find((current) => {
      if (!current.isActive) {
        return false
      }

      return (
        current.workspaceId === template.workspaceId
        && current.type === template.type
        && getMonetaryMinor(current) === getMonetaryMinor(template)
        && current.category === template.category
        && current.note.toLowerCase() === template.note.toLowerCase()
        && current.cadence === template.cadence
        && current.interval === template.interval
        && (current.dayOfMonth ?? 0) === (template.dayOfMonth ?? 0)
        && (current.weekday ?? -1) === (template.weekday ?? -1)
        && (current.nthWeekdayInMonth ?? 0) === (template.nthWeekdayInMonth ?? 0)
      )
    }) ?? null
  }

  function submitTransaction(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()

    if (transactionDraft.amount <= 0) {
      return
    }

    const cleaned: Omit<Transaction, 'id' | 'workspaceId'> = {
      ...transactionDraft,
      amount: normalizeMajorAmount(Number(transactionDraft.amount)),
      amountMinor: toMinorUnits(Number(transactionDraft.amount)),
      currencyCode: 'INR',
      note: transactionDraft.note.trim(),
    }

    const categoryResult = resolveCategoryAndRules(cleaned.note, cleaned.category, true)
    const finalized = {
      ...cleaned,
      category: categoryResult.category,
    }
    const nextCategorySet = new Set(state.categories)
    nextCategorySet.add(finalized.category)

    if (editingId) {
      updateState({
        ...state,
        transactions: state.transactions.map((transaction: Transaction) =>
          transaction.id === editingId ? { ...finalized, id: editingId, workspaceId: state.activeWorkspaceId } : transaction,
        ),
        categories: Array.from(nextCategorySet),
        merchantCategoryRules: categoryResult.merchantRules,
      })
      setEditingId(null)
      return
    }

    const nextRecurringTemplates = [...state.recurringTemplates]
    let recurringTemplateId: string | undefined
    const newTemplate = buildRecurringTemplate({
      type: finalized.type,
      amount: finalized.amount,
      category: finalized.category,
      note: finalized.note,
      date: finalized.date,
      workspaceId: state.activeWorkspaceId,
      recurrence: draftRecurrence,
      fallbackMonthly: repeatMonthly,
    })

    if (newTemplate) {
      const matchingTemplate = findMatchingRecurringTemplate(newTemplate)
      if (matchingTemplate) {
        recurringTemplateId = matchingTemplate.id
      } else {
        nextRecurringTemplates.push(newTemplate)
        recurringTemplateId = newTemplate.id
      }
    }

    updateState({
      ...state,
      transactions: [{ ...finalized, id: createId('txn'), workspaceId: state.activeWorkspaceId, recurringTemplateId }, ...state.transactions],
      recurringTemplates: nextRecurringTemplates,
      categories: Array.from(nextCategorySet),
      merchantCategoryRules: categoryResult.merchantRules,
    })
    setTransactionDraft({
      type: 'expense',
      category: 'Food',
      amount: 0,
      amountMinor: 0,
      currencyCode: 'INR',
      date: new Date().toISOString().slice(0, 10),
      note: '',
    })
    setRepeatMonthly(false)
    setDraftRecurrence(null)
  }

  function addParsedTransactionFromText(inputText: string, fallbackDate?: string): boolean {
    const parsed = parseExpenseInput(inputText)
    if (!parsed) {
      return false
    }

    const resolved = resolveCategoryAndRules(parsed.description, parsed.category, true)
    const date = hasExplicitDateToken(inputText)
      ? parsed.date
      : (fallbackDate ?? new Date().toISOString().slice(0, 10))

    const nextCategorySet = new Set(state.categories)
    nextCategorySet.add(resolved.category)

    const nextRecurringTemplates = [...state.recurringTemplates]
    let recurringTemplateId: string | undefined
    const newTemplate = buildRecurringTemplate({
      type: parsed.type,
      amount: parsed.amount,
      category: resolved.category,
      note: parsed.description,
      date,
      workspaceId: state.activeWorkspaceId,
      recurrence: parsed.recurrence,
      fallbackMonthly: false,
    })

    if (newTemplate) {
      const matchingTemplate = findMatchingRecurringTemplate(newTemplate)
      if (matchingTemplate) {
        recurringTemplateId = matchingTemplate.id
      } else {
        nextRecurringTemplates.push(newTemplate)
        recurringTemplateId = newTemplate.id
      }
    }

    const newTransaction: Transaction = {
      id: createId('txn'),
      workspaceId: state.activeWorkspaceId,
      type: parsed.type,
      amount: normalizeMajorAmount(parsed.amount),
      amountMinor: toMinorUnits(parsed.amount),
      currencyCode: 'INR',
      category: resolved.category,
      date,
      note: parsed.description,
      recurringTemplateId,
    }

    updateState({
      ...state,
      transactions: [newTransaction, ...state.transactions],
      recurringTemplates: nextRecurringTemplates,
      categories: Array.from(nextCategorySet),
      merchantCategoryRules: resolved.merchantRules,
    })

    return true
  }

  function applyNlpToDraft(): void {
    if (!transactionDraft.note.trim()) {
      return
    }

    const parsed = parseExpenseInput(transactionDraft.note)
    if (!parsed) {
      return
    }

    const resolved = resolveCategoryAndRules(parsed.description, parsed.category)
    const date = hasExplicitDateToken(transactionDraft.note) ? parsed.date : transactionDraft.date

    setTransactionDraft((current) => ({
      ...current,
      type: parsed.type,
      category: resolved.category,
      amount: normalizeMajorAmount(parsed.amount),
      amountMinor: toMinorUnits(parsed.amount),
      currencyCode: 'INR',
      date,
      note: parsed.description,
    }))
    setDraftRecurrence(parsed.recurrence)
    if (parsed.recurrence) {
      setRepeatMonthly(false)
    }

    if (!state.categories.includes(resolved.category)) {
      updateState({
        ...state,
        categories: [...state.categories, resolved.category],
      })
    }
  }

  function quickAddFromNaturalText() {
    if (!quickAddInput.trim()) {
      return
    }

    const added = addParsedTransactionFromText(quickAddInput)
    if (added) {
      setQuickAddInput('')
    }
  }

  function deleteTransaction(id: string): void {
    updateState({
      ...state,
      transactions: state.transactions.filter((transaction: Transaction) => transaction.id !== id),
    })
    setSelectedTransactionIds((current) => current.filter((item) => item !== id))
  }

  function deleteSelectedTransactions(): void {
    if (selectedTransactionIds.length === 0) {
      return
    }

    const selectedSet = new Set(selectedTransactionIds)
    updateState({
      ...state,
      transactions: state.transactions.filter((transaction: Transaction) => !selectedSet.has(transaction.id)),
    })
    setSelectedTransactionIds([])
  }

  function deactivateRecurringTemplate(id: string): void {
    updateState({
      ...state,
      recurringTemplates: state.recurringTemplates.map((template) => (
        template.id === id ? { ...template, isActive: false } : template
      )),
    })
  }

  function toggleTransactionSelection(id: string): void {
    setSelectedTransactionIds((current) => (
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    ))
  }

  function handleInlineUpdate(id: string, field: keyof Transaction, value: any) {
    if (id === 'draft') {
      if (field === 'amount') {
        const amount = normalizeMajorAmount(Number(value))
        setTransactionDraft(prev => ({ ...prev, amount, amountMinor: toMinorUnits(amount), currencyCode: 'INR' }))
        return
      }

      setTransactionDraft(prev => ({ ...prev, [field]: value }))
      if (field === 'note') {
        setDraftRecurrence(null)
      }
      return
    }

    if (field === 'category') {
      const transaction = state.transactions.find((item) => item.id === id)
      const selectedCategory = String(value)
      const nextCategorySet = new Set(state.categories)
      nextCategorySet.add(selectedCategory)

      const nextRules = transaction
        ? learnMerchantCategoryRule({
          workspaceId: transaction.workspaceId,
          description: transaction.note,
          category: selectedCategory,
          rulesByWorkspace: state.merchantCategoryRules,
        })
        : state.merchantCategoryRules

      updateState({
        ...state,
        transactions: state.transactions.map(t => t.id === id ? { ...t, [field]: selectedCategory } : t),
        categories: Array.from(nextCategorySet),
        merchantCategoryRules: nextRules,
      })
      return
    }

    if (field === 'amount') {
      const amount = normalizeMajorAmount(Number(value))
      updateState({
        ...state,
        transactions: state.transactions.map(t => t.id === id ? { ...t, amount, amountMinor: toMinorUnits(amount), currencyCode: 'INR' } : t),
      })
      return
    }

    updateState({
      ...state,
      transactions: state.transactions.map(t => t.id === id ? { ...t, [field]: value } : t)
    })
  }

  function toggleEdit(id: string): void {
    if (editingId === id) {
      setEditingId(null)
    } else {
      setEditingId(id)
    }
  }

  function changeMonth(offset: number) {
    const next = new Date(calendarDate)
    next.setMonth(next.getMonth() + offset)
    setCalendarDate(next)
  }

  function analyzeDailyNote() {
    if (!selectedDate || !dailyNote.trim()) return

    const lines = dailyNote.split(/[,\n]/)
    const newTransactions: Transaction[] = []
    const nextCategorySet = new Set(state.categories)
    const nextRecurringTemplates = [...state.recurringTemplates]
    let nextRules = state.merchantCategoryRules

    lines.forEach(line => {
      const parsed = parseExpenseInput(line)
      if (!parsed) {
        return
      }

      const resolved = resolveCategoryFromMerchant({
        description: parsed.description,
        fallbackCategory: normalizeParsedCategory(parsed.category),
        workspaceId: state.activeWorkspaceId,
        rulesByWorkspace: nextRules,
      })
      const mappedCategory = normalizeParsedCategory(resolved.category)
      const date = hasExplicitDateToken(line) ? parsed.date : selectedDate

      nextRules = learnMerchantCategoryRule({
        workspaceId: state.activeWorkspaceId,
        description: parsed.description,
        category: mappedCategory,
        rulesByWorkspace: nextRules,
      })

      nextCategorySet.add(mappedCategory)
      let recurringTemplateId: string | undefined
      const maybeTemplate = buildRecurringTemplate({
        type: parsed.type,
        amount: parsed.amount,
        category: mappedCategory,
        note: parsed.description,
        date,
        workspaceId: state.activeWorkspaceId,
        recurrence: parsed.recurrence,
        fallbackMonthly: false,
      })
      if (maybeTemplate) {
        const matchingTemplate = findMatchingRecurringTemplate(maybeTemplate)
        if (matchingTemplate) {
          recurringTemplateId = matchingTemplate.id
        } else {
          nextRecurringTemplates.push(maybeTemplate)
          recurringTemplateId = maybeTemplate.id
        }
      }

      newTransactions.push({
        id: createId('txn'),
        type: parsed.type,
        category: mappedCategory,
        amount: normalizeMajorAmount(parsed.amount),
        amountMinor: toMinorUnits(parsed.amount),
        currencyCode: 'INR',
        date,
        note: parsed.description,
        workspaceId: state.activeWorkspaceId,
        recurringTemplateId,
      })
    })

    if (newTransactions.length > 0) {
      updateState({
        ...state,
        transactions: [...newTransactions, ...state.transactions],
        recurringTemplates: nextRecurringTemplates,
        categories: Array.from(nextCategorySet),
        merchantCategoryRules: nextRules,
      })
      setDailyNote('')
      setSelectedDate(null)
    }
  }

  async function handleFileImport(file: File) {
    setIsImporting(true)
    try {
      const results = await parseStatement(file)
      setImportPreview(results)
      setShowImporter(true)
    } catch (err) {
      alert('Error parsing statement: ' + (err as Error).message)
    } finally {
      setIsImporting(false)
    }
  }

  function confirmImport() {
    if (importPreview.length === 0) return

    let nextRules = state.merchantCategoryRules
    const nextCategorySet = new Set(state.categories)

    const newTransactions: Transaction[] = importPreview.map((pt: any) => {
      const fallbackCategory = pt.category || (pt.type === 'income' ? 'Other' : 'Other')
      const resolved = resolveCategoryFromMerchant({
        description: pt.note || 'Imported Transaction',
        fallbackCategory,
        workspaceId: state.activeWorkspaceId,
        rulesByWorkspace: nextRules,
      })

      const finalCategory = normalizeParsedCategory(resolved.category)
      nextCategorySet.add(finalCategory)
      nextRules = learnMerchantCategoryRule({
        workspaceId: state.activeWorkspaceId,
        description: pt.note || 'Imported Transaction',
        category: finalCategory,
        rulesByWorkspace: nextRules,
      })

      return {
        id: createId('txn'),
        workspaceId: state.activeWorkspaceId,
        type: pt.type,
        amount: normalizeMajorAmount(Number(pt.amount)),
        amountMinor: toMinorUnits(Number(pt.amount)),
        currencyCode: 'INR',
        category: finalCategory,
        date: pt.date,
        note: pt.note || 'Imported Transaction',
      }
    })

    updateState({
      ...state,
      transactions: [...newTransactions, ...state.transactions],
      categories: Array.from(nextCategorySet),
      merchantCategoryRules: nextRules,
    })
    setImportPreview([])
    setShowImporter(false)
  }

  function analyzeImportedTransactions() {
    const analyzed = importPreview.map(pt => {
      const fallbackCategory = pt.type === 'income' ? 'Other' : 'Other'
      const resolved = resolveCategoryFromMerchant({
        description: pt.note,
        fallbackCategory,
        workspaceId: state.activeWorkspaceId,
        rulesByWorkspace: state.merchantCategoryRules,
      })

      return { ...pt, category: normalizeParsedCategory(resolved.category) }
    })
    setImportPreview(analyzed as any) // We use 'any' briefly to handle the added category field in preview
  }

  function handleManualPaste() {
    if (!manualPaste.trim()) return
    // Create a dummy file object or just parse the text
    const lines = manualPaste.split('\n')
    const transactions: any[] = []
    lines.forEach(line => {
      const dateMatch = line.match(/(\d{1,4}[\/\-]\d{1,2}[\/\-]\d{2,4})/)
      const amountMatch = line.match(/(-?[\d,]+(\.\d{1,2})?)/)
      if (dateMatch && amountMatch) {
        const amount = parseFloat(amountMatch[0].replace(/,/g, ''))
        transactions.push({
          date: dateMatch[0], // Simplified
          amount: Math.abs(amount),
          type: amount < 0 ? 'expense' : 'income',
          note: line.replace(dateMatch[0], '').replace(amountMatch[0], '').trim() || 'Pasted Txn'
        })
      }
    })
    setImportPreview(transactions)
    setManualPaste('')
  }

  function submitBudget(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()

    if (budgetDraft.limit <= 0) {
      return
    }

    const duplicate = state.budgets.find(
      (budget: Budget) =>
        budget.workspaceId === state.activeWorkspaceId &&
        budget.month === budgetDraft.month &&
        budget.category === budgetDraft.category,
    )

    if (duplicate) {
      updateState({
        ...state,
        budgets: state.budgets.map((budget: Budget) =>
          budget.id === duplicate.id
            ? {
              ...budget,
              limit: normalizeMajorAmount(Number(budgetDraft.limit)),
              limitMinor: toMinorUnits(Number(budgetDraft.limit)),
              currencyCode: 'INR',
            }
            : budget,
        ),
      })
      return
    }

    updateState({
      ...state,
      budgets: [
        ...state.budgets,
        {
          ...budgetDraft,
          limit: normalizeMajorAmount(Number(budgetDraft.limit)),
          limitMinor: toMinorUnits(Number(budgetDraft.limit)),
          currencyCode: 'INR',
          id: createId('budget'),
          workspaceId: state.activeWorkspaceId,
        },
      ],
    })
  }

  function deleteBudget(id: string): void {
    updateState({
      ...state,
      budgets: state.budgets.filter((budget: Budget) => budget.id !== id),
    })
  }

  function submitAccount(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (!accountDraft.name) return

    const normalizedBalance = normalizeMajorAmount(Number(accountDraft.details.balance ?? 0))

    updateState({
      ...state,
      accounts: [
        ...state.accounts,
        {
          ...accountDraft,
          details: {
            ...accountDraft.details,
            balance: normalizedBalance,
            balanceMinor: toMinorUnits(normalizedBalance),
            currencyCode: 'INR',
          },
          id: createId('acc'),
        },
      ]
    })
    setAccountDraft({ name: '', type: 'card', details: { bankName: '', lastFour: '', interestRate: 0, dueDate: '', balance: 0 } })
  }

  function deleteAccount(id: string): void {
    updateState({ ...state, accounts: state.accounts.filter((a: FinancialAccount) => a.id !== id) })
  }

  function processChatMessage(text: string) {
    const lower = text.toLowerCase()
    const userMsg = { role: 'user' as const, text }

    // Simple NL Processor
    // Regex: add (expense|income) ([0-9]+) for (.*) in (.*)
    const txnMatch = lower.match(/add (expense|income) (\d+(\.\d+)?) for (.*?) in (.*)/)
    if (txnMatch) {
      const [, type, amountStr, , categoryName, workspaceName] = txnMatch
      const amount = parseFloat(amountStr)
      const workspace = state.workspaces.find((w: Workspace) => w.name.toLowerCase() === workspaceName.toLowerCase())

      if (!workspace) {
        setChatMessages(prev => [...prev, userMsg, { role: 'ai', text: `I couldn't find a workspace named "${workspaceName}".` }])
        return
      }

      const newTxn: Transaction = {
        id: createId('txn'),
        workspaceId: workspace.id,
        type: type as TransactionType,
        amount: normalizeMajorAmount(amount),
        amountMinor: toMinorUnits(amount),
        currencyCode: 'INR',
        category: categoryName.charAt(0).toUpperCase() + categoryName.slice(1),
        date: new Date().toISOString().slice(0, 10),
        note: 'Added via Chat'
      }

      const nextCategorySet = new Set(state.categories)
      nextCategorySet.add(newTxn.category)
      updateState({ ...state, transactions: [...state.transactions, newTxn], categories: Array.from(nextCategorySet) })
      setChatMessages((prev: { role: 'ai' | 'user'; text: string }[]) => [...prev, userMsg, { role: 'ai', text: `Done! Added ${type} of ${formatCurrency(amount)} to ${workspace.name}.` }])
      return
    }

    // Create folder logic
    const folderMatch = lower.match(/(create|add) (folder|workspace) (.*)/)
    if (folderMatch) {
      const name = folderMatch[3].trim()
      const newWs = { id: createId('ws'), name, type: 'other' as const }
      updateState({ ...state, workspaces: [...state.workspaces, newWs] })
      setChatMessages((prev: { role: 'ai' | 'user'; text: string }[]) => [...prev, userMsg, { role: 'ai', text: `Created new folder: ${name}.` }])
      return
    }

    const parsed = parseExpenseInput(text)
    if (parsed) {
      const resolved = resolveCategoryAndRules(parsed.description, parsed.category, true)
      const date = hasExplicitDateToken(text) ? parsed.date : new Date().toISOString().slice(0, 10)
      const nextCategorySet = new Set(state.categories)
      nextCategorySet.add(resolved.category)

      const nextRecurringTemplates = [...state.recurringTemplates]
      let recurringTemplateId: string | undefined
      const maybeTemplate = buildRecurringTemplate({
        type: parsed.type,
        amount: parsed.amount,
        category: resolved.category,
        note: parsed.description,
        date,
        workspaceId: state.activeWorkspaceId,
        recurrence: parsed.recurrence,
        fallbackMonthly: false,
      })
      if (maybeTemplate) {
        const matchingTemplate = findMatchingRecurringTemplate(maybeTemplate)
        if (matchingTemplate) {
          recurringTemplateId = matchingTemplate.id
        } else {
          nextRecurringTemplates.push(maybeTemplate)
          recurringTemplateId = maybeTemplate.id
        }
      }

      const newTxn: Transaction = {
        id: createId('txn'),
        workspaceId: state.activeWorkspaceId,
        type: parsed.type,
        amount: normalizeMajorAmount(parsed.amount),
        amountMinor: toMinorUnits(parsed.amount),
        currencyCode: 'INR',
        category: resolved.category,
        date,
        note: parsed.description,
        recurringTemplateId,
      }

      updateState({
        ...state,
        transactions: [newTxn, ...state.transactions],
        recurringTemplates: nextRecurringTemplates,
        categories: Array.from(nextCategorySet),
        merchantCategoryRules: resolved.merchantRules,
      })

      const recurrenceText = maybeTemplate ? ` (${toRecurrenceLabel(maybeTemplate)})` : ''

      setChatMessages((prev: { role: 'ai' | 'user'; text: string }[]) => [
        ...prev,
        userMsg,
        {
          role: 'ai',
          text: `Added ${parsed.type} ${formatCurrency(parsed.amount)} under ${resolved.category} for ${newTxn.date}${recurrenceText}.`,
        },
      ])
      return
    }

    setChatMessages((prev: { role: 'ai' | 'user'; text: string }[]) => [...prev, userMsg, { role: 'ai', text: "I couldn't parse that yet. Try 'Dinner 450 at 9pm', 'Bonus 5000 tomorrow', or 'Create folder Vacation'." }])
  }

  function editTransactionFromCalendar(transactionId: string): void {
    setSelectedDate(null)
    setShowCalendar(false)
    setView('transactions')
    setEditingId(transactionId)
  }

  async function handleAuthSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setAuthError(null)

    if (!authForm.email || !authForm.password) {
      setAuthError('Email and password are required')
      return
    }

    try {
      const session = authMode === 'login'
        ? await login(authForm.email, authForm.password)
        : await signup(authForm.email, authForm.password)

      setAccessToken(session.accessToken)
      setAuthUser(session.user)

      let snapshot = await getSnapshot(session.accessToken)
      if (!snapshot) {
        if (legacyLocalState.transactions.length > 0) {
          await importSnapshot(session.accessToken, legacyLocalState, false)
          snapshot = legacyLocalState
        } else {
          snapshot = INITIAL_STATE
          await saveSnapshot(session.accessToken, snapshot)
        }
      }

      const synced = syncRecurringTransactions(snapshot)
      setState(synced)
      setDidImportLocalData(true)
      setAuthStatus('authenticated')
      setAuthError(null)
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Authentication failed')
    }
  }

  async function handleLogout(): Promise<void> {
    try {
      await logout()
    } catch {
      // Ignore logout API failures and clear local auth state regardless.
    }

    setAccessToken(null)
    setAuthUser(null)
    setAuthStatus('unauthenticated')
    setState(INITIAL_STATE)
  }

  if (authStatus === 'loading') {
    return (
      <div className="app-shell">
        <section className="panel auth-panel">
          <h2>Connecting to Thogai Cloud...</h2>
          <p className="text-muted">Checking your secure session.</p>
        </section>
      </div>
    )
  }

  if (authStatus !== 'authenticated') {
    return (
      <div className="app-shell">
        <section className="panel auth-panel">
          <h2>{authMode === 'login' ? 'Login' : 'Create Account'}</h2>
          <p className="text-muted">API-only mode is active. Sign in to access your data.</p>
          <form className="auth-form" onSubmit={handleAuthSubmit}>
            <label>
              Email
              <input
                type="email"
                value={authForm.email}
                onChange={(event) => setAuthForm((current) => ({ ...current, email: event.target.value }))}
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                value={authForm.password}
                onChange={(event) => setAuthForm((current) => ({ ...current, password: event.target.value }))}
                required
                minLength={8}
              />
            </label>
            {authError && <p className="auth-error">{authError}</p>}
            <button type="submit" className="button-primary">
              {authMode === 'login' ? 'Login' : 'Sign Up'}
            </button>
          </form>
          <button
            type="button"
            className="text-button"
            onClick={() => setAuthMode((current) => (current === 'login' ? 'signup' : 'login'))}
          >
            {authMode === 'login' ? 'Need an account? Sign up' : 'Already have an account? Login'}
          </button>
        </section>
      </div>
    )
  }

  return (
    <div className="app-shell">
      <header className="hero">
        <div className="workspace-selector">
          {state.workspaces.map((ws) => (
            <button
              key={ws.id}
              className={`ws-pill ${state.activeWorkspaceId === ws.id ? 'active' : ''}`}
              onClick={() => setActiveWorkspace(ws.id)}
            >
              {ws.name}
            </button>
          ))}
        </div>
        <p className="eyebrow">Local-first money journal • {activeWorkspace.name}</p>
        <div className="row-between auth-status-row">
          <span className="text-muted sm">Signed in as {authUser?.email}</span>
          <div className="row-center gap-1">
            {isPersisting && <span className="text-muted sm">Saving...</span>}
            <button type="button" className="text-button" onClick={handleLogout}>Logout</button>
          </div>
        </div>
        <h1>Ledger Bloom</h1>
        <p className="hero-copy">
          Track cash flow, stay ahead of category budgets, and understand where your money moves each month.
        </p>
        <nav className="tabs" aria-label="Main navigation">
          {(['dashboard', 'transactions', 'budgets', 'accounts', 'reports', 'chatbot'] as View[]).map((item) => (
            <button
              key={item}
              type="button"
              className={view === item ? 'tab active' : 'tab'}
              onClick={() => setView(item)}
            >
              {item === 'chatbot' ? '🤖 AI' : item}
            </button>
          ))}
        </nav>
      </header>

      <main>
        {view === 'dashboard' && (
          <section className="panel">
            <div className="kpi-grid">
              <article className="kpi-card income">
                <h2>Income</h2>
                <p>{formatCurrency(totals.income)}</p>
              </article>
              <article className="kpi-card expense">
                <h2>Expenses</h2>
                <p>{formatCurrency(totals.expense)}</p>
              </article>
              <article className="kpi-card net">
                <h2>Net</h2>
                <p>{formatCurrency(totals.net)}</p>
              </article>
            </div>

            <div className="chart-card stagger-one">
              <h2>Six-Month Trend</h2>
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={monthlySeries}>
                  <XAxis dataKey="month" />
                  <YAxis />
                  <Tooltip formatter={(value) => formatCurrency(Number(value ?? 0))} />
                  <Legend />
                  <Line type="monotone" dataKey="income" stroke="#0f766e" strokeWidth={3} dot={false} />
                  <Line type="monotone" dataKey="expense" stroke="#ea580c" strokeWidth={3} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="chart-card stagger-two">
              <div className="row-between">
                <h2>Expense Mix</h2>
                <input
                  type="month"
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                  className="month-input"
                />
              </div>
              {categoryBreakdown.length === 0 ? (
                <p className="empty">No expenses logged for this month yet.</p>
              ) : (
                <ResponsiveContainer width="100%" height={300}>
                  <PieChart>
                    <Pie
                      data={categoryBreakdown}
                      dataKey="amount"
                      nameKey="category"
                      outerRadius={108}
                      label={({ name }) => String(name ?? '')}
                    >
                      {categoryBreakdown.map((entry) => (
                        <Cell key={entry.category} fill={getCategoryColor(entry.category)} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value) => formatCurrency(Number(value ?? 0))} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>
        )}

        {view === 'transactions' && (
          <section className="panel">
            <div className="row-between mb-2">
              <div className="row-center gap-2">
                <h2 className="panel-title">Transactions</h2>
                <div className="view-toggle">
                  <button
                    className={!showCalendar ? 'toggle-btn active' : 'toggle-btn'}
                    onClick={() => setShowCalendar(false)}
                  >
                    List
                  </button>
                  <button
                    className={showCalendar ? 'toggle-btn active' : 'toggle-btn'}
                    onClick={() => setShowCalendar(true)}
                  >
                    Calendar
                  </button>
                </div>
                <label className="button-secondary sm row-center gap-1 cursor-pointer">
                  <span>📥 Import Statement</span>
                  <input
                    type="file"
                    accept=".pdf,.csv,.xlsx,.xls"
                    className="hidden-input"
                    onChange={e => e.target.files?.[0] && handleFileImport(e.target.files[0])}
                    disabled={isImporting}
                  />
                </label>
                {isImporting && <span className="text-muted sm animate-pulse">Parsing...</span>}
                {workspaceRecurringTemplates.length > 0 && (
                  <span className="recurring-count">🔁 {workspaceRecurringTemplates.length} recurring active</span>
                )}
              </div>
            </div>

            {!showCalendar ? (
              <article className="table-card overflow-auto">
                <div className="quick-add-nlp mb-2">
                  <input
                    placeholder="Quick add: Dinner 450 at 9pm or Bonus 5000 tomorrow"
                    value={quickAddInput}
                    onChange={(event) => setQuickAddInput(event.target.value)}
                  />
                  <button type="button" className="button-primary sm" onClick={quickAddFromNaturalText}>
                    Smart Add
                  </button>
                </div>
                <div className="filter-grid mb-2">
                  <input
                    placeholder="Search note/category"
                    value={filters.search}
                    onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))}
                  />
                  <select
                    value={filters.type}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        type: event.target.value as TransactionFilters['type'],
                      }))
                    }
                  >
                    <option value="all">All types</option>
                    <option value="income">Income</option>
                    <option value="expense">Expense</option>
                  </select>
                  <select
                    value={filters.category}
                    onChange={(event) => setFilters((current) => ({ ...current, category: event.target.value }))}
                  >
                    <option value="all">All categories</option>
                    {categories.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                  {selectedTransactionIds.length > 0 && (
                    <button
                      type="button"
                      className="button-secondary sm"
                      onClick={deleteSelectedTransactions}
                    >
                      Delete Selected ({selectedTransactionIds.length})
                    </button>
                  )}
                </div>

                {workspaceRecurringTemplates.length > 0 && (
                  <div className="recurring-list mb-2">
                    {workspaceRecurringTemplates.map((template) => (
                      <div key={template.id} className="recurring-item">
                        <span>
                          {template.note || template.category} • {template.type} • {formatCurrency(fromMinorUnits(getMonetaryMinor(template)))} • {toRecurrenceLabel(template)}
                        </span>
                        <button
                          type="button"
                          className="text-button danger sm"
                          onClick={() => deactivateRecurringTemplate(template.id)}
                        >
                          Stop
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="table-wrap">
                  <table className="transaction-table editable-table">
                    <thead>
                      <tr>
                        <th />
                        <th>Date</th>
                        <th>Repeat</th>
                        <th>Type</th>
                        <th>Category</th>
                        <th>Note</th>
                        <th>Amount</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {/* Quick Add Row */}
                      <tr className="quick-add-row">
                        <td />
                        <td><input type="date" value={transactionDraft.date} onChange={e => handleInlineUpdate('draft', 'date', e.target.value)} /></td>
                        <td />
                        <td>
                          <select value={transactionDraft.type} onChange={e => {
                            const nextType = e.target.value as TransactionType
                            handleInlineUpdate('draft', 'type', nextType)
                            handleInlineUpdate('draft', 'category', nextType === 'income' ? 'Salary' : 'Food')
                          }}>
                            <option value="expense">Expense</option>
                            <option value="income">Income</option>
                          </select>
                        </td>
                        <td>
                          <select value={transactionDraft.category} onChange={e => handleInlineUpdate('draft', 'category', e.target.value)}>
                            {categories.map(c => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </td>
                        <td><input placeholder="Add note..." value={transactionDraft.note} onChange={e => handleInlineUpdate('draft', 'note', e.target.value)} /></td>
                        <td><input type="number" placeholder="0.00" value={transactionDraft.amount || ''} onChange={e => handleInlineUpdate('draft', 'amount', Number(e.target.value))} /></td>
                        <td>
                          <div className="row-gap">
                            <button type="button" onClick={applyNlpToDraft} className="button-secondary sm">Smart</button>
                            <button onClick={(e: any) => submitTransaction(e)} className="button-primary sm">Add</button>
                          </div>
                          <label className="repeat-toggle">
                            <input
                              type="checkbox"
                              checked={repeatMonthly}
                              onChange={(event) => setRepeatMonthly(event.target.checked)}
                              disabled={Boolean(draftRecurrence)}
                            />
                            Repeat monthly
                          </label>
                          {draftRecurrence && (
                            <p className="repeat-hint">Detected recurrence: {draftRecurrence.sourceText}</p>
                          )}
                        </td>
                      </tr>

                      {filteredTransactions
                        .slice()
                        .sort((a, b) => (a.date < b.date ? 1 : -1))
                        .map((t) => {
                          const isEditing = editingId === t.id
                          return (
                            <tr key={t.id} className={isEditing ? 'editing-row' : ''}>
                              <td>
                                <input
                                  type="checkbox"
                                  checked={selectedTransactionIds.includes(t.id)}
                                  onChange={() => toggleTransactionSelection(t.id)}
                                />
                              </td>
                              <td>
                                {isEditing ?
                                  <input type="date" value={t.date} onChange={e => handleInlineUpdate(t.id, 'date', e.target.value)} />
                                  : t.date}
                              </td>
                              <td>
                                {t.recurringTemplateId ? <span className="recurring-indicator">🔁</span> : <span className="text-muted sm">-</span>}
                              </td>
                              <td>
                                {isEditing ?
                                  <select value={t.type} onChange={e => handleInlineUpdate(t.id, 'type', e.target.value as any)}>
                                    <option value="income">Income</option>
                                    <option value="expense">Expense</option>
                                  </select>
                                  : <span className={t.type === 'income' ? 'pill income' : 'pill expense'}>{t.type}</span>}
                              </td>
                              <td>
                                {isEditing ?
                                  <select value={t.category} onChange={e => handleInlineUpdate(t.id, 'category', e.target.value)}>
                                    {categories.map(c => <option key={c} value={c}>{c}</option>)}
                                  </select>
                                  : <span className="category-chip" style={{ backgroundColor: withAlpha(getCategoryColor(t.category), 0.16), color: getCategoryColor(t.category) }}>{t.category}</span>}
                              </td>
                              <td>
                                {isEditing ?
                                  <input value={t.note} onChange={e => handleInlineUpdate(t.id, 'note', e.target.value)} />
                                  : t.note || '-'}
                              </td>
                              <td className={`amount ${t.type}`}>
                                {isEditing ?
                                  <input type="number" value={getTransactionAmount(t)} onChange={e => handleInlineUpdate(t.id, 'amount', Number(e.target.value))} />
                                  : formatCurrency(getTransactionAmount(t))}
                              </td>
                              <td>
                                <div className="row-gap">
                                  <button
                                    type="button"
                                    className="text-button"
                                    onClick={() => toggleEdit(t.id)}
                                  >
                                    {isEditing ? 'Done' : 'Edit'}
                                  </button>
                                  <button
                                    type="button"
                                    className="text-button danger"
                                    onClick={() => deleteTransaction(t.id)}
                                  >
                                    Del
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                    </tbody>
                  </table>
                </div>
              </article>
            ) : (
              <article className="calendar-card">
                <div className="row-between mb-2">
                  <div className="row-center gap-2">
                    <div className="view-toggle sm">
                      <button
                        className={`toggle-btn ${calendarScale === 'month' ? 'active' : ''}`}
                        onClick={() => setCalendarScale('month')}
                      >
                        Month
                      </button>
                      <button
                        className={`toggle-btn ${calendarScale === 'year' ? 'active' : ''}`}
                        onClick={() => setCalendarScale('year')}
                      >
                        Year
                      </button>
                    </div>
                    <div className="row-center gap-1">
                      <button className="button-secondary sm" onClick={() => changeMonth(calendarScale === 'month' ? -1 : -12)}>Prev</button>
                      <h3 className="month-display">
                        {calendarScale === 'month'
                          ? calendarDate.toLocaleString('default', { month: 'long', year: 'numeric' })
                          : calendarDate.getFullYear()}
                      </h3>
                      <button className="button-secondary sm" onClick={() => changeMonth(calendarScale === 'month' ? 1 : 12)}>Next</button>
                    </div>
                  </div>
                  <div className="summary-badge expense">
                    {calendarScale === 'month' ? 'Month' : 'Year'} Total: {formatCurrency(calendarScale === 'month' ? scaleTotals.month : scaleTotals.year)}
                  </div>
                </div>

                {calendarScale === 'month' ? (
                  <div className="calendar-grid">
                    {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => (
                      <div key={d} className="calendar-header">{d}</div>
                    ))}
                    {(() => {
                      const year = calendarDate.getFullYear()
                      const month = calendarDate.getMonth()
                      const firstDay = new Date(year, month, 1).getDay()
                      const daysInMonth = new Date(year, month + 1, 0).getDate()

                      const cells = []
                      // Empty cells for padding
                      for (let i = 0; i < firstDay; i++) {
                        cells.push(<div key={`empty-${i}`} className="calendar-day empty" />)
                      }

                      for (let d = 1; d <= daysInMonth; d++) {
                        const dayStr = `${year}-${(month + 1).toString().padStart(2, '0')}-${d.toString().padStart(2, '0')}`
                        const dayTxns = workspaceTransactions.filter(t => t.date === dayStr)
                        cells.push(
                          <div key={dayStr} className="calendar-day" onClick={() => setSelectedDate(dayStr)}>
                            <span className="day-number">{d}</span>
                            <div className="day-txns">
                              {dayTxns.slice(0, 3).map(t => (
                                <div key={t.id} className={`day-txn-tag ${t.type}`}>
                                  {formatCurrency(getTransactionAmount(t))}
                                </div>
                              ))}
                              {dayTxns.length > 3 && <div className="more-count">+{dayTxns.length - 3}</div>}
                            </div>
                          </div>
                        )
                      }
                      return cells
                    })()}
                  </div>
                ) : (
                  <div className="year-grid">
                    {Array.from({ length: 12 }, (_, i) => {
                      const mDate = new Date(calendarDate.getFullYear(), i, 1)
                      const mAmount = scaleTotals.months[i]
                      return (
                        <div
                          key={i}
                          className={`month-summary-card ${mDate.getMonth() === new Date().getMonth() && mDate.getFullYear() === new Date().getFullYear() ? 'current' : ''}`}
                          onClick={() => {
                            setCalendarDate(mDate)
                            setCalendarScale('month')
                          }}
                        >
                          <span className="month-name">{mDate.toLocaleString('default', { month: 'short' })}</span>
                          <span className="month-amount">{formatCurrency(mAmount)}</span>
                          <div className="progress-bar-wrap sm">
                            <div className="progress-bar expense" style={{ width: `${Math.min(100, (mAmount / (scaleTotals.year / 12 || 1)) * 100)}%` }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {selectedDate && (
                  <div className="day-detail-overlay" onClick={() => setSelectedDate(null)}>
                    <div className="day-detail-modal" onClick={e => e.stopPropagation()}>
                      <div className="row-between mb-1">
                        <h3>Entries for {selectedDate}</h3>
                        <button className="text-button" onClick={() => setSelectedDate(null)}>Close</button>
                      </div>

                      {(() => {
                        const dayTxns = workspaceTransactions.filter((t: Transaction) => t.date === selectedDate)
                        return (
                          <div className="modal-txn-list">
                            {dayTxns.length === 0 ? (
                              <div className="modal-empty">No transactions yet for this day.</div>
                            ) : (
                              dayTxns.map((t: Transaction) => (
                                <div key={t.id} className="modal-txn-item">
                                  <div className="modal-txn-info">
                                    <span className="modal-txn-note">{t.note}</span>
                                    <span className="category-chip modal" style={{ backgroundColor: withAlpha(getCategoryColor(t.category), 0.16), color: getCategoryColor(t.category) }}>{t.category}</span>
                                  </div>
                                  <div className="modal-txn-actions">
                                    <div className={`modal-txn-amt ${t.type}`}>
                                      {t.type === 'expense' ? '-' : '+'}{formatCurrency(getTransactionAmount(t))}
                                    </div>
                                    <button type="button" className="text-button sm" onClick={() => editTransactionFromCalendar(t.id)}>Edit</button>
                                    <button type="button" className="text-button danger sm" onClick={() => deleteTransaction(t.id)}>Del</button>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        )
                      })()}

                      <p className="text-muted mb-1" style={{ fontSize: '0.9rem', fontWeight: 600 }}>✨ Add more via AI</p>
                      <textarea
                        className="day-textarea"
                        placeholder="Ex: Breakfast 15, Taxi 20, Salary 3000..."
                        value={dailyNote}
                        onChange={e => setDailyNote(e.target.value)}
                        rows={4}
                      />
                      <div className="row-gap mt-1">
                        <button className="button-primary w-full" onClick={analyzeDailyNote}>
                          Analyze & Save
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            )}

            {showImporter && (
              <div className="day-detail-overlay" onClick={() => setShowImporter(false)}>
                <div className="day-detail-modal lg" onClick={e => e.stopPropagation()}>
                  <div className="row-between mb-2">
                    <div style={{ flex: 1 }}>
                      <h3 style={{ margin: 0 }}>Imported {importPreview.length} Transactions</h3>
                      <p className="text-muted" style={{ margin: '0.25rem 0 0 0', fontSize: '0.9rem' }}>
                        {importPreview.length === 0
                          ? "We couldn't find any entries. Try pasting raw text below?"
                          : "Review these entries before adding them to your calendar."}
                      </p>
                    </div>
                    <div className="row-center gap-1">
                      {importPreview.length > 0 && (
                        <button className="button-secondary sm" onClick={analyzeImportedTransactions}>
                          🪄 Analyse Categories
                        </button>
                      )}
                      <button className="text-button" onClick={() => setShowImporter(false)}>Close</button>
                    </div>
                  </div>

                  {importPreview.length === 0 ? (
                    <div className="manual-paste-area" style={{ border: '1px dashed var(--border)', padding: '1rem', borderRadius: '8px', background: 'rgba(255,255,255,0.05)' }}>
                      <textarea
                        className="day-textarea"
                        placeholder="Paste statement rows here... Ex: 01-Jan Coffee 50.00"
                        value={manualPaste}
                        onChange={e => setManualPaste(e.target.value)}
                        rows={10}
                      />
                      <div className="row-gap mt-1">
                        <button className="button-primary w-full" onClick={handleManualPaste} disabled={!manualPaste.trim()}>
                          Parse Pasted Text
                        </button>
                      </div>
                      <div className="text-muted sm mt-2" style={{ textAlign: 'center' }}>
                        💡 Tip: If file upload fails, pasting the rows directly handles complex layouts better!
                      </div>
                    </div>
                  ) : (
                    <div className="import-preview-list">
                      <table className="transaction-table sm">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Note</th>
                            <th className="text-right">Amount</th>
                            <th>Category</th>
                            <th>Type</th>
                          </tr>
                        </thead>
                        <tbody>
                          {importPreview.map((pt: any, i) => (
                            <tr key={i}>
                              <td>{pt.date}</td>
                              <td>{pt.note}</td>
                              <td className={`amount ${pt.type} text-right`}>{formatCurrency(pt.amount)}</td>
                              <td>{pt.category || <span className="text-muted sm">Unset</span>}</td>
                              <td><span className={`pill ${pt.type}`}>{pt.type}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="row-gap mt-2">
                    <button
                      className="button-primary w-full"
                      onClick={confirmImport}
                      disabled={importPreview.length === 0}
                    >
                      {importPreview.length > 0 ? `Add ${importPreview.length} Transactions` : 'Ready to Import'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {view === 'budgets' && (
          <section className="panel">
            <div className="split-grid">
              <article className="form-card">
                <h2>Category Budgets</h2>
                <form onSubmit={submitBudget} className="form-grid">
                  <label>
                    Month
                    <input
                      type="month"
                      value={budgetDraft.month}
                      onChange={(event) =>
                        setBudgetDraft((current) => ({
                          ...current,
                          month: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label>
                    Category
                    <select
                      value={budgetDraft.category}
                      onChange={(event) =>
                        setBudgetDraft((current) => ({ ...current, category: event.target.value }))
                      }
                    >
                      {categories.map((category) => (
                        <option key={category} value={category}>
                          {category}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Limit
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={budgetDraft.limit || ''}
                      onChange={(event) =>
                        setBudgetDraft((current) => ({ ...current, limit: normalizeMajorAmount(Number(event.target.value)) }))
                      }
                    />
                  </label>
                  <button type="submit" className="button-primary">
                    Save budget
                  </button>
                </form>
              </article>

              <article className="table-card">
                <div className="row-between">
                  <h2>Budget health</h2>
                  <input
                    className="month-input"
                    type="month"
                    value={month}
                    onChange={(event) => setMonth(event.target.value)}
                  />
                </div>

                {budgetProgress.length === 0 ? (
                  <p className="empty">No budgets set for this month yet.</p>
                ) : (
                  <div className="budget-list">
                    {budgetProgress.map((budget) => (
                      <article key={budget.id} className="budget-item">
                        <div className="row-between">
                          <h3>{budget.category}</h3>
                          <button
                            type="button"
                            className="text-button danger"
                            onClick={() => deleteBudget(budget.id)}
                          >
                            Delete
                          </button>
                        </div>
                        <div className="row-between">
                          <p>
                            {formatCurrency(budget.spent)} of {formatCurrency(budget.limit)}
                          </p>
                          <p className={budget.isOver ? 'over' : 'within'}>
                            {budget.isOver
                              ? `${formatCurrency(Math.abs(budget.remaining))} over`
                              : `${formatCurrency(budget.remaining)} left`}
                          </p>
                        </div>
                        <div className="meter" role="presentation">
                          <span
                            style={{
                              width: `${Math.min(budget.percentUsed, 100)}%`,
                              background: budget.isOver ? '#be123c' : '#0f766e',
                            }}
                          />
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </article>
            </div>
          </section>
        )}

        {view === 'reports' && (
          <section className="panel">
            <article className="table-card">
              <div className="row-between">
                <h2>Monthly report</h2>
                <input
                  className="month-input"
                  type="month"
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                />
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Spend</th>
                    <th>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {categoryBreakdown.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="empty-cell">
                        No data yet for this month.
                      </td>
                    </tr>
                  ) : (
                    categoryBreakdown.map((row) => {
                      const share = categoryTotal > 0 ? Math.round((row.amount / categoryTotal) * 100) : 0
                      return (
                        <tr key={row.category}>
                          <td>{row.category}</td>
                          <td>{formatCurrency(row.amount)}</td>
                          <td>{share}%</td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </article>
          </section>
        )}
        {view === 'accounts' && (
          <section className="panel">
            <div className="split-grid">
              <article className="form-card">
                <h2>Manage Accounts</h2>
                <form onSubmit={submitAccount} className="form-grid">
                  <label>
                    Account Name
                    <input value={accountDraft.name} onChange={e => setAccountDraft({ ...accountDraft, name: e.target.value })} placeholder="Shared Credit Card" />
                  </label>
                  <label>
                    Type
                    <select value={accountDraft.type} onChange={e => setAccountDraft({ ...accountDraft, type: e.target.value as any })}>
                      <option value="card">Card</option>
                      <option value="loan">Loan</option>
                      <option value="savings">Savings</option>
                      <option value="deposit">Deposit</option>
                    </select>
                  </label>
                  <label>
                    Bank Name
                    <input value={accountDraft.details.bankName} onChange={e => setAccountDraft({ ...accountDraft, details: { ...accountDraft.details, bankName: e.target.value } })} />
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <label>
                      Balance / Limit
                      <input type="number" value={accountDraft.details.balance || ''} onChange={e => setAccountDraft({ ...accountDraft, details: { ...accountDraft.details, balance: normalizeMajorAmount(Number(e.target.value)) } })} />
                    </label>
                    <label>
                      Last 4 Digits
                      <input maxLength={4} value={accountDraft.details.lastFour} onChange={e => setAccountDraft({ ...accountDraft, details: { ...accountDraft.details, lastFour: e.target.value } })} />
                    </label>
                  </div>
                  <button type="submit" className="button-primary">Add Account</button>
                </form>
              </article>
              <article className="table-card">
                <h2>Your Accounts</h2>
                <div className="accounts-grid">
                  {state.accounts.map(acc => (
                    <div key={acc.id} className={`account-card ${acc.type}`}>
                      <div className="row-between">
                        <span className="account-type">{acc.type}</span>
                        <button onClick={() => deleteAccount(acc.id)} className="text-button danger" style={{ color: acc.type === 'card' ? 'white' : '' }}>×</button>
                      </div>
                      <div className="account-name">{acc.name}</div>
                      {acc.details.lastFour && <div className="account-number">•••• {acc.details.lastFour}</div>}
                      <div className="account-balance">{formatCurrency(fromMinorUnits(typeof acc.details.balanceMinor === 'number' ? acc.details.balanceMinor : toMinorUnits(acc.details.balance)))}</div>
                    </div>
                  ))}
                  {state.accounts.length === 0 && <p className="empty">No accounts added yet.</p>}
                </div>
              </article>
            </div>
          </section>
        )}

        {view === 'chatbot' && (
          <section className="panel">
            <div className="chatbot-container">
              <div className="chat-header">
                <span style={{ fontSize: '1.5rem' }}>🤖</span>
                <div>
                  <strong>Ledger Bloom AI</strong>
                  <div style={{ fontSize: '0.8rem', opacity: 0.8 }}>Online • Ready to help</div>
                </div>
              </div>
              <div className="chat-messages">
                {chatMessages.map((m, i) => (
                  <div key={i} className={`message ${m.role}`}>
                    {m.text}
                  </div>
                ))}
              </div>
              <form className="chat-input-area" onSubmit={e => {
                e.preventDefault()
                if (!chatInput.trim()) return
                processChatMessage(chatInput.trim())
                setChatInput('')
              }}>
                <input
                  className="chat-input"
                  placeholder="Type natural transactions or commands..."
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                />
                <button type="submit" className="button-primary">Send</button>
              </form>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

export default App
