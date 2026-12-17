import { create } from 'zustand'

const DISMISS_KEY = 'dsh-ext:context-warn-dismissed'

const readDismissed = () => {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

type ContextWarningState = {
  /** 本次「达到提示线」期间是否已经被叉掉（持久化；低于当前提示线时重置） */
  dismissed: boolean
  dismiss: () => void
  reset: () => void
}

export const useContextWarning = create<ContextWarningState>((set) => ({
  dismissed: readDismissed(),
  dismiss: () => {
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      /* ignore */
    }
    set({ dismissed: true })
  },
  reset: () => {
    try {
      localStorage.removeItem(DISMISS_KEY)
    } catch {
      /* ignore */
    }
    set({ dismissed: false })
  },
}))
