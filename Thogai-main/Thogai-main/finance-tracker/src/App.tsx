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
import type { Budget, FinanceState, Transaction, TransactionFilters, TransactionType } from './types'

type View = 'dashboard' | 'transactions' | 'budgets' | 'reports'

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
  const [state, setState] = useState<FinanceState>(() => {
    if (typeof window === 'undefined') {
      return INITIAL_STATE
    }

    return loadState()
  })

  const [month, setMonth] = useState(getCurrentMonth())
  const [filters, setFilters] = useState<TransactionFilters>(baseFilters)
  const [newCategory, setNewCategory] = useState('')
  const [transactionDraft, setTransactionDraft] = useState<Omit<Transaction, 'id'>>({
    type: 'expense',
    amount: 0,
    category: 'Food',
    date: new Date().toISOString().slice(0, 10),
    note: '',
  })
  const [budgetDraft, setBudgetDraft] = useState<Omit<Budget, 'id'>>({
    category: 'Food',
    limit: 0,
    month: getCurrentMonth(),
  })
  const [editingId, setEditingId] = useState<string | null>(null)

  const categories = useMemo(() => [...state.categories].sort((a, b) => a.localeCompare(b)), [state.categories])

  const filteredTransactions = useMemo(
    () => filterTransactions(state.transactions, filters),
    [state.transactions, filters],
  )

  const totals = useMemo(() => getTotals(filteredTransactions), [filteredTransactions])

  const monthlySeries = useMemo(() => getMonthlySeries(state.transactions), [state.transactions])

  const categoryBreakdown = useMemo(
    () => getCategoryBreakdown(state.transactions, month),
    [state.transactions, month],
  )

  const categoryTotal = useMemo(
    () => categoryBreakdown.reduce((sum, item) => sum + item.amount, 0),
    [categoryBreakdown],
  )

  const budgetProgress = useMemo(
    () => getBudgetProgress(state.budgets, state.transactions, month),
    [state.budgets, state.transactions, month],
  )

  function updateState(nextState: FinanceState): void {
    setState(nextState)
    saveState(nextState)
  }

  function resetTransactionDraft(nextType: TransactionType = 'expense'): void {
    setTransactionDraft({
      type: nextType,
      amount: 0,
      category: nextType === 'income' ? 'Salary' : 'Food',
      date: new Date().toISOString().slice(0, 10),
      note: '',
    })
  }

  function submitTransaction(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()

    if (transactionDraft.amount <= 0) {
      return
    }

    const cleaned: Omit<Transaction, 'id'> = {
      ...transactionDraft,
      amount: Number(transactionDraft.amount),
      note: transactionDraft.note.trim(),
    }

    if (editingId) {
      updateState({
        ...state,
        transactions: state.transactions.map((transaction) =>
          transaction.id === editingId ? { ...cleaned, id: editingId } : transaction,
        ),
      })
      setEditingId(null)
      resetTransactionDraft(cleaned.type)
      return
    }

    updateState({
      ...state,
      transactions: [...state.transactions, { ...cleaned, id: createId('txn') }],
    })
    resetTransactionDraft(cleaned.type)
  }

  function deleteTransaction(id: string): void {
    updateState({
      ...state,
      transactions: state.transactions.filter((transaction) => transaction.id !== id),
    })
  }

  function startEdit(transaction: Transaction): void {
    setEditingId(transaction.id)
    setView('transactions')
    setTransactionDraft({
      type: transaction.type,
      amount: transaction.amount,
      category: transaction.category,
      date: transaction.date,
      note: transaction.note,
    })
  }

  function addCategory(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const clean = newCategory.trim()

    if (clean.length < 2 || state.categories.includes(clean)) {
      return
    }

    updateState({
      ...state,
      categories: [...state.categories, clean],
    })
    setNewCategory('')
  }

  function submitBudget(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()

    if (budgetDraft.limit <= 0) {
      return
    }

    const duplicate = state.budgets.find(
      (budget) => budget.month === budgetDraft.month && budget.category === budgetDraft.category,
    )

    if (duplicate) {
      updateState({
        ...state,
        budgets: state.budgets.map((budget) =>
          budget.id === duplicate.id ? { ...budget, limit: Number(budgetDraft.limit) } : budget,
        ),
      })
      return
    }

    updateState({
      ...state,
      budgets: [...state.budgets, { ...budgetDraft, limit: Number(budgetDraft.limit), id: createId('budget') }],
    })
  }

  function deleteBudget(id: string): void {
    updateState({
      ...state,
      budgets: state.budgets.filter((budget) => budget.id !== id),
    })
  }

  return (
    <div className="app-shell">
      <header className="hero">
        <p className="eyebrow">Local-first money journal</p>
        <h1>Ledger Bloom</h1>
        <p className="hero-copy">
          Track cash flow, stay ahead of category budgets, and understand where your money moves each month.
        </p>
        <nav className="tabs" aria-label="Main navigation">
          {(['dashboard', 'transactions', 'budgets', 'reports'] as View[]).map((item) => (
            <button
              key={item}
              type="button"
              className={view === item ? 'tab active' : 'tab'}
              onClick={() => setView(item)}
            >
              {item}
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
            <div className="split-grid">
              <article className="form-card">
                <h2>{editingId ? 'Edit Transaction' : 'Add Transaction'}</h2>
                <form onSubmit={submitTransaction} className="form-grid">
                  <label>
                    Type
                    <select
                      value={transactionDraft.type}
                      onChange={(event) => {
                        const nextType = event.target.value as TransactionType
                        setTransactionDraft((current) => ({
                          ...current,
                          type: nextType,
                          category: nextType === 'income' ? 'Salary' : 'Food',
                        }))
                      }}
                    >
                      <option value="income">Income</option>
                      <option value="expense">Expense</option>
                    </select>
                  </label>
                  <label>
                    Amount
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={transactionDraft.amount || ''}
                      onChange={(event) =>
                        setTransactionDraft((current) => ({
                          ...current,
                          amount: Number(event.target.value),
                        }))
                      }
                    />
                  </label>
                  <label>
                    Category
                    <select
                      value={transactionDraft.category}
                      onChange={(event) =>
                        setTransactionDraft((current) => ({ ...current, category: event.target.value }))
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
                    Date
                    <input
                      type="date"
                      value={transactionDraft.date}
                      onChange={(event) =>
                        setTransactionDraft((current) => ({ ...current, date: event.target.value }))
                      }
                    />
                  </label>
                  <label>
                    Note
                    <input
                      type="text"
                      placeholder="Optional note"
                      value={transactionDraft.note}
                      onChange={(event) =>
                        setTransactionDraft((current) => ({ ...current, note: event.target.value }))
                      }
                    />
                  </label>

                  <div className="row-gap">
                    <button type="submit" className="button-primary">
                      {editingId ? 'Update transaction' : 'Save transaction'}
                    </button>
                    {editingId && (
                      <button
                        type="button"
                        className="button-secondary"
                        onClick={() => {
                          setEditingId(null)
                          resetTransactionDraft()
                        }}
                      >
                        Cancel edit
                      </button>
                    )}
                  </div>
                </form>

                <form className="inline-form" onSubmit={addCategory}>
                  <label>
                    New category
                    <input
                      value={newCategory}
                      onChange={(event) => setNewCategory(event.target.value)}
                      placeholder="Ex: Gifts"
                    />
                  </label>
                  <button type="submit" className="button-secondary">
                    Add
                  </button>
                </form>
              </article>

              <article className="table-card">
                <h2>Transactions</h2>
                <div className="filter-grid">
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
                  <input
                    type="date"
                    value={filters.startDate}
                    onChange={(event) => setFilters((current) => ({ ...current, startDate: event.target.value }))}
                  />
                  <input
                    type="date"
                    value={filters.endDate}
                    onChange={(event) => setFilters((current) => ({ ...current, endDate: event.target.value }))}
                  />
                </div>

                <div className="table-wrap">
                  <table>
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
                      {filteredTransactions
                        .slice()
                        .sort((a, b) => (a.date < b.date ? 1 : -1))
                        .map((transaction) => (
                          <tr key={transaction.id}>
                            <td>{transaction.date}</td>
                            <td>
                              <span className={transaction.type === 'income' ? 'pill income' : 'pill expense'}>
                                {transaction.type}
                              </span>
                            </td>
                            <td>{transaction.category}</td>
                            <td>{transaction.note || '-'}</td>
                            <td>{formatCurrency(transaction.amount)}</td>
                            <td>
                              <div className="row-gap">
                                <button
                                  type="button"
                                  className="text-button"
                                  onClick={() => startEdit(transaction)}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="text-button danger"
                                  onClick={() => deleteTransaction(transaction.id)}
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </article>
            </div>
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
      </main>
    </div>
  )
}

export default App
