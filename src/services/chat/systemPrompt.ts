import { create } from 'zustand'

/** 官方 chat-demo 的原生系统提示词；留空/恢复时使用它。 */
export const OFFICIAL_SYSTEM_PROMPT = '该助手为DeepSeek，由深度求索公司创造。'

const PROMPT_KEY = 'dsh-ext:system-prompt'

const readCustom = (): string => {
  try {
    const raw = localStorage.getItem(PROMPT_KEY)
    return raw === null ? '' : raw
  } catch {
    return ''
  }
}

/** 每次请求时读取：自定义（非空白）优先，否则官方原句。 */
export const readSystemPrompt = (): string => {
  const custom = readCustom().trim()
  return custom || OFFICIAL_SYSTEM_PROMPT
}

type SystemPromptState = {
  /** '' 表示用官方原句 */
  custom: string
  setCustom: (value: string) => void
  reset: () => void
}

export const useSystemPrompt = create<SystemPromptState>((set) => ({
  custom: readCustom(),
  setCustom: (value) => {
    const next = value.trim()
    try {
      if (next === '' || next === OFFICIAL_SYSTEM_PROMPT) {
        localStorage.removeItem(PROMPT_KEY)
      } else {
        localStorage.setItem(PROMPT_KEY, next)
      }
    } catch {
      /* ignore */
    }
    set({ custom: next === OFFICIAL_SYSTEM_PROMPT ? '' : next })
  },
  reset: () => {
    try {
      localStorage.removeItem(PROMPT_KEY)
    } catch {
      /* ignore */
    }
    set({ custom: '' })
  },
}))
