import { create } from 'zustand'
import type { Message } from './types.js'

export type ExtrasPanel =
  | 'tree'
  | 'trash'
  | 'preview'
  | 'compress'
  | 'search'
  | 'search-session'
  | 'favorites'
  | null

export type FocusTarget = { sessionId: string; messageId: string; nonce: number }
export type AnswerPreviewTarget = { sessionId: string; messageId: string }

type ExtrasState = {
  panel: ExtrasPanel
  focus: FocusTarget | null
  /** 从某条回答的 MCP 小标签打开「这轮我看到了什么」时，显示那条回答的注入记录。 */
  previewAnswer: AnswerPreviewTarget | null
  openPanel: (panel: ExtrasPanel) => void
  openAnswerPreview: (sessionId: string, messageId: string) => void
  requestFocus: (sessionId: string, messageId: string) => void
  clearFocus: () => void
}

let nonceSeq = 0

export const useExtras = create<ExtrasState>((set) => ({
  panel: null,
  focus: null,
  previewAnswer: null,
  openPanel: (panel) => set({ panel, previewAnswer: null }),
  openAnswerPreview: (sessionId, messageId) =>
    set({ panel: 'preview', previewAnswer: { sessionId, messageId } }),
  requestFocus: (sessionId, messageId) =>
    set({ focus: { sessionId, messageId, nonce: ++nonceSeq }, panel: null, previewAnswer: null }),
  clearFocus: () => set({ focus: null }),
}))

export type FavoriteItem = {
  sessionId: string
  messageId: string
  role: 'user' | 'assistant'
  text: string
  at: number
  sessionTitle?: string
}

const FAVORITES_KEY = 'dsh-ext:favorites-v1'

const readFavorites = (): FavoriteItem[] => {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY)
    const value = raw ? JSON.parse(raw) : []
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

type FavoritesState = {
  items: FavoriteItem[]
  toggle: (item: FavoriteItem) => void
  remove: (sessionId: string, messageId: string) => void
}

const writeFavorites = (items: FavoriteItem[]) => {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(items))
  } catch {
    /* 存储满了就算了 */
  }
}

export const useFavorites = create<FavoritesState>((set, get) => ({
  items: readFavorites(),
  toggle: (item) => {
    const list = get().items
    const exists = list.some(
      (entry) => entry.sessionId === item.sessionId && entry.messageId === item.messageId
    )
    const next = exists
      ? list.filter(
          (entry) => !(entry.sessionId === item.sessionId && entry.messageId === item.messageId)
        )
      : [item, ...list]
    writeFavorites(next)
    set({ items: next })
  },
  remove: (sessionId, messageId) => {
    const next = get().items.filter(
      (entry) => !(entry.sessionId === sessionId && entry.messageId === messageId)
    )
    writeFavorites(next)
    set({ items: next })
  },
}))

export const isFavorite = (items: FavoriteItem[], sessionId: string, messageId: string) =>
  items.some((entry) => entry.sessionId === sessionId && entry.messageId === messageId)

/** 消息的可搜索/可收藏文本（只取正文，不含思考与工具块）。 */
export const messageTextOf = (message: Message): string => {
  if (message.role === 'user') {
    return message.content ?? ''
  }
  return (message.blocks ?? [])
    .map((block) => (block.type === 'text' ? block.text : ''))
    .filter(Boolean)
    .join('\n')
}

/**
 * 朗读用文本：默认只读正文；开启“朗读时包含思考”时先读思考、再读正文。
 * 只有思考没有正文时也会返回思考内容；不改变搜索/收藏用的 messageTextOf。
 */
export const messageReadTextOf = (message: Message, includeThinking: boolean): string => {
  if (message.role === 'user') {
    return message.content ?? ''
  }
  if (!includeThinking) {
    return messageTextOf(message)
  }
  const blocks = message.blocks ?? []
  const thinking = blocks
    .map((block) => (block.type === 'thinking' ? block.thinking : ''))
    .filter(Boolean)
    .join('\n\n')
  const text = blocks
    .map((block) => (block.type === 'text' ? block.text : ''))
    .filter(Boolean)
    .join('\n\n')
  return [thinking, text].filter(Boolean).join('\n\n')
}

export type AutoReadMode = 'off' | 'session' | 'always'

const readAutoReadMode = (): AutoReadMode => {
  try {
    const raw = localStorage.getItem('dsh-ext:auto-read')
    if (raw === 'always' || raw === 'session') {
      return raw
    }
    return raw === 'true' ? 'session' : 'off'
  } catch {
    return 'off'
  }
}

