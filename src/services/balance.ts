import { create } from 'zustand'
import { API_ORIGIN } from './api/client.js'
import { useSettings } from './settings.js'

export const BALANCE_WARN_KEY = 'dsh-ext:balance-warn'
const BALANCE_CACHE_KEY = 'dsh-ext:balance-cache'
const BALANCE_DISMISS_KEY = 'dsh-ext:balance-dismissed'

const readWarn = () => {
  try {
    const value = Number(localStorage.getItem(BALANCE_WARN_KEY))
    return Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

const readCache = (): { value: number | null; at: number } => {
  try {
    const raw = localStorage.getItem(BALANCE_CACHE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { value?: unknown; at?: unknown }
      const value = Number(parsed.value)
      const at = Number(parsed.at)
      if (Number.isFinite(value) && Number.isFinite(at)) {
        return { value, at }
      }
    }
  } catch {
    /* ignore */
  }
  return { value: null, at: 0 }
}

const readDismissed = () => {
  try {
    return localStorage.getItem(BALANCE_DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    /* ignore */
  }
}

type BalanceState = {
  value: number | null
  error: string | null
  warn: number
  dismissed: boolean
  loading: boolean
  updatedAt: number
  refresh: () => Promise<void>
  setWarn: (warn: number) => void
  dismiss: () => void
}

/**
 * 全局余额状态：设置页、回答完成后都用它；低于阈值时 App 顶部提醒一次，
 * 叉掉后不再重复提醒，直到余额回到阈值以上（下次再掉下来才会再提醒）。
 */
export const useBalance = create<BalanceState>((set, get) => ({
  value: readCache().value,
  error: null,
  warn: readWarn(),
  dismissed: readDismissed(),
  loading: false,
  updatedAt: readCache().at,
  refresh: async () => {
    const apiKey = useSettings.getState().apiKey
    if (!apiKey) {
      set({ value: null, error: '未配置 API key', loading: false })
      return
    }
    if (get().loading) {
      return
    }
    set({ loading: true })
    try {
      const response = await fetch(`${API_ORIGIN}/user/balance`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      })
      if (!response.ok) {
        throw new Error('HTTP ' + response.status)
      }
      const data: unknown = await response.json()
      const infos = (data as { balance_infos?: unknown } | null)?.balance_infos
      const list = Array.isArray(infos) ? (infos as Array<Record<string, unknown>>) : []
      const cny = list.find((item) => item.currency === 'CNY') ?? list[0]
      const value = cny ? Number(cny.total_balance) : Number.NaN
      if (!Number.isFinite(value)) {
        throw new Error('no balance data')
      }
      const now = Date.now()
      const dismissed = value >= get().warn ? false : get().dismissed
      write(BALANCE_CACHE_KEY, JSON.stringify({ value, at: now }))
      write(BALANCE_DISMISS_KEY, dismissed ? '1' : null)
      set({ value, error: null, loading: false, updatedAt: now, dismissed })
    } catch {
      set({ error: '余额获取失败', loading: false })
    }
  },
  setWarn: (warn) => {
    const next = Math.max(0, Number.isFinite(warn) ? warn : 0)
    write(BALANCE_WARN_KEY, String(next))
    // 改提醒线当作新的一次提醒，允许重新提示。
    write(BALANCE_DISMISS_KEY, null)
    set({ warn: next, dismissed: false })
  },
  dismiss: () => {
    write(BALANCE_DISMISS_KEY, '1')
    set({ dismissed: true })
  },
}))

/** 低余额状态：已设提醒线，且余额确实低于它。 */
export const isLowBalance = (state: Pick<BalanceState, 'value' | 'warn'>) =>
  state.value !== null && state.warn > 0 && state.value < state.warn
