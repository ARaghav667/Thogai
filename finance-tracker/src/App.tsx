import { useMemo, useState, useEffect, useRef, type FormEvent } from 'react'
import {
  Cell, Legend, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis,
} from 'recharts'
import './App.css'
import { INITIAL_STATE } from './lib/constants'
import {
  filterTransactions, formatCurrency, getBudgetProgress, getCategoryBreakdown,
  getCurrentMonth, getMonthlySeries, getTotals, calculateStreak,
} from './lib/financeMath'
import { loadState, saveState } from './lib/storage'
import { parseStatement, type ParsedTransaction, getCSVHeadersAndRows, getExcelHeadersAndRows, autoDetectColumns, parseRowsWithMapping } from './lib/statementParser'
import { analyzeNaturalLanguage } from './lib/aiCategorizer'
import { parseSMS } from './lib/smsParser'
import type { Budget, FinanceState, FinancialAccount, Goal, Transaction, TransactionFilters, TransactionType, Workspace } from './types'
import {
  login, signup, refreshSession, logout, getSnapshot, saveSnapshot, type AuthUser, sendChatMessage, apiRequest
} from './lib/apiClient'
import { processAgentTurn, type AgentContext } from './lib/chatbotAgent'
import {
  logTransaction,
  updateTransaction,
  deleteTransaction,
  setBudget,
  createAccount,
  switchWorkspace,
  createWorkspace,
} from './lib/financeActions'


type View = 'home' | 'log' | 'goals' | 'profile'

