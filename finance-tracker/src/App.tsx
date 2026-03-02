import { useMemo, useState, type FormEvent } from 'react'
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
  getBudgetProgress,
  getCategoryBreakdown,
  getCurrentMonth,
  getMonthlySeries,
  getTotals,
} from './lib/financeMath'
import { loadState, saveState } from './lib/storage'
import { parseStatement, type ParsedTransaction } from './lib/statementParser'
import type { Budget, FinanceState, FinancialAccount, Transaction, TransactionFilters, TransactionType, Workspace } from './types'

type View = 'dashboard' | 'transactions' | 'budgets' | 'reports' | 'accounts' | 'chatbot'

const CHART_COLORS = ['#0f766e', '#ca8a04', '#ea580c', '#2563eb', '#9333ea', '#be123c', '#16a34a']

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

function App() {
  const [view, setView] = useState<View>('dashboard')
  const [showCalendar, setShowCalendar] = useState(false)
  const [state, setState] = useState<FinanceState>(() => {
    if (typeof window === 'undefined') {
      return INITIAL_STATE
    }

    return loadState()
  })

  const [month, setMonth] = useState(getCurrentMonth())
  const [filters, setFilters] = useState<TransactionFilters>(baseFilters)
  const [transactionDraft, setTransactionDraft] = useState<Omit<Transaction, 'id' | 'workspaceId'>>({
    type: 'expense',
    amount: 0,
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
    { role: 'ai', text: 'Hello! I am your Thogai assistant. I can help you add transactions or create folders. Example: "Add expense 50 for Coffee in Home"' }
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

  const filteredTransactions = useMemo(
    () => filterTransactions(workspaceTransactions, filters),
    [workspaceTransactions, filters],
  )

  const scaleTotals = useMemo(() => {
    const year = calendarDate.getFullYear()
    const month = calendarDate.getMonth()

    const yearTransactions = workspaceTransactions.filter(t => new Date(t.date).getFullYear() === year && t.type === 'expense')
    const monthTransactions = yearTransactions.filter(t => new Date(t.date).getMonth() === month)

    return {
      year: yearTransactions.reduce((acc, t) => acc + t.amount, 0),
      month: monthTransactions.reduce((acc, t) => acc + t.amount, 0),
      months: Array.from({ length: 12 }, (_, i) => {
        const mTxns = yearTransactions.filter(t => new Date(t.date).getMonth() === i)
        return mTxns.reduce((acc, t) => acc + t.amount, 0)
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

  function updateState(nextState: FinanceState): void {
    setState(nextState)
    saveState(nextState)
  }

  function setActiveWorkspace(id: string): void {
    updateState({ ...state, activeWorkspaceId: id })
  }

  function submitTransaction(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()

    if (transactionDraft.amount <= 0) {
      return
    }

    const cleaned: Omit<Transaction, 'id' | 'workspaceId'> = {
      ...transactionDraft,
      amount: Number(transactionDraft.amount),
      note: transactionDraft.note.trim(),
    }

    if (editingId) {
      updateState({
        ...state,
        transactions: state.transactions.map((transaction: Transaction) =>
          transaction.id === editingId ? { ...cleaned, id: editingId, workspaceId: state.activeWorkspaceId } : transaction,
        ),
      })
      setEditingId(null)
      return
    }

    updateState({
      ...state,
      transactions: [{ ...cleaned, id: createId('txn'), workspaceId: state.activeWorkspaceId }, ...state.transactions],
    })
    setTransactionDraft({
      type: 'expense',
      category: 'Food',
      amount: 0,
      date: new Date().toISOString().slice(0, 10),
      note: '',
    })
  }

  function deleteTransaction(id: string): void {
    updateState({
      ...state,
      transactions: state.transactions.filter((transaction: Transaction) => transaction.id !== id),
    })
  }

  function handleInlineUpdate(id: string, field: keyof Transaction, value: any) {
    if (id === 'draft') {
      setTransactionDraft(prev => ({ ...prev, [field]: value }))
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

    // Simple AI parsing simulation: "Coffee 5, Groceries 20, Lunch 15"
    const lines = dailyNote.split(/[,\n]/)
    const newTransactions: Transaction[] = []

    lines.forEach(line => {
      const match = line.match(/(.*?)\s*(\d+(\.\d+)?)/)
      if (match) {
        const note = match[1].trim()
        const amount = parseFloat(match[2])
        if (amount > 0) {
          // Attempt to auto-categorize based on note
          let category = 'Food'
          if (note.toLowerCase().includes('salary')) category = 'Salary'
          else if (note.toLowerCase().includes('rent')) category = 'Housing'
          else if (note.toLowerCase().includes('bus') || note.toLowerCase().includes('taxi')) category = 'Transport'

          newTransactions.push({
            id: createId('txn'),
            type: category === 'Salary' ? 'income' : 'expense',
            category,
            amount,
            date: selectedDate,
            note,
            workspaceId: state.activeWorkspaceId
          })
        }
      }
    })

    if (newTransactions.length > 0) {
      updateState({
        ...state,
        transactions: [...newTransactions, ...state.transactions]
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

    const newTransactions: Transaction[] = importPreview.map((pt: any) => ({
      id: createId('txn'),
      workspaceId: state.activeWorkspaceId,
      type: pt.type,
      amount: pt.amount,
      category: pt.category || (pt.type === 'income' ? 'Salary' : 'Other'),
      date: pt.date,
      note: pt.note || 'Imported Transaction'
    }))

    updateState({
      ...state,
      transactions: [...newTransactions, ...state.transactions]
    })
    setImportPreview([])
    setShowImporter(false)
  }

  function analyzeImportedTransactions() {
    const analyzed = importPreview.map(pt => {
      let category = 'Other'
      const note = pt.note.toLowerCase()
      if (note.includes('food') || note.includes('restaurant') || note.includes('zomato') || note.includes('swiggy')) category = 'Food'
      else if (note.includes('rent') || note.includes('housing')) category = 'Housing'
      else if (note.includes('bus') || note.includes('taxi') || note.includes('uber') || note.includes('ola') || note.includes('petrol')) category = 'Transport'
      else if (note.includes('salary') || note.includes('credit')) category = 'Salary'
      else if (note.includes('amazon') || note.includes('flipkart') || note.includes('shopping')) category = 'Shopping'
      else if (note.includes('netflix') || note.includes('spotify') || note.includes('movie')) category = 'Entertainment'

      return { ...pt, category }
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
          budget.id === duplicate.id ? { ...budget, limit: Number(budgetDraft.limit) } : budget,
        ),
      })
      return
    }

    updateState({
      ...state,
      budgets: [...state.budgets, { ...budgetDraft, limit: Number(budgetDraft.limit), id: createId('budget'), workspaceId: state.activeWorkspaceId }],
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
    updateState({
      ...state,
      accounts: [...state.accounts, { ...accountDraft, id: createId('acc') }]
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
        amount,
        category: categoryName.charAt(0).toUpperCase() + categoryName.slice(1),
        date: new Date().toISOString().slice(0, 10),
        note: 'Added via Chat'
      }

      updateState({ ...state, transactions: [...state.transactions, newTxn] })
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

    setChatMessages((prev: { role: 'ai' | 'user'; text: string }[]) => [...prev, userMsg, { role: 'ai', text: "I didn't quite catch that. Try: 'Add expense 10 for Food in Home' or 'Create folder Vacation'" }])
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
                      {categoryBreakdown.map((entry, index) => (
                        <Cell key={entry.category} fill={CHART_COLORS[index % CHART_COLORS.length]} />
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
              </div>
            </div>

            {!showCalendar ? (
              <article className="table-card overflow-auto">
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
                </div>

                <div className="table-wrap">
                  <table className="transaction-table editable-table">
                    <thead>
                      <tr>
                        <th>Date</th>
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
                        <td><input type="date" value={transactionDraft.date} onChange={e => handleInlineUpdate('draft', 'date', e.target.value)} /></td>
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
                        <td><button onClick={(e: any) => submitTransaction(e)} className="button-primary sm">Add</button></td>
                      </tr>

                      {filteredTransactions
                        .slice()
                        .sort((a, b) => (a.date < b.date ? 1 : -1))
                        .map((t) => {
                          const isEditing = editingId === t.id
                          return (
                            <tr key={t.id} className={isEditing ? 'editing-row' : ''}>
                              <td>
                                {isEditing ?
                                  <input type="date" value={t.date} onChange={e => handleInlineUpdate(t.id, 'date', e.target.value)} />
                                  : t.date}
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
                                  : t.category}
                              </td>
                              <td>
                                {isEditing ?
                                  <input value={t.note} onChange={e => handleInlineUpdate(t.id, 'note', e.target.value)} />
                                  : t.note || '-'}
                              </td>
                              <td className={`amount ${t.type}`}>
                                {isEditing ?
                                  <input type="number" value={t.amount} onChange={e => handleInlineUpdate(t.id, 'amount', Number(e.target.value))} />
                                  : formatCurrency(t.amount)}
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
                                  {formatCurrency(t.amount)}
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
                              dayTxns.map((t: Transaction, idx: number) => (
                                <div key={idx} className="modal-txn-item">
                                  <div className="modal-txn-info">
                                    <span className="modal-txn-note">{t.note}</span>
                                    <span className="modal-txn-cat">{t.category}</span>
                                  </div>
                                  <div className={`modal-txn-amt ${t.type}`}>
                                    {t.type === 'expense' ? '-' : '+'}{formatCurrency(t.amount)}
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
                        setBudgetDraft((current) => ({ ...current, limit: Number(event.target.value) }))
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
                      <input type="number" value={accountDraft.details.balance || ''} onChange={e => setAccountDraft({ ...accountDraft, details: { ...accountDraft.details, balance: Number(e.target.value) } })} />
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
                      <div className="account-balance">{formatCurrency(acc.details.balance)}</div>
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
                  placeholder="Ask me to add an expense..."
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
