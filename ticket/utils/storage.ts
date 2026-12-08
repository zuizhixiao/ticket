import type { LoginResult, User } from '../types'

const TOKEN_KEY = 'ticket_token'
const USER_KEY = 'ticket_user'

export function getToken(): string {
  return tt.getStorageSync(TOKEN_KEY) || ''
}

export function getUser(): User | null {
  const raw = tt.getStorageSync(USER_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as User
  } catch {
    return null
  }
}

export function setAuth(result: LoginResult): void {
  tt.setStorageSync(TOKEN_KEY, result.token)
  tt.setStorageSync(USER_KEY, JSON.stringify(result.user))
}

export function clearAuth(): void {
  tt.removeStorageSync(TOKEN_KEY)
  tt.removeStorageSync(USER_KEY)
}