const CHART_COLORS = ['#0d9488', '#0284c7', '#7c3aed', '#d97706', '#06b6d4', '#6366f1', '#10b981']

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100_000)}`
}

const baseFilters: TransactionFilters = { search: '', type: 'all', category: 'all', startDate: '', endDate: '' }

function App() {
  const [view, setView] = useState<View>('home')
  const [isChatOpen, setIsChatOpen] = useState(false)
  const [selectedAccountId, setSelectedAccountId] = useState<string>('all')
  const [showImportTools, setShowImportTools] = useState(false)
  const [modalTab, setModalTab] = useState<'ai' | 'manual'>('ai')
  const [manualAmount, setManualAmount] = useState<string>('')
  const [manualCategory, setManualCategory] = useState<string>('Food')
  const [manualType, setManualType] = useState<TransactionType>('expense')
  const [manualNote, setManualNote] = useState<string>('')
  
  // Auth states
  const [user, setUser] = useState<AuthUser | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin')
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [isAuthLoading, setIsAuthLoading] = useState(false)
  const [agentContext, setAgentContext] = useState<AgentContext | null>(null)

  const [state, setState] = useState<FinanceState>(() => {
    if (typeof window === 'undefined') return INITIAL_STATE
    return loadState()
  })

  const [month, setMonth] = useState(getCurrentMonth())
  const [filters, setFilters] = useState<TransactionFilters>(baseFilters)
  
  const [transactionDraft, setTransactionDraft] = useState<Omit<Transaction, 'id' | 'workspaceId'>>({
    type: 'expense', amount: 0, category: 'Food', date: new Date().toISOString().slice(0, 10), note: '',
  })
  const [budgetDraft, setBudgetDraft] = useState<Omit<Budget, 'id' | 'workspaceId'>>({
    category: 'Food', limit: 0, month: getCurrentMonth(),
  })
  const [accountDraft, setAccountDraft] = useState<Omit<FinancialAccount, 'id'>>({
    name: '', type: 'card', details: { bankName: '', lastFour: '', interestRate: 0, dueDate: '', balance: 0 }
  })
  const [wsDraftName, setWsDraftName] = useState('')

  const [chatMessages, setChatMessages] = useState<{ role: 'ai' | 'user'; text: string; executedAction?: string | null }[]>([
    { role: 'ai', text: 'Hello! I am your Thogai assistant. I can help you add transactions or create folders. Example: "Add expense 50 for Coffee in Home"' }
  ])
  const [isAiTyping, setIsAiTyping] = useState(false)
  const [chatInput, setChatInput] = useState('')
  const [isListening, setIsListening] = useState(false)
  const [micError, setMicError] = useState<string | null>(null)
  const [speechLanguage, setSpeechLanguage] = useState<'en-IN' | 'ta-IN'>('en-IN')
  const recognitionRef = useRef<any>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [selectedPieCategory, setSelectedPieCategory] = useState<string | null>(null)
  const [quickAddChips, setQuickAddChips] = useState<any[]>([])
  
  const [calendarDate, setCalendarDate] = useState(new Date())
  const [calendarScale, setCalendarScale] = useState<'month' | 'year'>('month')
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [dailyNote, setDailyNote] = useState('')
  const [nudgeAlert, setNudgeAlert] = useState<{ show: boolean; message: string } | null>(null)
  
  const [importPreview, setImportPreview] = useState<ParsedTransaction[]>([])
  const [showImporter, setShowImporter] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [rawFile, setRawFile] = useState<File | null>(null)
  const [rawHeaders, setRawHeaders] = useState<string[]>([])
  const [rawRows, setRawRows] = useState<any[]>([])
  const [columnMapping, setColumnMapping] = useState<{ dateKey: string; amountKey: string; noteKey: string }>({
    dateKey: '',
    amountKey: '',
    noteKey: ''
  })
  const [showMappingModal, setShowMappingModal] = useState(false)
  const [selectedPreviewIndexes, setSelectedPreviewIndexes] = useState<Set<number>>(new Set())
  const [bulkCategory, setBulkCategory] = useState('Food')
  const [isSyncing, setIsSyncing] = useState(false)
  const [smsConsentEnabled, setSmsConsentEnabled] = useState(() => localStorage.getItem('thogai:sms-consent') === 'true')
  const [smsReviewQueue, setSmsReviewQueue] = useState<any[]>(() => {
    try { return JSON.parse(localStorage.getItem('thogai:sms-review-queue') || '[]') } catch { return [] }
  })
  const [smsPasteText, setSmsPasteText] = useState('')
  const [smsParseStatus, setSmsParseStatus] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null)
  const [waStatus, setWaStatus] = useState<{ phone: string | null; verified: boolean }>({ phone: null, verified: false })
  const [waPhoneInput, setWaPhoneInput] = useState('')
  const [waCodeInput, setWaCodeInput] = useState('')
  const [waStatusMsg, setWaStatusMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null)
  
  const [goalNameDraft, setGoalNameDraft] = useState('')
  const [goalTargetDraft, setGoalTargetDraft] = useState<string>('')
  const [goalEmojiDraft, setGoalEmojiDraft] = useState('🎯')
  const [celebratingGoalId, setCelebratingGoalId] = useState<string | null>(null)

  // Memoized Selectors
  const activeWorkspace = useMemo(() => state.workspaces.find((w: Workspace) => w.id === state.activeWorkspaceId) || state.workspaces[0], [state.workspaces, state.activeWorkspaceId])
  const categories = useMemo(() => [...state.categories].sort((a, b) => a.localeCompare(b)), [state.categories])
  const workspaceTransactions = useMemo(() => state.transactions.filter((t: Transaction) => t.workspaceId === state.activeWorkspaceId), [state.transactions, state.activeWorkspaceId])
  const workspaceBudgets = useMemo(() => state.budgets.filter((b: Budget) => b.workspaceId === state.activeWorkspaceId), [state.budgets, state.activeWorkspaceId])
  const filteredTransactions = useMemo(() => filterTransactions(workspaceTransactions, filters), [workspaceTransactions, filters])
  
  const scaleTotals = useMemo(() => {
    const year = calendarDate.getFullYear()
    const cMonth = calendarDate.getMonth()
    const yearTransactions = workspaceTransactions.filter(t => new Date(t.date).getFullYear() === year && t.type === 'expense')
    const monthTransactions = yearTransactions.filter(t => new Date(t.date).getMonth() === cMonth)
    return {
      year: yearTransactions.reduce((acc, t) => acc + t.amount, 0),
      month: monthTransactions.reduce((acc, t) => acc + t.amount, 0),
      months: Array.from({ length: 12 }, (_, i) => yearTransactions.filter(t => new Date(t.date).getMonth() === i).reduce((acc, t) => acc + t.amount, 0))
    }
  }, [workspaceTransactions, calendarDate])

  const totals = useMemo(() => getTotals(filteredTransactions), [filteredTransactions])
  const monthlySeries = useMemo(() => getMonthlySeries(workspaceTransactions), [workspaceTransactions])
  const categoryBreakdown = useMemo(() => getCategoryBreakdown(workspaceTransactions, month), [workspaceTransactions, month])
  const categoryTotal = useMemo(() => categoryBreakdown.reduce((sum: number, item: any) => sum + item.amount, 0), [categoryBreakdown])
  const budgetProgress = useMemo(() => getBudgetProgress(workspaceBudgets, workspaceTransactions, month), [workspaceBudgets, workspaceTransactions, month])

  function updateState(nextState: FinanceState): void {
    setState(nextState)
    saveState(nextState)
    if (accessToken) {
      saveSnapshot(accessToken, nextState).catch(err => {
        console.error('Failed to sync state to server:', err)
      })
    }
  }

  // Silent session refresh and initial sync
  useEffect(() => {
    async function initAuth() {
      try {
        const data = await refreshSession()
        setUser(data.user)
        setAccessToken(data.accessToken)
        const cloudState = await getSnapshot(data.accessToken)
        if (cloudState) {
          setState(cloudState)
          saveState(cloudState)
        } else {
          const localState = loadState()
          await saveSnapshot(data.accessToken, localState)
        }
      } catch (err) {
        console.log('No active session / offline usage')
      }
    }
    initAuth()
  }, [])

  // Streak Recalculation Effect
  const todayStr = new Date().toISOString().slice(0, 10)
  useEffect(() => {
    const result = calculateStreak(
      state.transactions,
      state.streakLongest || 0,
      state.graceUsedThisMonth || false,
      todayStr
    )
    if (
      result.streakCurrent !== state.streakCurrent ||
      result.streakLongest !== state.streakLongest ||
      result.graceUsedThisMonth !== state.graceUsedThisMonth ||
      result.lastLoggedDate !== state.lastLoggedDate
    ) {
      updateState({
        ...state,
        streakCurrent: result.streakCurrent,
        streakLongest: result.streakLongest,
        graceUsedThisMonth: result.graceUsedThisMonth,
        lastLoggedDate: result.lastLoggedDate
      })
    }
  }, [state.transactions, state.streakLongest, state.graceUsedThisMonth, state.lastLoggedDate, todayStr])

  // Daily evening nudge simulation
  useEffect(() => {
    if (!state.nudgeEnabled) return

    // Request notification permission on mount if enabled
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission()
    }

    const interval = setInterval(() => {
      const now = new Date()
      const currentHrsMins = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      
      if (currentHrsMins === state.nudgeTime) {
        const checkTodayStr = now.toISOString().slice(0, 10)
        // Check if we already nudged today
        const lastNudgeDate = localStorage.getItem('thogai:last-nudge-date')
        if (lastNudgeDate !== checkTodayStr) {
          localStorage.setItem('thogai:last-nudge-date', checkTodayStr)
          
          const title = "🦚 Thogai Daily Nudge"
          const options = {
            body: `Don't break your ${state.streakCurrent || 0}-day log streak! Log a transaction now to keep it going.`,
            icon: '/favicon.ico'
          }

          if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
            new Notification(title, options)
          }
          
          setNudgeAlert({
            show: true,
            message: `Don't break your ${state.streakCurrent || 0}-day log streak! Log a transaction now to keep it going.`
          })
        }
      }
    }, 30000)

    return () => clearInterval(interval)
  }, [state.nudgeEnabled, state.nudgeTime, state.streakCurrent])

  const handleNudgeToggle = (enabled: boolean) => {
    updateState({
      ...state,
      nudgeEnabled: enabled
    })
  }

  const handleNudgeTimeChange = (time: string) => {
    updateState({
      ...state,
      nudgeTime: time
    })
  }

  // Auth submit handler
  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!authEmail || !authPassword) {
      setAuthError('Email and password are required')
      return
    }
    setAuthError(null)
    setIsAuthLoading(true)
    try {
      let data
      if (authModalMode === 'signin') {
        data = await login(authEmail, authPassword)
      } else {
        data = await signup(authEmail, authPassword)
      }
      setUser(data.user)
      setAccessToken(data.accessToken)
      setAuthModalOpen(false)
      setAuthEmail('')
      setAuthPassword('')
      
      const cloudState = await getSnapshot(data.accessToken)
      if (cloudState) {
        setState(cloudState)
        saveState(cloudState)
      } else {
        await saveSnapshot(data.accessToken, state)
      }
    } catch (err: any) {
      setAuthError(err.message || 'Authentication failed')
    } finally {
      setIsAuthLoading(false)
    }
  }

  // Sign out handler
  async function handleSignOut() {
    try {
      await logout()
    } catch (err) {
      console.error('Logout failed:', err)
    } finally {
      setUser(null)
      setAccessToken(null)
      const local = loadState()
      setState(local)
    }
  }

  // API sync polling
  async function syncWithWhatsApp(silent = false) {
    if (!silent) setIsSyncing(true)
    try {
      const resp = await fetch('/whatsapp_txns.json?t=' + Date.now())
      if (!resp.ok) throw new Error('No WhatsApp data found')
      const txns: any[] = await resp.json()
      const existingIds = new Set(state.transactions.map(t => t.whatsappId).filter(Boolean))
      const newTxns: Transaction[] = txns.filter(t => !existingIds.has(t.whatsappId)).map(t => ({ ...t, id: createId('txn'), workspaceId: state.activeWorkspaceId }))
      if (newTxns.length > 0) {
        updateState({ ...state, transactions: [...newTxns, ...state.transactions] })
        if (!silent) alert(`Successfully synced ${newTxns.length} transactions from WhatsApp!`)
      }
    } catch (err) {
      if (!silent) alert('Could not sync with WhatsApp bot. Ensure the bot is running.')
    } finally {
      if (!silent) setIsSyncing(false)
    }
  }

  useEffect(() => {
    const interval = setInterval(() => syncWithWhatsApp(true), 15000)
    return () => clearInterval(interval)
  }, [state.activeWorkspaceId, state.transactions])

  // Handlers
  function submitTransaction(event: FormEvent<HTMLFormElement> | React.MouseEvent): void {
    event.preventDefault()
    if (transactionDraft.amount <= 0) return
    const cleaned = { ...transactionDraft, amount: Math.round(Number(transactionDraft.amount) * 100), note: transactionDraft.note.trim() }
    
    if (editingId) {
      updateState(updateTransaction(state, editingId, cleaned))
      setEditingId(null)
      return
    }
    updateState(logTransaction(state, cleaned))
    setTransactionDraft({ type: 'expense', category: 'Food', amount: 0, date: new Date().toISOString().slice(0, 10), note: '' })
  }

  function submitManualModalTransaction() {
    const amt = Number(manualAmount)
    if (!selectedDate || isNaN(amt) || amt <= 0) return
    const cleaned = {
      type: manualType,
      category: manualCategory,
      amount: Math.round(amt * 100),
      date: selectedDate,
      note: manualNote.trim() || manualCategory
    }
    updateState(logTransaction(state, cleaned))
    setManualAmount('')
    setManualNote('')
    setSelectedDate(null)
  }

  function handleContributeToGoal(goalId: string, amount: number) {
    const goal = state.goals.find(g => g.id === goalId)
    if (!goal) return
    const currentPercent = (goal.savedAmount / goal.targetAmount) * 100
    const nextPercent = ((goal.savedAmount + amount) / goal.targetAmount) * 100
    
    const thresholds = [25, 50, 75, 100]
    const crossed = thresholds.some(t => currentPercent < t && nextPercent >= t)
    
    if (crossed) {
      setCelebratingGoalId(goalId)
      setTimeout(() => setCelebratingGoalId(null), 800)
    }

    const updatedGoals = state.goals.map(g => g.id === goalId ? { ...g, savedAmount: g.savedAmount + amount } : g)

    const newTxn: Transaction = {
      id: createId('txn'),
      workspaceId: state.activeWorkspaceId,
      type: 'expense',
      amount: amount,
      category: 'Investment',
      date: new Date().toISOString().slice(0, 10),
      note: `Contributed to goal: ${goal.name}`,
      source: 'manual'
    }

    updateState({
      ...state,
      goals: updatedGoals,
      transactions: [newTxn, ...state.transactions]
    })
  }

  function handleCreateGoal(e: React.FormEvent) {
    e.preventDefault()
    if (!goalNameDraft.trim() || !goalTargetDraft) return
    const targetPaise = Math.round(Number(goalTargetDraft) * 100)
    
    const newGoal: Goal = {
      id: createId('goal'),
      workspaceId: state.activeWorkspaceId,
      name: goalNameDraft.trim(),
      targetAmount: targetPaise,
      savedAmount: 0,
      emoji: goalEmojiDraft || '🎯'
    }

    updateState({
      ...state,
      goals: [...state.goals, newGoal]
    })
    setGoalNameDraft('')
    setGoalTargetDraft('')
    setGoalEmojiDraft('🎯')
  }

  function handleInlineUpdate(id: string, field: keyof Transaction, value: any) {
    if (id === 'draft') return setTransactionDraft(prev => ({ ...prev, [field]: value }))
    updateState(updateTransaction(state, id, { [field]: value }))
  }

  function analyzeDailyNote() {
    if (!selectedDate || !dailyNote.trim()) return
    const analyzedTransactions = analyzeNaturalLanguage(dailyNote)
    setQuickAddChips(analyzedTransactions)
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = () => {
    setIsDragging(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) {
      handleFileImport(file)
    }
  }

  async function handleFileImport(file: File) {
    setIsImporting(true)
    try {
      const extension = file.name.split('.').pop()?.toLowerCase()
      if (extension === 'pdf') {
        const results = await parseStatement(file)
        const resultsInPaise = results.map(pt => ({
          ...pt,
          amount: Math.round(pt.amount * 100)
        }))
        const initialSelected = new Set<number>()
        resultsInPaise.forEach((pt, i) => {
          if (!isDuplicateTransaction(pt)) {
            initialSelected.add(i)
          }
        })
        setImportPreview(resultsInPaise)
        setSelectedPreviewIndexes(initialSelected)
        setShowImporter(true)
      } else if (extension === 'csv' || extension === 'xlsx' || extension === 'xls') {
        let headers: string[] = []
        let rows: any[] = []
        if (extension === 'csv') {
          const res = await getCSVHeadersAndRows(file)
          headers = res.headers
          rows = res.rows
        } else {
          const res = await getExcelHeadersAndRows(file)
          headers = res.headers
          rows = res.rows
        }

        setRawFile(file)
        setRawHeaders(headers)
        setRawRows(rows)

        const detected = autoDetectColumns(headers)
        if (detected) {
          const results = parseRowsWithMapping(rows, detected)
          const resultsInPaise = results.map(pt => ({
            ...pt,
            amount: Math.round(pt.amount * 100)
          }))
          const initialSelected = new Set<number>()
          resultsInPaise.forEach((pt, i) => {
            if (!isDuplicateTransaction(pt)) {
              initialSelected.add(i)
            }
          })
          setImportPreview(resultsInPaise)
          setSelectedPreviewIndexes(initialSelected)
          setShowImporter(true)
        } else {
          setColumnMapping({
            dateKey: headers[0] || '',
            amountKey: headers[1] || '',
            noteKey: headers[2] || ''
          })
          setShowMappingModal(true)
        }
      } else {
        alert('Unsupported file format')
      }
    } catch (err) { alert('Error parsing statement: ' + (err as Error).message) } 
    finally { setIsImporting(false) }
  }

  function applyColumnMapping() {
    if (!rawFile || !columnMapping.dateKey || !columnMapping.amountKey) {
      alert('Date and Amount columns are required.')
      return
    }
    try {
      const results = parseRowsWithMapping(rawRows, columnMapping)
      if (results.length === 0) {
        alert('No transactions could be parsed with this mapping.')
        return
      }
      const resultsInPaise = results.map(pt => ({
        ...pt,
        amount: Math.round(pt.amount * 100)
      }))
      const initialSelected = new Set<number>()
      resultsInPaise.forEach((pt, i) => {
        if (!isDuplicateTransaction(pt)) {
          initialSelected.add(i)
        }
      })
      setImportPreview(resultsInPaise)
      setSelectedPreviewIndexes(initialSelected)
      setShowMappingModal(false)
      setShowImporter(true)
    } catch (err) {
      alert('Mapping Error: ' + (err as Error).message)
    }
  }

  function confirmImport() {
    const selectedTxns = importPreview.filter((_, idx) => selectedPreviewIndexes.has(idx))
    if (selectedTxns.length === 0) {
      alert('No transactions selected for import.')
      return
    }
    const newTransactions: Transaction[] = selectedTxns.map((pt: any) => ({
      id: createId('txn'), workspaceId: state.activeWorkspaceId, type: pt.type, amount: pt.amount,
      category: pt.category || (pt.type === 'income' ? 'Salary' : 'Other'), date: pt.date, note: pt.note || 'Imported Transaction',
      source: 'statement_import'
    }))
    updateState({ ...state, transactions: [...newTransactions, ...state.transactions] })
    setImportPreview([])
    setSelectedPreviewIndexes(new Set())
    setShowImporter(false)
  }

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedPreviewIndexes(new Set(importPreview.map((_, i) => i)))
    } else {
      setSelectedPreviewIndexes(new Set())
    }
  }

  const handleExcludeSelected = () => {
    const nextPreview = importPreview.filter((_, idx) => !selectedPreviewIndexes.has(idx))
    setImportPreview(nextPreview)
    setSelectedPreviewIndexes(new Set())
  }

  const handleBulkCategorize = (category: string) => {
    const nextPreview = importPreview.map((pt, idx) => {
      if (selectedPreviewIndexes.has(idx)) {
        return { ...pt, category }
      }
      return pt
    })
    setImportPreview(nextPreview)
  }

  const handleRowCategoryChange = (idx: number, category: string) => {
    setImportPreview(prev => prev.map((pt, i) => i === idx ? { ...pt, category } : pt))
  }

  const handleToggleRowSelection = (idx: number) => {
    setSelectedPreviewIndexes(prev => {
      const next = new Set(prev)
      if (next.has(idx)) {
        next.delete(idx)
      } else {
        next.add(idx)
      }
      return next
    })
  }

  async function processChatMessage(text: string) {
    const userMsg = { role: 'user' as const, text }
    setChatMessages(prev => [...prev, userMsg])

    if (accessToken) {
      setIsAiTyping(true)
      try {
        const response = await sendChatMessage(accessToken, text, state)
        if (response.state) {
          updateState(response.state)
        }
        setChatMessages(prev => [
          ...prev,
          { role: 'ai', text: response.reply, executedAction: response.executedAction }
        ])
      } catch (err) {
        console.error('Failed backend chat, falling back offline:', err)
        const { reply, nextContext } = processAgentTurn(text, state, updateState, agentContext)
        if (nextContext?.intent === 'switch_account' && nextContext.slots.id) {
          setSelectedAccountId(nextContext.slots.id)
          setAgentContext(null)
        } else {
          setAgentContext(nextContext)
        }
        setChatMessages(prev => [...prev, { role: 'ai', text: reply }])
      } finally {
        setIsAiTyping(false)
      }
    } else {
      const { reply, nextContext } = processAgentTurn(text, state, updateState, agentContext)
      if (nextContext?.intent === 'switch_account' && nextContext.slots.id) {
        setSelectedAccountId(nextContext.slots.id)
        setAgentContext(null)
      } else {
        setAgentContext(nextContext)
      }
      setChatMessages(prev => [...prev, { role: 'ai', text: reply }])
    }
  }

  function toggleListening() {
    const SpeechRecognitionClass = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SpeechRecognitionClass) {
      setMicError('Speech recognition is not supported in this browser.')
      return
    }

    if (isListening) {
      if (recognitionRef.current) {
        recognitionRef.current.stop()
      }
      setIsListening(false)
      return
    }

    setMicError(null)
    const recognition = new SpeechRecognitionClass()
    recognitionRef.current = recognition
    recognition.lang = speechLanguage
    recognition.interimResults = true
    recognition.continuous = false

    recognition.onstart = () => {
      setIsListening(true)
    }

    recognition.onerror = (event: any) => {
      console.error('Speech recognition error:', event.error)
      if (event.error === 'not-allowed') {
        setMicError('Microphone access denied. Please enable it.')
      } else {
        setMicError(`Speech error: ${event.error}`)
      }
      setIsListening(false)
    }

    recognition.onend = () => {
      setIsListening(false)
      recognitionRef.current = null
    }

    recognition.onresult = (event: any) => {
      const transcript = Array.from(event.results)
        .map((result: any) => result[0])
        .map((result: any) => result.transcript)
        .join('')

      setChatInput(transcript)

      if (event.results[0].isFinal) {
        setIsListening(false)
        if (transcript.trim()) {
          processChatMessage(transcript.trim())
          setChatInput('')
        }
      }
    }

    recognition.start()
  }

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop()
      }
    }
  }, [])

  const updateSmsConsent = (val: boolean) => {
    setSmsConsentEnabled(val)
    localStorage.setItem('thogai:sms-consent', String(val))
  }

  const updateSmsReviewQueue = (queue: any[]) => {
    setSmsReviewQueue(queue)
    localStorage.setItem('thogai:sms-review-queue', JSON.stringify(queue))
  }

  function isDuplicateTransaction(parsed: { amount: number; date: string; note: string }): boolean {
    return state.transactions.some(t => {
      const sameAmount = Math.abs(t.amount - parsed.amount) < 10
      const sameDate = t.date === parsed.date
      const noteA = t.note.toLowerCase()
      const noteB = parsed.note.toLowerCase()
      const sameNote = noteA.includes(noteB) || noteB.includes(noteA)
      return sameAmount && sameDate && sameNote
    })
  }

  async function handleSmsSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!smsConsentEnabled) {
      setSmsParseStatus({ type: 'error', text: 'Please enable SMS parsing consent in settings or below.' })
      return
    }
    if (!smsPasteText.trim()) return

    setSmsParseStatus({ type: 'info', text: 'Processing SMS...' })

    try {
      const parsed = parseSMS(smsPasteText)

      // Deduplicate
      if (isDuplicateTransaction(parsed)) {
        setSmsParseStatus({ type: 'error', text: 'Duplicate transaction detected. Already logged.' })
        return
      }

      if (parsed.confidence >= 1.0) {
        const newTxn: Transaction = {
          id: `txn-sms-${Date.now()}`,
          workspaceId: state.activeWorkspaceId,
          type: parsed.type,
          amount: parsed.amount,
          category: parsed.category,
          date: parsed.date,
          note: parsed.note,
          source: 'upi_sms'
        }
        updateState({
          ...state,
          transactions: [newTxn, ...state.transactions]
        })
        setSmsParseStatus({ type: 'success', text: `Successfully logged: ${parsed.note} - ${formatCurrency(parsed.amount)}` })
        setSmsPasteText('')
      } else {
        if (accessToken) {
          try {
            const prompt = `Classify this bank SMS into a transaction action: "${smsPasteText}"`
            const response = await sendChatMessage(accessToken, prompt, state)
            if (response.executedAction && response.state) {
              const updatedState = {
                ...response.state,
                transactions: response.state.transactions.map((t, idx) => 
                  idx === 0 ? { ...t, source: 'upi_sms' } : t
                )
              }
              updateState(updatedState)
              setSmsParseStatus({ type: 'success', text: `AI parsed and logged: ${response.executedAction}` })
              setSmsPasteText('')
              return
            }
          } catch (aiErr) {
            console.error('AI SMS parsing failed, putting in review queue:', aiErr)
          }
        }
        
        const queueItem = {
          id: `review-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          type: parsed.type,
          amount: parsed.amount,
          category: parsed.category,
          date: parsed.date,
          note: parsed.note,
          rawSms: smsPasteText
        }
        updateSmsReviewQueue([...smsReviewQueue, queueItem])
        setSmsParseStatus({ type: 'info', text: 'Ambiguous SMS added to the Review Queue.' })
        setSmsPasteText('')
      }
    } catch (err: any) {
      setSmsParseStatus({ type: 'error', text: err.message || 'Failed to parse SMS' })
    }
  }

  function approveQueueItem(item: any) {
    const newTxn: Transaction = {
      id: `txn-sms-${Date.now()}`,
      workspaceId: state.activeWorkspaceId,
      type: item.type,
      amount: item.amount,
      category: item.category,
      date: item.date,
      note: item.note,
      source: 'upi_sms'
    }
    updateState({
      ...state,
      transactions: [newTxn, ...state.transactions]
    })
    updateSmsReviewQueue(smsReviewQueue.filter(q => q.id !== item.id))
  }

  function discardQueueItem(id: string) {
    updateSmsReviewQueue(smsReviewQueue.filter(q => q.id !== id))
  }

  // Load WhatsApp Link status
  useEffect(() => {
    async function loadWaStatus() {
      if (!accessToken) return
      try {
        const res = await apiRequest<{ phone: string | null; verified: boolean }>('/finance/whatsapp/status', {
          headers: { Authorization: `Bearer ${accessToken}` }
        })
        setWaStatus(res)
      } catch (err) {
        console.error('Failed to load WhatsApp status:', err)
      }
    }
    loadWaStatus()
  }, [accessToken])

  async function handleLinkWa(e: React.FormEvent) {
    e.preventDefault()
    if (!accessToken || !waPhoneInput.trim()) return
    setWaStatusMsg({ type: 'info', text: 'Initiating link request...' })
    try {
      await apiRequest('/finance/whatsapp/link', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ phone: waPhoneInput })
      })
      setWaStatusMsg({ type: 'info', text: 'Verification code sent to WhatsApp! Check it and enter below.' })
      setWaStatus(prev => ({ ...prev, phone: waPhoneInput }))
    } catch (err: any) {
      setWaStatusMsg({ type: 'error', text: err.message || 'Link failed' })
    }
  }

  async function handleVerifyWa(e: React.FormEvent) {
    e.preventDefault()
    if (!accessToken || !waCodeInput.trim()) return
    setWaStatusMsg({ type: 'info', text: 'Verifying code...' })
    try {
      const res = await apiRequest<{ ok: boolean; phone: string }>('/finance/whatsapp/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ code: waCodeInput })
      })
      setWaStatus({ phone: res.phone, verified: true })
      setWaStatusMsg({ type: 'success', text: 'WhatsApp linked and verified successfully!' })
      setWaCodeInput('')
    } catch (err: any) {
      setWaStatusMsg({ type: 'error', text: err.message || 'Verification failed' })
    }
  }

  async function handleUnlinkWa() {
    if (!accessToken) return
    if (!confirm('Are you sure you want to unlink your WhatsApp number?')) return
    setWaStatusMsg({ type: 'info', text: 'Unlinking...' })
    try {
      await apiRequest('/finance/whatsapp/unlink', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` }
      })
      setWaStatus({ phone: null, verified: false })
      setWaStatusMsg({ type: 'success', text: 'WhatsApp unlinked.' })
      setWaPhoneInput('')
    } catch (err: any) {
      setWaStatusMsg({ type: 'error', text: err.message || 'Unlink failed' })
    }
  }




  const exportData = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(state))
    const downloadAnchorNode = document.createElement('a')
    downloadAnchorNode.setAttribute("href", dataStr)
    downloadAnchorNode.setAttribute("download", "ledger_bloom_backup.json")
    document.body.appendChild(downloadAnchorNode)
    downloadAnchorNode.click()
    downloadAnchorNode.remove()
  }

  const handleWorkspaceAdd = (e: React.FormEvent) => {
    e.preventDefault()
    if (!wsDraftName.trim()) return
    updateState(createWorkspace(state, wsDraftName.trim()))
    setWsDraftName('')
  }

  // --- Render Views ---
  const renderHome = () => {
    const displayAccount = selectedAccountId === 'all' 
      ? null 
      : state.accounts.find(a => a.id === selectedAccountId);

    const displayBalance = displayAccount 
      ? (displayAccount.details.balance || 0) 
      : (totals.net + state.accounts.reduce((sum, a) => sum + (a.details.balance || 0), 0));

    const displayLabel = displayAccount ? displayAccount.name : 'Total Net Worth';
    const displaySubtitle = displayAccount 
      ? `${displayAccount.type.toUpperCase()} Account ${displayAccount.details.lastFour ? `(•••• ${displayAccount.details.lastFour})` : ''}` 
      : 'Combined balance across workspaces and accounts';

    return (
      <div className="animate-fade-in">
        {state.accounts.length > 0 && (
          <div className="account-selector-bar">
            <button 
              className={`account-pill ${selectedAccountId === 'all' ? 'active' : ''}`}
              onClick={() => setSelectedAccountId('all')}
            >
              💼 All Accounts
            </button>
            {state.accounts.map(acc => (
              <button 
                key={acc.id}
                className={`account-pill ${selectedAccountId === acc.id ? 'active' : ''}`}
                onClick={() => setSelectedAccountId(acc.id)}
              >
                {acc.type === 'card' ? '💳' : '🏦'} {acc.name}
              </button>
            ))}
          </div>
        )}

        <div className="balance-hero">
          <div className="balance-label">{displayLabel}</div>
          <h1 className="balance-amount">{formatCurrency(displayBalance)}</h1>
          <div className="text-muted mt-1" style={{ fontSize: '0.9rem', color: '#8fa7ad', opacity: 0.9 }}>
            {displaySubtitle}
          </div>
        </div>

        <div className="animate-fade-in" id="analytics-section">
          <div className="row-between mb-2">
            <h2>📊 Workspace Analytics</h2>
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{width: 'auto'}} />
          </div>

          <div className="grid-3 mb-2">
            <div className="kpi-card income">
              <div className="text-muted" style={{textTransform:'uppercase', fontSize:'0.85rem', fontWeight:700, letterSpacing: '0.05em'}}>Income</div>
              <p>{formatCurrency(totals.income)}</p>
            </div>
            <div className="kpi-card expense">
              <div className="text-muted" style={{textTransform:'uppercase', fontSize:'0.85rem', fontWeight:700, letterSpacing: '0.05em'}}>Expenses</div>
              <p>{formatCurrency(totals.expense)}</p>
            </div>
            <div className="kpi-card net">
              <div className="text-muted" style={{textTransform:'uppercase', fontSize:'0.85rem', fontWeight:700, letterSpacing: '0.05em'}}>Net Flow</div>
              <p style={{color: totals.net < 0 ? '#fb7185' : '#2dd4bf'}}>{formatCurrency(totals.net)}</p>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <h2>📈 Six-Month Trend</h2>
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={monthlySeries}>
                  <XAxis dataKey="month" fontSize={11} stroke="#64748b" tickLine={false} axisLine={false} />
                  <Tooltip formatter={(value) => formatCurrency(Number(value ?? 0))} />
                  <Legend verticalAlign="top" height={36} iconType="circle" />
                  <Line type="monotone" dataKey="income" name="Income" stroke="#2dd4bf" strokeWidth={3} dot={false} activeDot={{ r: 6 }} />
                  <Line type="monotone" dataKey="expense" name="Expense" stroke="#fb7185" strokeWidth={3} dot={false} activeDot={{ r: 6 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="card">
              <h2>🍩 Expense Mix</h2>
              {categoryBreakdown.length === 0 ? <p className="text-muted">No expenses logged for this month.</p> : (
                <ResponsiveContainer width="100%" height={260}>
                  <PieChart>
                    <Pie
                      data={categoryBreakdown}
                      dataKey="amount"
                      nameKey="category"
                      outerRadius={90}
                      innerRadius={60}
                      stroke="none"
                      label={({ name }) => String(name ?? '')}
                      onClick={(data) => {
                        if (data && data.category) {
                          setSelectedPieCategory(prev => prev === data.category ? null : data.category)
                        }
                      }}
                      style={{ cursor: 'pointer' }}
                    >
                      {categoryBreakdown.map((entry, idx) => (
                        <Cell
                          key={entry.category}
                          fill={CHART_COLORS[idx % CHART_COLORS.length]}
                          stroke={selectedPieCategory === entry.category ? '#2dd4bf' : 'none'}
                          strokeWidth={selectedPieCategory === entry.category ? 2 : 0}
                        />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value) => formatCurrency(Number(value ?? 0))} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="grid-2 mt-2">
            <div className="card">
              <h2>🎯 Budget Health</h2>
              {budgetProgress.length === 0 ? <p className="text-muted">No active budgets. Configure them in Settings.</p> : (
                <div style={{display: 'flex', flexDirection: 'column', gap: '1.25rem'}}>
                  {budgetProgress.map(b => (
                    <div key={b.id}>
                      <div className="row-between" style={{fontSize: '0.95rem', marginBottom: '0.4rem'}}>
                        <strong>{b.category}</strong>
                        <span className="text-muted">{formatCurrency(b.spent)} / {formatCurrency(b.limit)}</span>
                      </div>
                      <div className="meter">
                        <span style={{
                          width: `${Math.min(b.percentUsed, 100)}%`, 
                          background: b.percentUsed >= 100 
                            ? 'linear-gradient(to right, #fb7185, #f43f5e)' 
                            : b.percentUsed >= 80 
                              ? 'linear-gradient(to right, #f59e0b, #d97706)' 
                              : 'linear-gradient(to right, #2dd4bf, #0d9488)',
                          boxShadow: b.percentUsed >= 100 
                            ? '0 0 12px rgba(251, 113, 133, 0.5)' 
                            : b.percentUsed >= 80 
                              ? '0 0 10px rgba(217, 119, 6, 0.4)' 
                              : '0 0 10px rgba(13, 148, 136, 0.3)'
                        }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="card">
              <div className="row-between" style={{ marginBottom: '1.5rem' }}>
                <h2>📝 Category Summary</h2>
                {selectedPieCategory && (
                  <button onClick={() => setSelectedPieCategory(null)} className="text-button" style={{ fontSize: '0.8rem' }}>
                    Clear Filter ({selectedPieCategory})
                  </button>
                )}
              </div>
              <div className="table-wrap">
                <table style={{fontSize: '0.9rem'}}>
                  <thead><tr><th>Category</th><th>Spend</th><th>Share</th></tr></thead>
                  <tbody>
                    {categoryBreakdown
                      .filter(row => !selectedPieCategory || row.category === selectedPieCategory)
                      .map(row => (
                        <tr
                          key={row.category}
                          style={{
                            background: selectedPieCategory === row.category ? 'rgba(13, 148, 136, 0.15)' : 'transparent',
                            cursor: 'pointer'
                          }}
                          onClick={() => setSelectedPieCategory(prev => prev === row.category ? null : row.category)}
                        >
                          <td>{row.category}</td>
                          <td>{formatCurrency(row.amount)}</td>
                          <td>{categoryTotal > 0 ? Math.round((row.amount / categoryTotal) * 100) : 0}%</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const renderLog = () => (
    <div className="animate-fade-in">
      <div className="row-between mb-2">
        <h2>📅 Calendar & Log</h2>
        <button 
          className={`button-secondary ${showImportTools ? 'active' : ''}`}
          onClick={() => setShowImportTools(!showImportTools)}
        >
          📂 Sync & Import Tools
        </button>
      </div>

      {showImportTools && (
        <div className="tools-panel mb-2 animate-fade-in">
          <div className="whatsapp-card">
            <div className="row-center">
              <span className="whatsapp-icon">📱</span>
              <div>
                <h3 style={{margin: 0}}>WhatsApp Sync</h3>
                <p className="text-muted" style={{margin: '0.25rem 0', fontSize: '0.85rem'}}>Sync transactions sent to your bot directly.</p>
              </div>
            </div>
            <button className="button-primary" onClick={() => syncWithWhatsApp()} disabled={isSyncing}>
              {isSyncing ? 'Syncing...' : 'Sync Now'}
            </button>
          </div>
          <label 
            className={`dropzone ${isDragging ? 'dragging' : ''}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <div style={{fontSize: '2rem', marginBottom: '0.5rem'}}>📄</div>
            <h3 style={{margin: '0 0 0.5rem 0'}}>Import Bank Statement</h3>
            <p className="text-muted" style={{margin:0, fontSize: '0.85rem'}}>Drop PDF/CSV/Excel here or click to browse</p>
            <input type="file" className="hidden-input" accept=".pdf,.csv,.xlsx,.xls" onChange={e => e.target.files?.[0] && handleFileImport(e.target.files[0])} disabled={isImporting} />
          </label>
          <div className="card" style={{ background: 'rgba(13, 148, 136, 0.03)', border: '1px solid rgba(13, 148, 136, 0.2)', borderRadius: '28px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>💬 UPI SMS Parser</h3>
              <span style={{ fontSize: '0.75rem', color: '#fb7185', background: 'rgba(251, 113, 133, 0.1)', padding: '2px 8px', borderRadius: '8px' }}>PWA Paste Mode</span>
            </div>
            {!smsConsentEnabled ? (
              <div style={{ fontSize: '0.85rem', color: '#fca5a5' }}>
                <p style={{ margin: '0 0 0.5rem 0' }}>Consent required. Enable SMS parsing in settings or below to start.</p>
                <button type="button" className="button-secondary size-sm" onClick={() => updateSmsConsent(true)}>Enable Consent</button>
              </div>
            ) : (
              <form onSubmit={handleSmsSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <textarea
                  placeholder="Paste transaction SMS here..."
                  value={smsPasteText}
                  onChange={e => setSmsPasteText(e.target.value)}
                  rows={2}
                  style={{ background: 'rgba(5, 17, 20, 0.6)', border: '1px solid rgba(13, 148, 136, 0.3)', borderRadius: '12px', padding: '0.5rem 0.75rem', fontSize: '0.85rem', resize: 'none' }}
                />
                <button type="submit" className="button-primary size-sm" style={{ alignSelf: 'flex-end', padding: '0.4rem 1rem' }}>Parse & Log</button>
                {smsParseStatus && (
                  <div style={{
                    fontSize: '0.8rem',
                    color: smsParseStatus.type === 'success' ? '#2dd4bf' : smsParseStatus.type === 'error' ? '#fb7185' : '#a5f3fc',
                    marginTop: '4px'
                  }}>
                    {smsParseStatus.text}
                  </div>
                )}
              </form>
            )}
          </div>
        </div>
      )}

      {smsReviewQueue.length > 0 && (
        <div className="card mb-2" style={{ background: 'rgba(217, 119, 6, 0.03)', border: '1px solid rgba(217, 119, 6, 0.2)', borderRadius: '28px', padding: '1.5rem' }}>
          <h3 style={{ margin: '0 0 1rem 0', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '8px' }}>⚠️ SMS Review Queue ({smsReviewQueue.length})</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {smsReviewQueue.map(item => (
              <div key={item.id} className="row-between" style={{ background: 'rgba(5, 17, 20, 0.4)', border: '1px solid rgba(217, 119, 6, 0.15)', borderRadius: '16px', padding: '1rem' }}>
                <div style={{ flex: 1, marginRight: '1rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{item.note}</div>
                  <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                    Type: <span style={{ color: item.type === 'income' ? '#2dd4bf' : '#fb7185' }}>{item.type.toUpperCase()}</span> | Category: {item.category} | Date: {item.date}
                  </div>
                  <div className="text-muted" style={{ fontSize: '0.72rem', fontStyle: 'italic', marginTop: '4px', background: 'rgba(255,255,255,0.02)', padding: '4px 8px', borderRadius: '8px' }}>
                    Raw: "{item.rawSms}"
                  </div>
                </div>
                <div className="row-center" style={{ gap: '0.5rem' }}>
                  <span style={{ fontWeight: 800, color: item.type === 'expense' ? '#fb7185' : '#2dd4bf', marginRight: '0.5rem' }}>
                    {item.type === 'expense' ? '-' : '+'}{formatCurrency(item.amount)}
                  </span>
                  <button className="button-primary size-sm" style={{ padding: '0.35rem 0.75rem', background: '#0d9488', borderColor: 'transparent' }} onClick={() => approveQueueItem(item)}>Approve</button>
                  <button className="text-button danger" style={{ fontSize: '0.85rem' }} onClick={() => discardQueueItem(item.id)}>Discard</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="row-between mb-2">
          <div className="row-center">
            <h2>Calendar Log</h2>
            <div style={{background: 'rgba(255,255,255,0.05)', padding: '0.25rem', borderRadius: '12px', display: 'flex', gap: '0.25rem'}}>
              <button className={`button-secondary ${calendarScale === 'month' ? 'active' : ''}`} style={{padding: '0.4rem 1rem', background: calendarScale === 'month' ? 'rgba(13, 148, 136, 0.2)':'transparent', borderColor: 'transparent'}} onClick={() => setCalendarScale('month')}>Month</button>
              <button className={`button-secondary ${calendarScale === 'year' ? 'active' : ''}`} style={{padding: '0.4rem 1rem', background: calendarScale === 'year' ? 'rgba(13, 148, 136, 0.2)':'transparent', borderColor: 'transparent'}} onClick={() => setCalendarScale('year')}>Year</button>
            </div>
          </div>
          <div className="row-center">
            <button className="button-secondary" style={{padding: '0.5rem 1rem'}} onClick={() => {const d = new Date(calendarDate); d.setMonth(d.getMonth() - (calendarScale==='month'?1:12)); setCalendarDate(d)}}>Prev</button>
            <h3 style={{margin: 0, minWidth: '150px', textAlign: 'center'}}>{calendarScale === 'month' ? calendarDate.toLocaleString('default', {month:'long', year:'numeric'}) : calendarDate.getFullYear()}</h3>
            <button className="button-secondary" style={{padding: '0.5rem 1rem'}} onClick={() => {const d = new Date(calendarDate); d.setMonth(d.getMonth() + (calendarScale==='month'?1:12)); setCalendarDate(d)}}>Next</button>
          </div>
        </div>

        {calendarScale === 'month' ? (
          <div className="calendar-grid">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <div key={d} className="calendar-header">{d}</div>)}
            {(() => {
              const year = calendarDate.getFullYear(); const month = calendarDate.getMonth()
              const firstDay = new Date(year, month, 1).getDay(); const daysInMonth = new Date(year, month + 1, 0).getDate()
              const cells = []
              for (let i = 0; i < firstDay; i++) cells.push(<div key={`empty-${i}`} className="calendar-day empty" />)
              for (let d = 1; d <= daysInMonth; d++) {
                const dayStr = `${year}-${(month+1).toString().padStart(2,'0')}-${d.toString().padStart(2,'0')}`
                const dayTxns = workspaceTransactions.filter(t => t.date === dayStr)
                const hasIncome = dayTxns.some(t => t.type === 'income')
                const hasExpense = dayTxns.some(t => t.type === 'expense')
                const isToday = dayStr === new Date().toISOString().slice(0, 10)
                cells.push(
                  <div
                    key={dayStr}
                    className={`calendar-day ${isToday ? 'today' : ''}`}
                    style={isToday ? { border: '2px solid var(--thogai-highlight-bronze, #C9974C)', position: 'relative' } : {}}
                    onClick={() => setSelectedDate(dayStr)}
                  >
                    <span className="day-number" style={isToday ? { color: 'var(--thogai-highlight-bronze, #C9974C)' } : {}}>{d}</span>
                    <div className="day-indicator-dots" style={{ display: 'flex', gap: '6px', justifyContent: 'center', marginTop: 'auto', paddingBottom: '8px' }}>
                      {hasIncome && <span className="dot income-dot" style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#2dd4bf', boxShadow: '0 0 8px #2dd4bf' }} />}
                      {hasExpense && <span className="dot expense-dot" style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#c084fc', boxShadow: '0 0 8px #c084fc' }} />}
                    </div>
                  </div>
                )
              }
              return cells
            })()}
          </div>
        ) : (
          <div className="grid-3 mt-2">
            {(() => {
              const maxMonthExpense = Math.max(...scaleTotals.months, 1);
              return Array.from({length: 12}, (_, i) => {
                const mDate = new Date(calendarDate.getFullYear(), i, 1); const mAmount = scaleTotals.months[i]
                return (
                  <div key={i} className="card" style={{cursor: 'pointer', padding: '1.5rem'}} onClick={() => {setCalendarDate(mDate); setCalendarScale('month')}}>
                    <div className="text-muted" style={{textTransform: 'uppercase', fontSize: '0.8rem', fontWeight: 700}}>{mDate.toLocaleString('default', {month:'short'})}</div>
                    <div style={{fontSize: '1.6rem', fontWeight: 800, margin: '0.5rem 0', fontFamily: 'Outfit, sans-serif'}}>{formatCurrency(mAmount)}</div>
                    <div className="meter" style={{height: '5px', marginTop: 0}}><span style={{width: `${Math.min(100, (mAmount / maxMonthExpense)*100)}%`, background: 'linear-gradient(to right, #0d9488, #0284c7)'}} /></div>
                  </div>
                )
              })
            })()}
          </div>
        )}
      </div>

      <div className="card mt-2">
        <div className="row-between mb-2">
          <h2>All Transactions</h2>
          <div style={{display: 'flex', flexWrap: 'wrap', gap: '0.75rem', width: '70%', justifyContent: 'flex-end'}}>
            <input placeholder="Search transactions..." value={filters.search} onChange={e => setFilters(f => ({...f, search: e.target.value}))} style={{width: '200px'}} />
            <select value={filters.type} onChange={e => setFilters(f => ({...f, type: e.target.value as any}))} style={{width: '130px'}}>
              <option value="all">All Types</option><option value="income">Income</option><option value="expense">Expense</option>
            </select>
            <select value={filters.category} onChange={e => setFilters(f => ({...f, category: e.target.value}))} style={{width: '150px'}}>
              <option value="all">All Categories</option>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <input type="date" placeholder="Start" value={filters.startDate} onChange={e => setFilters(f => ({...f, startDate: e.target.value}))} style={{width: '135px'}} />
            <input type="date" placeholder="End" value={filters.endDate} onChange={e => setFilters(f => ({...f, endDate: e.target.value}))} style={{width: '135px'}} />
          </div>
        </div>
        <div className="table-wrap" style={{maxHeight: '400px', overflowY: 'auto'}}>
          <table>
            <thead style={{position: 'sticky', top: 0, background: '#051215', zIndex: 1}}>
              <tr><th>Date</th><th>Type</th><th>Category</th><th>Note</th><th className="text-right">Amount</th><th></th></tr>
            </thead>
            <tbody>
              <tr style={{background: 'rgba(13, 148, 136, 0.05)'}}>
                <td><input type="date" value={transactionDraft.date} onChange={e => handleInlineUpdate('draft', 'date', e.target.value)} /></td>
                <td><select value={transactionDraft.type} onChange={e => handleInlineUpdate('draft', 'type', e.target.value)}><option value="expense">Expense</option><option value="income">Income</option></select></td>
                <td><select value={transactionDraft.category} onChange={e => handleInlineUpdate('draft', 'category', e.target.value)}>{categories.map(c => <option key={c} value={c}>{c}</option>)}</select></td>
                <td><input placeholder="Add note..." value={transactionDraft.note} onChange={e => handleInlineUpdate('draft', 'note', e.target.value)} /></td>
                <td><input type="number" placeholder="0.00" value={transactionDraft.amount||''} onChange={e => handleInlineUpdate('draft', 'amount', Number(e.target.value))} className="text-right" /></td>
                <td><button onClick={(e) => submitTransaction(e)} className="button-primary" style={{padding: '0.6rem 1.2rem', borderRadius: '12px'}}>Add</button></td>
              </tr>
              {filteredTransactions.slice().sort((a,b) => a.date < b.date ? 1 : -1).map(t => {
                const isEditing = editingId === t.id
                return (
                  <tr key={t.id} style={{background: isEditing ? 'rgba(217, 119, 6, 0.08)' : 'transparent'}}>
                    <td>{isEditing ? <input type="date" value={t.date} onChange={e => handleInlineUpdate(t.id, 'date', e.target.value)} /> : t.date}</td>
                    <td>{isEditing ? <select value={t.type} onChange={e => handleInlineUpdate(t.id, 'type', e.target.value)}><option value="income">Income</option><option value="expense">Expense</option></select> : <span className={`pill ${t.type}`}>{t.type}</span>}</td>
                    <td>{isEditing ? <select value={t.category} onChange={e => handleInlineUpdate(t.id, 'category', e.target.value)}>{categories.map(c => <option key={c} value={c}>{c}</option>)}</select> : t.category}</td>
                    <td>
                      {isEditing ? (
                        <input value={t.note} onChange={e => handleInlineUpdate(t.id, 'note', e.target.value)} />
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span>{t.note || '-'}</span>
                          {t.source === 'upi_sms' && (
                            <span style={{
                              fontSize: '0.65rem',
                              color: '#2dd4bf',
                              border: '1px solid rgba(13, 148, 136, 0.4)',
                              background: 'rgba(13, 148, 136, 0.1)',
                              padding: '1px 6px',
                              borderRadius: '4px',
                              fontWeight: 600
                            }}>
                              UPI SMS
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className={`text-right ${t.type === 'expense' ? 'text-danger' : 'text-success'}`} style={{fontWeight: 800, color: t.type === 'expense' ? '#fb7185' : '#2dd4bf'}}>{isEditing ? <input type="number" className="text-right" value={t.amount / 100} onChange={e => handleInlineUpdate(t.id, 'amount', Math.round(Number(e.target.value) * 100))} /> : formatCurrency(t.amount)}</td>
                    <td><div className="row-center" style={{gap: '0.5rem'}}><button className="text-button" onClick={() => editingId===t.id ? setEditingId(null) : setEditingId(t.id)}>{isEditing ? 'Save' : 'Edit'}</button><button className="text-button danger" onClick={() => updateState(deleteTransaction(state, t.id))}>Del</button></div></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
      {/* Floating Voice Logging Action */}
      <div className="floating-voice-action">
        <span className="floating-voice-label">Speak to Log</span>
        <button type="button" className={`mic-button ${isListening ? 'listening' : ''}`} onClick={() => { setIsChatOpen(true); setTimeout(() => toggleListening(), 100) }} aria-label="Floating Voice Log">
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round">
            <path stroke="none" d="M0 0h24v24H0z" fill="none"/>
            <rect x="9" y="2" width="6" height="11" rx="3" />
            <path d="M5 10a7 7 0 0 0 14 0" />
            <line x1="8" y1="21" x2="16" y2="21" />
            <line x1="12" y1="17" x2="12" y2="21" />
          </svg>
        </button>
      </div>
    </div>
  )

  const renderProfile = () => {
    const initials = user ? user.email.slice(0, 2).toUpperCase() : 'TA';
    return (
      <div className="animate-fade-in">
        <div className="grid-2">
          <div style={{display: 'flex', flexDirection: 'column', gap: '1.75rem'}}>
            <div className="card" style={{display: 'flex', alignItems: 'center', gap: '1.5rem'}}>
              <div style={{width: '72px', height: '72px', borderRadius: '50%', background: 'linear-gradient(135deg, #0d9488 0%, #0284c7 100%)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.8rem', fontWeight: 'bold', boxShadow: '0 0 15px rgba(13, 148, 136, 0.3)'}}>
                {initials}
              </div>
              <div>
                <h2 style={{margin: '0 0 0.25rem 0', fontSize: '1.4rem'}}>{user ? user.email : 'Local Guest Account'}</h2>
                <p className="text-muted" style={{margin: 0}}>{state.transactions.length} total entries • {state.workspaces.length} workspaces</p>
              </div>
            </div>

            <div className="card">
              <h2>🦚 Thogai Cloud Sync</h2>
              <div style={{display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.9rem'}}>
                {user ? (
                  <>
                    <p style={{color: '#2dd4bf', fontWeight: 600}}>✓ Sync Active</p>
                    <p className="text-muted">Your workspaces, transactions, accounts, and budgets are automatically synchronized to the cloud.</p>
                  </>
                ) : (
                  <>
                    <p style={{color: '#fb7185', fontWeight: 600}}>✗ Offline Mode</p>
                    <p className="text-muted">Data is stored locally in this browser. Sign in or sign up to backup your data and sync across devices.</p>
                    <button className="button-primary mt-1" onClick={() => { setAuthModalOpen(true); setAuthModalMode('signin'); setAuthError(null); }}>
                      Sign In / Sign Up
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="card">
              <h2>⚙️ Settings & Preferences</h2>
              <div style={{display: 'flex', flexDirection: 'column', gap: '1rem'}}>
                <div className="row-between" style={{background: 'rgba(255, 255, 255, 0.02)', padding: '1rem', borderRadius: '16px', border: '1px solid rgba(13, 148, 136, 0.15)'}}>
                  <div>
                    <strong style={{display: 'block'}}>Enable SMS Parsing Consent</strong>
                    <span className="text-muted" style={{fontSize: '0.8rem'}}>Allow Thogai to parse pasted bank transactions text.</span>
                  </div>
                  <label className="switch-container" style={{display: 'flex', alignItems: 'center', cursor: 'pointer'}}>
                    <input type="checkbox" checked={smsConsentEnabled} onChange={e => updateSmsConsent(e.target.checked)} style={{width: '20px', height: '20px', cursor: 'pointer'}} />
                  </label>
                </div>

                {/* Evening Nudges Card */}
                <div style={{
                  background: 'rgba(255, 255, 255, 0.02)',
                  padding: '1.25rem',
                  borderRadius: '20px',
                  border: '1px solid rgba(217, 119, 6, 0.25)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '1rem'
                }}>
                  <div className="row-between">
                    <div>
                      <strong style={{display: 'block', color: '#fbbf24'}}>🔔 Evening Logging Nudges</strong>
                      <span className="text-muted" style={{fontSize: '0.8rem'}}>Receive a daily reminder to log transactions and keep your streak.</span>
                    </div>
                    <label className="switch-container" style={{display: 'flex', alignItems: 'center', cursor: 'pointer'}}>
                      <input 
                        type="checkbox" 
                        checked={state.nudgeEnabled ?? true} 
                        onChange={e => handleNudgeToggle(e.target.checked)} 
                        style={{width: '20px', height: '20px', cursor: 'pointer'}} 
                      />
                    </label>
                  </div>
                  
                  {(state.nudgeEnabled ?? true) && (
                    <div className="row-between" style={{ borderTop: '1px solid rgba(217, 119, 6, 0.15)', paddingTop: '0.75rem' }}>
                      <span className="text-muted" style={{ fontSize: '0.85rem' }}>Nudge Time:</span>
                      <div className="row-center" style={{ gap: '0.75rem' }}>
                        <input 
                          type="time" 
                          value={state.nudgeTime ?? '20:00'} 
                          onChange={e => handleNudgeTimeChange(e.target.value)} 
                          style={{ 
                            padding: '0.4rem 0.75rem', 
                            borderRadius: '8px', 
                            background: 'rgba(5, 17, 20, 0.6)', 
                            border: '1px solid rgba(217, 119, 6, 0.3)',
                            color: '#e2fef7',
                            width: '120px'
                          }} 
                        />
                        <button 
                          type="button" 
                          className="button-secondary"
                          style={{ padding: '0.4rem 0.85rem', fontSize: '0.8rem', borderColor: 'rgba(217, 119, 6, 0.4)' }}
                          onClick={() => {
                            const title = "🦚 Thogai Daily Nudge (Test)"
                            const options = {
                              body: `Don't break your ${state.streakCurrent || 0}-day log streak! Log a transaction now to keep it going.`,
                              icon: '/favicon.ico'
                            }
                            if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
                              new Notification(title, options)
                            }
                            setNudgeAlert({
                              show: true,
                              message: `Don't break your ${state.streakCurrent || 0}-day log streak! Log a transaction now to keep it going. (Test Notification)`
                            })
                          }}
                        >
                          Test Nudge
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Logging Streak / Grace Status */}
                <div style={{
                  background: 'rgba(255, 255, 255, 0.02)',
                  padding: '1.25rem',
                  borderRadius: '20px',
                  border: '1px solid rgba(13, 148, 136, 0.15)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.75rem'
                }}>
                  <strong style={{display: 'block', color: '#2dd4bf'}}>🔥 Streak & Habit Stats</strong>
                  <div className="grid-2" style={{ gap: '1rem' }}>
                    <div style={{ background: 'rgba(5, 17, 20, 0.4)', padding: '0.75rem 1rem', borderRadius: '12px', border: '1px solid rgba(13, 148, 136, 0.1)' }}>
                      <span className="text-muted" style={{ fontSize: '0.8rem', display: 'block' }}>Current Streak</span>
                      <strong style={{ fontSize: '1.5rem', color: '#fbbf24' }}>{state.streakCurrent || 0} Days</strong>
                    </div>
                    <div style={{ background: 'rgba(5, 17, 20, 0.4)', padding: '0.75rem 1rem', borderRadius: '12px', border: '1px solid rgba(13, 148, 136, 0.1)' }}>
                      <span className="text-muted" style={{ fontSize: '0.8rem', display: 'block' }}>Longest Streak</span>
                      <strong style={{ fontSize: '1.5rem', color: '#2dd4bf' }}>{state.streakLongest || 0} Days</strong>
                    </div>
                  </div>
                  <div className="row-between" style={{ borderTop: '1px solid rgba(13, 148, 136, 0.1)', paddingTop: '0.75rem', fontSize: '0.85rem' }}>
                    <span className="text-muted">Monthly Grace (Streak-Freeze):</span>
                    <strong style={{ color: state.graceUsedThisMonth ? '#fb7185' : '#2dd4bf' }}>
                      {state.graceUsedThisMonth ? 'Used this Month ❄️' : 'Available (1/month) ✨'}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <h2>💬 WhatsApp Integration</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: '0.9rem' }}>
                {!user ? (
                  <p className="text-muted">Please sign in to link your WhatsApp number.</p>
                ) : (
                  <>
                    {waStatus.phone ? (
                      <div>
                        {waStatus.verified ? (
                          <div style={{ background: 'rgba(16, 185, 129, 0.05)', border: '1px solid rgba(16, 185, 129, 0.2)', padding: '1rem', borderRadius: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                              <p style={{ color: '#10b981', fontWeight: 600, margin: 0 }}>✓ Linked & Verified</p>
                              <p className="text-muted" style={{ margin: '0.25rem 0 0 0' }}>Phone: +{waStatus.phone}</p>
                            </div>
                            <button className="text-button danger" onClick={handleUnlinkWa}>Unlink</button>
                          </div>
                        ) : (
                          <div style={{ background: 'rgba(217, 119, 6, 0.05)', border: '1px solid rgba(217, 119, 6, 0.2)', padding: '1rem', borderRadius: '16px' }}>
                            <p style={{ color: '#fbbf24', fontWeight: 600, margin: '0 0 0.5rem 0' }}>⚡ Verification Pending</p>
                            <p className="text-muted" style={{ margin: '0 0 1rem 0' }}>A code was sent to +{waStatus.phone} via WhatsApp. Enter it below:</p>
                            <form onSubmit={handleVerifyWa} className="row-center" style={{ gap: '0.75rem' }}>
                              <input placeholder="Enter 6-digit code..." value={waCodeInput} onChange={e => setWaCodeInput(e.target.value)} maxLength={6} required style={{ flex: 1 }} />
                              <button type="submit" className="button-primary" style={{ padding: '0.85rem 1.5rem' }}>Verify</button>
                            </form>
                            <button className="text-button mt-1" style={{ color: '#fb7185' }} onClick={handleUnlinkWa}>Cancel & Unlink</button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <form onSubmit={handleLinkWa} className="form-grid">
                        <p className="text-muted">Link your WhatsApp number to log expenses hands-free by messaging the bot.</p>
                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                          <input placeholder="Phone with country code (e.g. 919876543210)" value={waPhoneInput} onChange={e => setWaPhoneInput(e.target.value)} required style={{ flex: 1 }} />
                          <button type="submit" className="button-primary" style={{ padding: '0.85rem 1.5rem' }}>Link Number</button>
                        </div>
                      </form>
                    )}
                    {waStatusMsg && (
                      <div style={{
                        color: waStatusMsg.type === 'success' ? '#2dd4bf' : waStatusMsg.type === 'error' ? '#fb7185' : '#a5f3fc',
                        fontSize: '0.85rem',
                        marginTop: '0.5rem'
                      }}>
                        {waStatusMsg.text}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="card">
              <h2>📂 Workspaces</h2>
              <div style={{display: 'flex', flexDirection: 'column', gap: '0.85rem'}}>
                {state.workspaces.map(ws => (
                  <div key={ws.id} className="row-between" style={{padding: '1rem', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '16px', border: state.activeWorkspaceId === ws.id ? '2px solid #2dd4bf' : '1px solid rgba(13, 148, 136, 0.15)', transition: 'all 0.3s'}}>
                    <div>
                      <div style={{fontWeight: 700}}>{ws.name}</div>
                      <div className="text-muted" style={{fontSize: '0.8rem'}}>Type: {ws.type}</div>
                    </div>
                    <div className="row-center">
                      {state.activeWorkspaceId !== ws.id && <button className="button-secondary" style={{padding: '0.5rem 1rem', borderRadius: '12px'}} onClick={() => updateState(switchWorkspace(state, ws.id))}>Switch</button>}
                      {state.workspaces.length > 1 && <button className="text-button danger" onClick={() => {
                        const nextActiveWs = state.activeWorkspaceId === ws.id ? state.workspaces.find(w => w.id !== ws.id)!.id : state.activeWorkspaceId;
                        updateState({
                          ...state,
                          workspaces: state.workspaces.filter(w => w.id !== ws.id),
                          activeWorkspaceId: nextActiveWs
                        })
                      }}>Delete</button>}
                    </div>
                  </div>
                ))}
                <form className="row-center mt-1" onSubmit={handleWorkspaceAdd}>
                  <input placeholder="New workspace name..." value={wsDraftName} onChange={e => setWsDraftName(e.target.value)} />
                  <button type="submit" className="button-primary" style={{padding: '0.85rem 1.5rem'}}>Add</button>
                </form>
              </div>
            </div>
            
            <div className="card">
              <h2>💳 Financial Accounts</h2>
              <form className="form-grid mb-2" onSubmit={(e) => { e.preventDefault(); if(accountDraft.name){ const balancePaise = Math.round(Number(accountDraft.details.balance || 0) * 100); updateState(createAccount(state, {...accountDraft, details: {...accountDraft.details, balance: balancePaise}})); setAccountDraft({name: '', type: 'card', details: {bankName: '', lastFour: '', interestRate: 0, dueDate: '', balance: 0}}) }}}>
                <div className="grid-2">
                  <input placeholder="Account Name (e.g. HDFC Credit)" value={accountDraft.name} onChange={e => setAccountDraft({...accountDraft, name: e.target.value})} required />
                  <select value={accountDraft.type} onChange={e => setAccountDraft({...accountDraft, type: e.target.value as any})}><option value="card">Credit Card</option><option value="savings">Savings</option><option value="loan">Loan</option><option value="deposit">Deposit</option></select>
                </div>
                <div className="grid-2">
                  <input type="number" placeholder="Current Balance / Limit" value={accountDraft.details.balance || ''} onChange={e => setAccountDraft({...accountDraft, details: {...accountDraft.details, balance: Number(e.target.value)}})} required />
                  <input placeholder="Last 4 Digits (Optional)" maxLength={4} value={accountDraft.details.lastFour} onChange={e => setAccountDraft({...accountDraft, details: {...accountDraft.details, lastFour: e.target.value}})} />
                </div>
                <button type="submit" className="button-primary">Create Account</button>
              </form>
              <div style={{display: 'flex', flexDirection: 'column', gap: '0.75rem'}}>
                {state.accounts.map(acc => (
                  <div key={acc.id} className="row-between" style={{padding: '1rem', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '16px', border: '1px solid rgba(13, 148, 136, 0.1)'}}>
                    <div><strong style={{display: 'block'}}>{acc.name}</strong><span className="text-muted" style={{fontSize: '0.85rem'}}>{acc.type.toUpperCase()} • Balance: {formatCurrency(acc.details.balance)}</span></div>
                    <button className="text-button danger" onClick={() => updateState({...state, accounts: state.accounts.filter(a => a.id !== acc.id)})}>Remove</button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div style={{display: 'flex', flexDirection: 'column', gap: '1.75rem'}}>
            <div className="card">
              <h2>🎯 Category Budgets</h2>
              <form className="form-grid mb-2" onSubmit={(e) => { e.preventDefault(); if(budgetDraft.limit > 0){ const limitPaise = Math.round(Number(budgetDraft.limit) * 100); updateState(setBudget(state, {category: budgetDraft.category, limit: limitPaise, month: budgetDraft.month})); }}}>
                <div className="grid-2">
                  <input type="month" value={budgetDraft.month} onChange={e => setBudgetDraft(c => ({...c, month: e.target.value}))} />
                  <select value={budgetDraft.category} onChange={e => setBudgetDraft(c => ({...c, category: e.target.value}))}>{categories.map(c => <option key={c} value={c}>{c}</option>)}</select>
                </div>
                <input type="number" placeholder="Budget Limit Amount" min="0" step="0.01" value={budgetDraft.limit||''} onChange={e => setBudgetDraft(c => ({...c, limit: Number(e.target.value)}))} />
                <button type="submit" className="button-primary">Set Budget</button>
              </form>
              <div style={{display: 'flex', flexDirection: 'column', gap: '0.75rem'}}>
                {workspaceBudgets.filter(b => b.month === month).map(b => (
                  <div key={b.id} className="row-between" style={{padding: '1rem', background: 'rgba(255, 255, 255, 0.02)', borderRadius: '16px', border: '1px solid rgba(13, 148, 136, 0.1)'}}>
                    <div><strong style={{display: 'block'}}>{b.category}</strong><span className="text-muted" style={{fontSize: '0.85rem'}}>Limit: {formatCurrency(b.limit)}</span></div>
                    <button className="text-button danger" onClick={() => updateState({...state, budgets: state.budgets.filter(x => x.id !== b.id)})}>Remove</button>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <h2>⚙️ Data Management</h2>
              <p className="text-muted mb-2" style={{fontSize: '0.9rem'}}>Thogai AI stores data locally in your browser. Export frequently to back up your records.</p>
              <div className="row-center">
                <button className="button-secondary flex-1" onClick={exportData}>💾 Export Data (JSON)</button>
                <button className="button-danger flex-1" onClick={() => { if(confirm('Are you sure? This deletes ALL data.')) { localStorage.removeItem('finance-tracker:v1'); window.location.reload() } }}>🗑️ Factory Reset</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const renderGoals = () => {
    const workspaceGoals = state.goals.filter(g => g.workspaceId === state.activeWorkspaceId)

    return (
      <div className="animate-fade-in">
        <div className="row-between mb-2">
          <h2>🎯 Savings Goals & Jars</h2>
        </div>

        <div className="grid-2">
          <div className="card">
            <h2>✨ Create New Savings Goal</h2>
            <form onSubmit={handleCreateGoal} className="form-grid">
              <label>
                Goal Name
                <input 
                  placeholder="e.g. New Laptop, Bike Fund" 
                  value={goalNameDraft} 
                  onChange={e => setGoalNameDraft(e.target.value)} 
                  required 
                />
              </label>
              <div className="grid-2">
                <label>
                  Target Amount (₹)
                  <input 
                    type="number" 
                    placeholder="e.g. 50000" 
                    value={goalTargetDraft} 
                    onChange={e => setGoalTargetDraft(e.target.value)} 
                    required 
                  />
                </label>
                <label>
                  Emoji Icon
                  <select 
                    value={goalEmojiDraft} 
                    onChange={e => setGoalEmojiDraft(e.target.value)}
                  >
                    <option value="🎯">🎯 Target</option>
                    <option value="💻">💻 Tech</option>
                    <option value="🚗">🚗 Vehicle</option>
                    <option value="✈️">✈️ Travel</option>
                    <option value="🏠">🏠 House</option>
                    <option value="💍">💍 Jewel</option>
                    <option value="🎓">🎓 Edu</option>
                    <option value="💰">💰 Cash</option>
                  </select>
                </label>
              </div>
              <button type="submit" className="button-primary">Create Goal</button>
            </form>
          </div>

          <div className="card" style={{ background: 'radial-gradient(circle at 100% 0%, rgba(13, 148, 136, 0.15) 0%, transparent 60%), var(--bg-card)' }}>
            <h2>💡 Smart Saving Tip</h2>
            <p className="text-muted" style={{ lineHeight: '1.6', fontSize: '0.95rem' }}>
              Setting visual saving goals makes you **2.5x more likely** to stick to your budget. 
              Each time you contribute, your goal's customized savings jar will fill up. 
              Try telling **Thogai AI** in the chat: 
              <br />
              <strong style={{ color: '#2dd4bf' }}>"Save 5000 for my Laptop"</strong> or 
              <strong style={{ color: '#2dd4bf' }}>"Create a savings goal for Bike with target 120000"</strong>.
            </p>
          </div>
        </div>

        <div className="goals-grid mt-2">
          {workspaceGoals.map(goal => {
            const percent = goal.targetAmount > 0 ? Math.round((goal.savedAmount / goal.targetAmount) * 100) : 0
            const isCelebrating = celebratingGoalId === goal.id

            return (
              <div key={goal.id} className="goal-card">
                <div className="goal-header">
                  <div className="row-center" style={{ gap: '0.75rem' }}>
                    <div className="goal-emoji-wrapper">{goal.emoji || '🎯'}</div>
                    <div className="goal-title">{goal.name}</div>
                  </div>
                  <button 
                    className="text-button danger" 
                    onClick={() => updateState({ ...state, goals: state.goals.filter(g => g.id !== goal.id) })}
                    style={{ padding: 0 }}
                  >
                    Delete
                  </button>
                </div>

                <div className={`jar-container ${isCelebrating ? 'celebrate' : ''}`}>
                  <svg viewBox="0 0 100 130" className="jar-svg">
                    <defs>
                      <linearGradient id={`liquidGrad-${goal.id}`} x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#2dd4bf" />
                        <stop offset="100%" stopColor="#0d9488" />
                      </linearGradient>
                      <linearGradient id={`completedGrad-${goal.id}`} x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#38bdf8" />
                        <stop offset="100%" stopColor="#d97706" />
                      </linearGradient>
                      <clipPath id={`jarClip-${goal.id}`}>
                        <path d="M 35 28 C 23 38 20 50 20 60 L 20 115 C 20 122 28 125 50 125 C 72 125 80 122 80 115 L 80 60 C 80 50 77 38 65 28 Z" />
                      </clipPath>
                    </defs>

                    <g clipPath={`url(#jarClip-${goal.id})`}>
                      <rect 
                        x="0" 
                        y={125 - Math.min(percent, 100) / 100 * 97} 
                        width="100" 
                        height={Math.min(percent, 100) / 100 * 97} 
                        fill={percent >= 100 ? `url(#completedGrad-${goal.id})` : `url(#liquidGrad-${goal.id})`}
                        className="jar-fill"
                      />
                    </g>

                    <path 
                      d="M 35 20 L 65 20 M 32 28 L 68 28 M 35 28 C 23 38 20 50 20 60 L 20 115 C 20 122 28 125 50 125 C 72 125 80 122 80 115 L 80 60 C 80 50 77 38 65 28 Z" 
                      className="jar-outline"
                    />

                    <path d="M 25 65 C 25 55 28 45 35 38" stroke="rgba(255, 255, 255, 0.2)" strokeWidth="2" fill="none" strokeLinecap="round" />
                  </svg>
                </div>

                <div className="goal-stats">
                  <span>Saved: {formatCurrency(goal.savedAmount)}</span>
                  <span>Target: {formatCurrency(goal.targetAmount)}</span>
                </div>

                <div className="goal-progress-bar-bg">
                  <div 
                    className="goal-progress-bar-fill" 
                    style={{ width: `${Math.min(percent, 100)}%` }}
                  />
                </div>

                <div style={{ textAlign: 'center', fontSize: '0.85rem', fontWeight: 700, color: percent >= 100 ? '#38bdf8' : '#2dd4bf' }}>
                  {percent}% Completed {percent >= 100 && '🎉'}
                </div>

                <div className="goal-actions">
                  <button 
                    className="button-secondary" 
                    onClick={() => handleContributeToGoal(goal.id, 100000)}
                  >
                    +₹1,000
                  </button>
                  <button 
                    className="button-secondary" 
                    onClick={() => handleContributeToGoal(goal.id, 500000)}
                  >
                    +₹5,000
                  </button>
                  <button 
                    className="button-primary" 
                    onClick={() => {
                      const inputAmt = prompt("Enter contribution amount (₹):")
                      if (inputAmt) {
                        const amt = Number(inputAmt)
                        if (!isNaN(amt) && amt > 0) {
                          handleContributeToGoal(goal.id, Math.round(amt * 100))
                        }
                      }
                    }}
                    style={{ padding: '0.5rem 0.75rem' }}
                  >
                    Custom
                  </button>
                </div>
              </div>
            )
          })}

          {workspaceGoals.length === 0 && (
            <div className="card w-full text-center" style={{ gridColumn: '1 / -1', padding: '3rem' }}>
              <span style={{ fontSize: '3rem' }}>🎯</span>
              <h3 className="mt-1">No savings goals created yet.</h3>
              <p className="text-muted mt-1">Create one above or ask Thogai AI to add one for you!</p>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="app-shell">
      {nudgeAlert && nudgeAlert.show && (
        <div style={{
          position: 'fixed',
          top: '2rem',
          right: '2rem',
          zIndex: 10000,
          background: 'rgba(5, 17, 20, 0.85)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          border: '1px solid rgba(217, 119, 6, 0.4)',
          borderRadius: '20px',
          padding: '1.25rem 1.75rem',
          boxShadow: '0 10px 30px rgba(0,0,0,0.5), 0 0 20px rgba(217, 119, 6, 0.15)',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          animation: 'slideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
          maxWidth: '380px'
        }}>
          <span style={{ fontSize: '1.5rem' }}>🔥</span>
          <div style={{ flex: 1 }}>
            <strong style={{ display: 'block', color: '#fbbf24', fontSize: '0.95rem' }}>Daily Habit Nudge</strong>
            <span style={{ fontSize: '0.85rem', color: '#e2fef7' }}>{nudgeAlert.message}</span>
          </div>
          <button className="text-button" style={{ color: '#a5f3fc', fontSize: '0.85rem', padding: '0.25rem' }} onClick={() => setNudgeAlert(null)}>✕</button>
        </div>
      )}
      <nav className="main-nav">
        <div className="nav-brand"><span>🦚</span> Thogai AI</div>
        <div className="nav-links">
          <button className={`nav-item ${view === 'home' ? 'active' : ''}`} onClick={() => setView('home')}><span>📊</span> Home</button>
          <button className={`nav-item ${view === 'log' ? 'active' : ''}`} onClick={() => setView('log')}><span>📅</span> Calendar Log</button>
          <button className={`nav-item ${view === 'goals' ? 'active' : ''}`} onClick={() => setView('goals')}><span>🎯</span> Savings Goals</button>
          <button className={`nav-item ${view === 'profile' ? 'active' : ''}`} onClick={() => setView('profile')}><span>👤</span> Settings & Profile</button>
        </div>
      </nav>

      <main className="main-content">
        <div className="top-bar">
          <div className="workspace-badge">{activeWorkspace.name} Workspace</div>
          {state.streakCurrent !== undefined && state.streakCurrent > 0 && (
            <div 
              className={`streak-indicator ${state.streakCurrent > 3 ? 'hot' : ''}`}
              title={`Active Log Streak: ${state.streakCurrent} days. Longest streak: ${state.streakLongest} days. Monthly grace available: ${state.graceUsedThisMonth ? 'No' : 'Yes'}`}
            >
              🔥 <span className="streak-count">{state.streakCurrent}</span> Day Streak
            </div>
          )}
          <div className="auth-status-container" style={{ marginLeft: 'auto' }}>
            {user ? (
              <div className="user-logged-in" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <span className="user-email" style={{ fontSize: '0.9rem', color: '#5eead4', fontWeight: 600 }}>👤 {user.email}</span>
                <button className="button-secondary size-sm" style={{ padding: '0.4rem 0.8rem', borderRadius: '8px', fontSize: '0.85rem' }} onClick={handleSignOut}>Sign Out</button>
              </div>
            ) : (
              <button className="button-primary size-sm" style={{ padding: '0.4rem 0.8rem', borderRadius: '8px', fontSize: '0.85rem' }} onClick={() => { setAuthModalOpen(true); setAuthModalMode('signin'); setAuthError(null); }}>
                👤 Sign In
              </button>
            )}
          </div>
        </div>

        {view === 'home' && renderHome()}
        {view === 'log' && renderLog()}
        {view === 'goals' && renderGoals()}
        {view === 'profile' && renderProfile()}
      </main>

      {/* Global AI Chatbot */}
      <button className="chatbot-fab" onClick={() => setIsChatOpen(!isChatOpen)} aria-label="Toggle Chat">
        <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round">
          <path stroke="none" d="M0 0h24v24H0z" fill="none"/>
          <path d="M3 20l1.3 -3.9a9 8 0 1 1 3.4 2.9l-4.7 1" />
        </svg>
      </button>
      
      {isChatOpen && (
        <div className="chatbot-window">
          <div className="chatbot-header">
            <h3 style={{margin: 0, fontSize: '1.1rem'}}>Thogai AI Assistant</h3>
            <button className="text-button" style={{color: 'white', padding: 0}} onClick={() => setIsChatOpen(false)}>✕</button>
          </div>
          <div className="chatbot-messages">
            {chatMessages.map((m, i) => (
              <div key={i} className={`chat-message ${m.role}`}>
                <div>{m.text}</div>
                {m.executedAction && (
                  <div className="action-confirm-chip">
                    {m.executedAction}
                  </div>
                )}
              </div>
            ))}
            {isAiTyping && (
              <div className="chat-message ai typing">
                <span className="dot"></span>
                <span className="dot"></span>
                <span className="dot"></span>
              </div>
            )}
          </div>
          {micError && (
            <div className="voice-error-banner">
              <span>{micError}</span>
              <button type="button" onClick={() => setMicError(null)}>✕</button>
            </div>
          )}
          <form className="chat-input-area" onSubmit={e => { e.preventDefault(); if(!chatInput.trim()) return; processChatMessage(chatInput.trim()); setChatInput('') }}>
            <button type="button" className="speech-lang-toggle" onClick={() => setSpeechLanguage(prev => prev === 'en-IN' ? 'ta-IN' : 'en-IN')}>
              {speechLanguage === 'en-IN' ? 'EN' : 'தமிழ்'}
            </button>
            <input placeholder="Ask me to log an expense..." value={chatInput} onChange={e => setChatInput(e.target.value)} style={{flex: 1, borderRadius: '99px', padding: '0.75rem 1.25rem'}} />
            <button type="button" className={`mic-button ${isListening ? 'listening' : ''}`} onClick={toggleListening} aria-label="Voice Log">
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round">
                <path stroke="none" d="M0 0h24v24H0z" fill="none"/>
                <rect x="9" y="2" width="6" height="11" rx="3" />
                <path d="M5 10a7 7 0 0 0 14 0" />
                <line x1="8" y1="21" x2="16" y2="21" />
                <line x1="12" y1="17" x2="12" y2="21" />
              </svg>
            </button>
            <button type="submit" className="button-primary" style={{borderRadius: '99px', width: '45px', height: '45px', padding: 0}}>↑</button>
          </form>
        </div>
      )}

      {/* Modals */}
      {selectedDate && (
        <div className="overlay" onClick={() => { setSelectedDate(null); setQuickAddChips([]); }}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="row-between mb-2">
              <h2>Entries for {selectedDate}</h2>
              <button className="text-button" onClick={() => { setSelectedDate(null); setQuickAddChips([]); }}>Close</button>
            </div>
            <div style={{maxHeight: '220px', overflowY: 'auto', marginBottom: '1.5rem', background: 'rgba(5, 17, 20, 0.5)', border: '1px solid rgba(13, 148, 136, 0.1)', borderRadius: '16px', padding: '1rem'}}>
              {workspaceTransactions.filter(t => t.date === selectedDate).length === 0 ? <p className="text-muted text-center" style={{fontStyle: 'italic', fontSize: '0.9rem'}}>No entries logged for this date.</p> : 
                workspaceTransactions.filter(t => t.date === selectedDate).map(t => (
                  <div key={t.id} className="row-between" style={{padding: '0.75rem 0', borderBottom: '1px solid rgba(13, 148, 136, 0.1)'}}>
                    <div><div style={{fontWeight: 700}}>{t.note}</div><div className="text-muted" style={{fontSize: '0.75rem'}}>{t.category}</div></div>
                    <div className="row-center">
                      <div style={{fontWeight: 800, color: t.type === 'expense' ? '#fb7185' : '#2dd4bf'}}>{t.type === 'expense' ? '-' : '+'}{formatCurrency(t.amount)}</div>
                      <button className="text-button danger" style={{padding: '0.2rem 0.5rem', fontSize: '0.8rem', marginLeft: '1rem'}} onClick={() => updateState(deleteTransaction(state, t.id))}>Del</button>
                    </div>
                  </div>
                ))
              }
            </div>

            <div style={{display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', background: 'rgba(255,255,255,0.05)', padding: '0.2rem', borderRadius: '12px'}}>
              <button className="button-secondary flex-1" style={{padding: '0.5rem', background: modalTab==='ai'?'rgba(13, 148, 136, 0.2)':'transparent', borderColor: 'transparent'}} onClick={() => setModalTab('ai')}>✨ AI Quick Add</button>
              <button className="button-secondary flex-1" style={{padding: '0.5rem', background: modalTab==='manual'?'rgba(13, 148, 136, 0.2)':'transparent', borderColor: 'transparent'}} onClick={() => setModalTab('manual')}>📝 Manual Add</button>
            </div>

            {modalTab === 'ai' ? (
              <div>
                {quickAddChips.length === 0 ? (
                  <>
                    <textarea placeholder="Ex: Breakfast 15, Taxi 20..." value={dailyNote} onChange={e => setDailyNote(e.target.value)} rows={3} style={{background: 'rgba(5, 17, 20, 0.6)'}} />
                    <button className="button-primary w-full mt-2" onClick={analyzeDailyNote}>Analyze Entries</button>
                  </>
                ) : (
                  <div>
                    <h3 style={{fontSize: '0.95rem', marginBottom: '0.5rem'}}>Verify Parsed Entries:</h3>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', margin: '0.75rem 0', maxHeight: '150px', overflowY: 'auto' }}>
                      {quickAddChips.map((chip, idx) => (
                        <div key={idx} style={{ background: 'rgba(13, 148, 136, 0.15)', border: '1px solid var(--border)', borderRadius: '12px', padding: '0.5rem 0.75rem', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem' }}>
                          <span>{chip.note}: {formatCurrency(Math.round(chip.amount * 100))} ({chip.type})</span>
                          <button style={{ background: 'none', border: 'none', color: '#fb7185', cursor: 'pointer', fontWeight: 'bold', fontSize: '1rem', padding: 0 }} onClick={() => setQuickAddChips(prev => prev.filter((_, i) => i !== idx))}>×</button>
                        </div>
                      ))}
                    </div>
                    <div className="row-center mt-2" style={{ gap: '0.75rem' }}>
                      <button className="button-secondary flex-1" onClick={() => setQuickAddChips([])}>Reset</button>
                      <button className="button-primary flex-1" onClick={() => {
                        let nextState = state;
                        for (const chip of quickAddChips) {
                          nextState = logTransaction(nextState, {
                            type: chip.type,
                            category: chip.category || 'Other',
                            amount: Math.round(chip.amount * 100),
                            date: selectedDate,
                            note: chip.note
                          });
                        }
                        updateState(nextState);
                        setQuickAddChips([]);
                        setDailyNote('');
                        setSelectedDate(null);
                      }}>Commit Entries</button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="form-grid">
                <div className="grid-2">
                  <label>
                    Type
                    <select value={manualType} onChange={e => setManualType(e.target.value as TransactionType)}>
                      <option value="expense">Expense</option>
                      <option value="income">Income</option>
                    </select>
                  </label>
                  <label>
                    Category
                    <select value={manualCategory} onChange={e => setManualCategory(e.target.value)}>
                      {categories.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                </div>
                <div className="grid-2">
                  <label>
                    Amount
                    <input type="number" placeholder="0.00" value={manualAmount} onChange={e => setManualAmount(e.target.value)} />
                  </label>
                  <label>
                    Note
                    <input placeholder="Add note..." value={manualNote} onChange={e => setManualNote(e.target.value)} />
                  </label>
                </div>
                <button className="button-primary w-full mt-1" onClick={submitManualModalTransaction}>Save Entry</button>
              </div>
            )}
          </div>
        </div>
      )}

      {showMappingModal && (
        <div className="overlay" onClick={() => setShowMappingModal(false)}>
          <div className="modal" style={{ maxWidth: '600px' }} onClick={e => e.stopPropagation()}>
            <div className="row-between mb-2">
              <div>
                <h2 style={{ margin: 0 }}>Column Mapping Fallback</h2>
                <p className="text-muted">Auto-mapping failed. Map columns manually.</p>
              </div>
              <button className="text-button" onClick={() => setShowMappingModal(false)}>Cancel</button>
            </div>

            <div className="form-grid mb-3" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1rem' }}>
              <label>
                Date Column
                <select value={columnMapping.dateKey} onChange={e => setColumnMapping(prev => ({ ...prev, dateKey: e.target.value }))}>
                  <option value="">-- Select --</option>
                  {rawHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
              <label>
                Amount Column
                <select value={columnMapping.amountKey} onChange={e => setColumnMapping(prev => ({ ...prev, amountKey: e.target.value }))}>
                  <option value="">-- Select --</option>
                  {rawHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
              <label>
                Note/Desc Column
                <select value={columnMapping.noteKey} onChange={e => setColumnMapping(prev => ({ ...prev, noteKey: e.target.value }))}>
                  <option value="">-- None --</option>
                  {rawHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
            </div>

            {rawRows.length > 0 && (
              <div style={{ maxHeight: '200px', overflow: 'auto', border: '1px solid var(--border)', borderRadius: '12px', padding: '0.5rem', marginBottom: '1.5rem', fontSize: '0.8rem', background: 'rgba(5, 17, 20, 0.3)' }}>
                <h4 style={{ margin: '0 0 0.5rem 0' }}>Data Preview (First {Math.min(rawRows.length, 5)} rows)</h4>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: '#051215', textAlign: 'left' }}>
                      {rawHeaders.map(h => <th key={h} style={{ padding: '4px 8px', borderBottom: '1px solid var(--border)' }}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {rawRows.slice(0, 5).map((row, i) => (
                      <tr key={i}>
                        {rawHeaders.map(h => <td key={h} style={{ padding: '4px 8px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }}>{String(row[h] || '')}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <button className="button-primary w-full" onClick={applyColumnMapping}>Apply Mapping & Preview</button>
          </div>
        </div>
      )}

      {showImporter && (
        <div className="overlay" onClick={() => setShowImporter(false)}>
          <div className="modal lg" onClick={e => e.stopPropagation()}>
            <div className="row-between mb-2">
              <div>
                <h2 style={{margin: 0}}>Review {importPreview.length} Entries</h2>
                <p className="text-muted">Review before adding to your calendar folder.</p>
              </div>
              <button className="text-button" onClick={() => setShowImporter(false)}>Cancel</button>
            </div>

            {/* Bulk Action Toolbar */}
            <div className="row-between mb-3" style={{ background: 'rgba(13, 148, 136, 0.05)', border: '1px solid rgba(13, 148, 136, 0.2)', borderRadius: '14px', padding: '0.75rem 1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Bulk Actions ({selectedPreviewIndexes.size} selected):</span>
                <select 
                  value={bulkCategory} 
                  onChange={e => setBulkCategory(e.target.value)} 
                  style={{ width: 'auto', padding: '4px 8px', fontSize: '0.8rem' }}
                >
                  {state.categories.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <button 
                  className="button-secondary size-sm" 
                  onClick={() => handleBulkCategorize(bulkCategory)}
                  disabled={selectedPreviewIndexes.size === 0}
                  style={{ padding: '4px 12px', fontSize: '0.8rem' }}
                >
                  Set Category
                </button>
                <button 
                  className="button-secondary size-sm" 
                  onClick={handleExcludeSelected}
                  disabled={selectedPreviewIndexes.size === 0}
                  style={{ padding: '4px 12px', fontSize: '0.8rem', color: '#fb7185', borderColor: 'rgba(251, 113, 133, 0.3)' }}
                >
                  Exclude Rows
                </button>
              </div>
            </div>

             <div style={{flex: 1, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '12px', marginBottom: '1.5rem', background: 'rgba(5, 17, 20, 0.3)'}}>
              <table style={{fontSize: '0.85rem'}}>
                <thead style={{background: '#051215'}}>
                  <tr>
                    <th style={{ width: '40px', textAlign: 'center' }}>
                      <input 
                        type="checkbox" 
                        checked={selectedPreviewIndexes.size === importPreview.length && importPreview.length > 0} 
                        onChange={e => handleSelectAll(e.target.checked)} 
                      />
                    </th>
                    <th>Date</th>
                    <th>Note</th>
                    <th className="text-right">Amount</th>
                    <th>Category</th>
                    <th style={{ textAlign: 'center' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {importPreview.map((pt, i) => {
                    const isDup = isDuplicateTransaction(pt)
                    return (
                      <tr key={i}>
                        <td style={{ textAlign: 'center' }}>
                          <input 
                            type="checkbox" 
                            checked={selectedPreviewIndexes.has(i)} 
                            onChange={() => handleToggleRowSelection(i)} 
                          />
                        </td>
                        <td>{pt.date}</td>
                        <td>{pt.note}</td>
                        <td className={`text-right ${pt.type === 'expense' ? 'text-danger' : 'text-success'}`} style={{color: pt.type === 'expense' ? '#fb7185' : '#2dd4bf', fontWeight: 700}}>{formatCurrency(pt.amount)}</td>
                        <td>
                          <select 
                            value={pt.category || (pt.type === 'income' ? 'Salary' : 'Other')} 
                            onChange={e => handleRowCategoryChange(i, e.target.value)}
                            style={{ padding: '2px 4px', fontSize: '0.8rem', border: '1px solid var(--border)', borderRadius: '6px', background: '#051215' }}
                          >
                            {state.categories.map(c => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          {isDup ? (
                            <span style={{ display: 'inline-block', padding: '2px 6px', borderRadius: '4px', background: 'rgba(239, 68, 68, 0.15)', color: '#fca5a5', fontSize: '0.7rem', fontWeight: 'bold' }}>Duplicate</span>
                          ) : (
                            <span style={{ display: 'inline-block', padding: '2px 6px', borderRadius: '4px', background: 'rgba(45, 212, 191, 0.15)', color: '#2dd4bf', fontSize: '0.7rem', fontWeight: 'bold' }}>New</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <button className="button-primary w-full" onClick={confirmImport} disabled={selectedPreviewIndexes.size === 0}>
              Add {selectedPreviewIndexes.size} Transactions
            </button>
          </div>
        </div>
      )}

      {/* Auth Modal */}
      {authModalOpen && (
        <div className="overlay" onClick={() => setAuthModalOpen(false)}>
          <div className="modal auth-modal" onClick={e => e.stopPropagation()}>
            <div className="row-between mb-2">
              <h2>{authModalMode === 'signin' ? 'Sign In to Thogai' : 'Create Account'}</h2>
              <button className="text-button" onClick={() => setAuthModalOpen(false)}>✕</button>
            </div>
            
            {authError && (
              <div className="error-alert mb-2" style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', color: '#fca5a5', padding: '0.75rem 1rem', borderRadius: '12px', fontSize: '0.9rem' }}>
                ⚠️ {authError}
              </div>
            )}
            
            <form onSubmit={handleAuthSubmit} className="form-grid">
              <label>
                Email Address
                <input 
                  type="email" 
                  placeholder="name@example.com" 
                  value={authEmail} 
                  onChange={e => setAuthEmail(e.target.value)} 
                  required 
                />
              </label>
              
              <label>
                Password
                <input 
                  type="password" 
                  placeholder="••••••••" 
                  value={authPassword} 
                  onChange={e => setAuthPassword(e.target.value)} 
                  required 
                />
              </label>
              
              <button type="submit" className="button-primary w-full mt-1" disabled={isAuthLoading} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '42px' }}>
                {isAuthLoading ? (
                  <span className="spinner"></span>
                ) : authModalMode === 'signin' ? (
                  'Sign In'
                ) : (
                  'Sign Up'
                )}
              </button>
            </form>
            
            <div className="auth-modal-switch mt-2 text-center">
              {authModalMode === 'signin' ? (
                <p className="text-muted" style={{ fontSize: '0.85rem' }}>
                  Don't have an account?{' '}
                  <span className="text-button" style={{ color: 'var(--peacock-teal)', fontWeight: 600, cursor: 'pointer' }} onClick={() => { setAuthModalMode('signup'); setAuthError(null); }}>
                    Sign Up
                  </span>
                </p>
              ) : (
                <p className="text-muted" style={{ fontSize: '0.85rem' }}>
                  Already have an account?{' '}
                  <span className="text-button" style={{ color: 'var(--peacock-teal)', fontWeight: 600, cursor: 'pointer' }} onClick={() => { setAuthModalMode('signin'); setAuthError(null); }}>
                    Sign In
                  </span>
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
