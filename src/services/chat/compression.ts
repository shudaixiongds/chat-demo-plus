import { create } from 'zustand'
import { streamMessage } from '../api/client.js'
import type { CreateMessageRequest } from '../api/types.js'
import { useSettings } from '../settings.js'
import type { AssistantMessage, Message, UserMessage } from './types.js'

export type CompressMode = 'auto' | 'manual'

const MODE_KEY = 'dsh-ext:compress-mode'
const THRESHOLD_KEY = 'dsh-ext:compress-threshold'
const KEEP_KEY = 'dsh-ext:compress-keep'

/** 自动压缩没生效时，提醒线按上下文 100% 的 90% 算。 */
export const CONTEXT_WARNING_PERCENT = 90

/**
 * 提醒线：自动压缩真的会触发时取它的阈值的 90%（例：阈值 80 → 72% 提示），
 * 否则回到上下文的 90%。这样不会出现「还没提示就自动压缩」。
 */
export const contextWarningPercentOf = (
  mode: CompressMode,
  threshold: number | null,
  keep: number | null
): number => {
  const autoActive = mode === 'auto' && threshold !== null && keep !== null
  return autoActive ? threshold * 0.9 : CONTEXT_WARNING_PERCENT
}

const readMode = (): CompressMode => {
  try {
    return localStorage.getItem(MODE_KEY) === 'manual' ? 'manual' : 'auto'
  } catch {
    return 'auto'
  }
}

const readNumber = (key: string): number | null => {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null || raw.trim() === '') {
      return null
    }
    const value = Number(raw)
    return Number.isFinite(value) ? value : null
  } catch {
    return null
  }
}

const writeNumber = (key: string, value: number | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, String(value))
    }
  } catch {
    /* ignore */
  }
}

const clampPercent = (value: number) => Math.max(1, Math.min(99, Math.round(value)))
const clampKeep = (value: number) => Math.max(0, Math.min(999, Math.round(value)))

type CompressSettingsState = {
  /** 默认「无感自动」；但要填了阈值和保留轮次才会真的触发，阈值默认空 = 不压缩 */
  mode: CompressMode
  threshold: number | null
  keep: number | null
  setMode: (mode: CompressMode) => void
  setThreshold: (value: number | null) => void
  setKeep: (value: number | null) => void
}

export const useCompressSettings = create<CompressSettingsState>((set) => ({
  mode: readMode(),
  threshold: readNumber(THRESHOLD_KEY),
  keep: readNumber(KEEP_KEY),
  setMode: (mode) => {
    try {
      localStorage.setItem(MODE_KEY, mode)
    } catch {
      /* ignore */
    }
    set({ mode })
  },
  setThreshold: (value) => {
    const next = value === null || Number.isNaN(value) ? null : clampPercent(value)
    writeNumber(THRESHOLD_KEY, next)
    set({ threshold: next })
  },
  setKeep: (value) => {
    const next = value === null || Number.isNaN(value) ? null : clampKeep(value)
    writeNumber(KEEP_KEY, next)
    set({ keep: next })
  },
}))

export type CompressRound = {
  userId: string
  assistantId: string
  question: string
  answer: string
}

const assistantText = (message: AssistantMessage): string =>
  message.blocks
    .map((block) => (block.type === 'text' ? block.text : ''))
    .filter(Boolean)
    .join('\n')

/** 从当前分支路径里取出「一问一答」轮次（跳过前情提要卡 / 没回答的提问）。 */
export const collectCompressRounds = (messages: Message[]): CompressRound[] => {
  const rounds: CompressRound[] = []
  for (let i = 0; i + 1 < messages.length; i += 1) {
    const user = messages[i]
    const reply = messages[i + 1]
    if (user.role !== 'user' || reply?.role !== 'assistant' || reply.summary) {
      continue
    }
    rounds.push({
      userId: user.id,
      assistantId: reply.id,
      question: user.content,
      answer: assistantText(reply),
    })
    i += 1
  }
  return rounds
}

/** 当前分支上已有的前情提要文本（用于再次压缩时续接；没有则空串）。 */
export const priorSummaryOf = (messages: Message[]): string =>
  messages
    .filter((message): message is AssistantMessage => message.role === 'assistant' && !!message.summary)
    .map((message) => assistantText(message).trim())
    .filter(Boolean)
    .join('\n\n')

export type SummaryInput = { question: string; answer: string }

/** 调一次模型把若干轮压缩成摘要；失败抛错，由调用方决定提示或静默降级。 */
export const generateSummary = async (
  rounds: SummaryInput[],
  priorSummary = '',
  signal?: AbortSignal
): Promise<string> => {
  const apiKey = useSettings.getState().apiKey
  if (!apiKey) {
    throw new Error('未配置 API key')
  }
  const transcript = rounds
    .map((round, index) => `【第 ${index + 1} 轮】\n我：${round.question}\nAI：${round.answer}`)
    .join('\n\n')
  const content =
    (priorSummary
      ? `【之前已有的前情提要（请接着它总结，别丢掉旧信息）】\n${priorSummary}\n\n`
      : '') + `【需要压缩的对话】\n${transcript}`
  const body: CreateMessageRequest = {
    model: 'deepseek-flash',
    system:
      '你是一个上下文摘要助手。请把下面这段此前的人机对话压缩成一份简洁但保留关键信息的摘要，供之后继续对话使用。保留：重要的事实、设定、人物关系、称呼、约定、未完成的事项与问题、用户偏好、关键数据。不要编造，不要遗漏重要细节。只输出摘要正文，用中文，可以简短分点。',
    messages: [{ role: 'user', content }],
    thinking: { type: 'disabled' },
    tools: [],
    safety_check: { level: 'high' },
  }
  let text = ''
  for await (const event of streamMessage(apiKey, body, signal ?? new AbortController().signal)) {
    if (event.type === 'content_block_start' && event.content_block.type === 'text') {
      text += event.content_block.text ?? ''
    } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      text += event.delta.text
    }
  }
  const result = text.trim()
  if (!result) {
    throw new Error('摘要为空')
  }
  return result
}

export type CompressPhase = 'pick' | 'summary'

// 保留这些类型导出，供界面使用
export type { AssistantMessage as AssistantMessageType, UserMessage as UserMessageType }
