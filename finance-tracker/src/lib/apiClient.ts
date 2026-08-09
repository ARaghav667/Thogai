import type { FinanceState } from '../types'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://localhost:4000'

export interface AuthUser {
  id: string
  email: string
}

interface AuthResponse {
  user: AuthUser
  accessToken: string
}

async function parseApiError(response: Response): Promise<string> {
  try {
    const data = await response.json()
    if (typeof data?.error === 'string') {
      return data.error
    }
  } catch {
    // ignore parse errors
  }

  return `Request failed with status ${response.status}`
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
    credentials: 'include',
  })

  if (!response.ok) {
    throw new Error(await parseApiError(response))
  }

  if (response.status === 204) {
    return undefined as T
  }

  return response.json() as Promise<T>
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
}

export async function signup(email: string, password: string): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
}

export async function refreshSession(): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/auth/refresh', {
    method: 'POST',
  })
}

export async function logout(): Promise<void> {
  await apiRequest<void>('/auth/logout', {
    method: 'POST',
  })
}

export async function getSnapshot(accessToken: string): Promise<FinanceState | null> {
  const response = await apiRequest<{ state: FinanceState | null }>('/finance/snapshot', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  })

  return response.state
}

export async function saveSnapshot(accessToken: string, state: FinanceState): Promise<void> {
  await apiRequest<{ ok: boolean }>('/finance/snapshot', {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ state }),
  })
}

export async function importSnapshot(accessToken: string, state: FinanceState, overwrite = false): Promise<void> {
  await apiRequest<{ ok: boolean }>('/finance/snapshot/import', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ state, overwrite }),
  })
}

export interface ChatApiResponse {
  reply: string
  executedAction: string | null
  state: FinanceState | null
}

export async function sendChatMessage(
  accessToken: string,
  message: string,
  state: FinanceState
): Promise<ChatApiResponse> {
  return apiRequest<ChatApiResponse>('/ai/chat', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ message, state }),
  })
}