/** 自动朗读新回复：off=关闭 / session=仅当前会话 / always=所有会话（后台完成的也读）。 */
export const useAutoRead = create<{ mode: AutoReadMode; setMode: (mode: AutoReadMode) => void }>(
  (set) => ({
    mode: readAutoReadMode(),
    setMode: (mode) => {
      try {
        localStorage.setItem('dsh-ext:auto-read', mode)
      } catch {
        /* ignore */
      }
      set({ mode })
    },
  })
)

export const ZOOM_MIN = 0.85
export const ZOOM_MAX = 1.3
export const DIM_MAX = 0.9

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

const readNumber = (key: string, fallback: number) => {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) {
      return fallback
    }
    const value = Number(raw)
    return Number.isFinite(value) ? value : fallback
  } catch {
    return fallback
  }
}

/**
 * 字号缩放：APK 里用 WebView 的 setTextZoom（只放大文字，不会把布局撑破、把设置挤出去）；
 * 浏览器里退回整页 zoom。
 */
export const applyZoom = (zoom: number) => {
  if (typeof window === 'undefined') {
    return
  }
  const percent = Math.round(zoom * 100)
  const bridge = (
    window as unknown as { AndroidUI?: { setTextZoom?: (value: number) => void } }
  ).AndroidUI
  if (bridge && typeof bridge.setTextZoom === 'function') {
    try {
      bridge.setTextZoom(percent)
      return
    } catch {
      /* fall through */
    }
  }
  document.body.style.setProperty('zoom', String(zoom))
}

type DisplayState = {
  zoom: number
  dim: number
  setZoom: (value: number) => void
  setDim: (value: number) => void
}

/** 显示设置：字号（0.85~1.3）与夜间遮罩（0~0.9），存本机。 */
export const useDisplay = create<DisplayState>((set) => ({
  zoom: clamp(readNumber('dsh-ext:zoom', 1), ZOOM_MIN, ZOOM_MAX),
  dim: clamp(readNumber('dsh-ext:dim', 0), 0, DIM_MAX),
  setZoom: (value) => {
    const zoom = clamp(Math.round(value * 100) / 100, ZOOM_MIN, ZOOM_MAX)
    try {
      localStorage.setItem('dsh-ext:zoom', String(zoom))
    } catch {
      /* ignore */
    }
    applyZoom(zoom)
    set({ zoom })
  },
  setDim: (value) => {
    const dim = clamp(Math.round(value * 100) / 100, 0, DIM_MAX)
    try {
      localStorage.setItem('dsh-ext:dim', String(dim))
    } catch {
      /* ignore */
    }
    set({ dim })
  },
}))

export type TtsEngine = 'system' | 'api'

const readTtsEngine = (): TtsEngine => {
  try {
    return localStorage.getItem('dsh-ext:tts-engine') === 'api' ? 'api' : 'system'
  } catch {
    return 'system'
  }
}

const readString = (key: string, fallback: string) => {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

type TtsState = {
  engine: TtsEngine
  enginePackage: string
  rate: number
  pitch: number
  setEngine: (engine: TtsEngine) => void
  setEnginePackage: (pkg: string) => void
  setRate: (value: number) => void
  setPitch: (value: number) => void
}

/**
 * 朗读设置：engine=system 用安卓系统 TTS（enginePackage 可选具体引擎包）；api=DeepSeek 在线语音。
 * rate/pitch 只作用于系统 TTS（1.0 为默认）。
 */
export const useTtsEngine = create<TtsState>((set) => ({
  engine: readTtsEngine(),
  enginePackage: readString('dsh-ext:tts-engine-pkg', ''),
  rate: clamp(readNumber('dsh-ext:tts-rate', 1), 0.5, 2),
  pitch: clamp(readNumber('dsh-ext:tts-pitch', 1), 0.5, 2),
  setEngine: (engine) => {
    try {
      localStorage.setItem('dsh-ext:tts-engine', engine)
    } catch {
      /* ignore */
    }
    set({ engine })
  },
  setEnginePackage: (enginePackage) => {
    try {
      localStorage.setItem('dsh-ext:tts-engine-pkg', enginePackage)
    } catch {
      /* ignore */
    }
    set({ enginePackage })
  },
  setRate: (value) => {
    const rate = clamp(Math.round(value * 10) / 10, 0.5, 2)
    try {
      localStorage.setItem('dsh-ext:tts-rate', String(rate))
    } catch {
      /* ignore */
    }
    set({ rate })
  },
  setPitch: (value) => {
    const pitch = clamp(Math.round(value * 10) / 10, 0.5, 2)
    try {
      localStorage.setItem('dsh-ext:tts-pitch', String(pitch))
    } catch {
      /* ignore */
    }
    set({ pitch })
  },
}))
