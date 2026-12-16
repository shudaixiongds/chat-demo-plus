import { getVisibleMessages } from './branches.js'
import { applyCompression, useChatStore } from './store.js'
import {
  collectCompressRounds,
  generateSummary,
  priorSummaryOf,
  useCompressSettings,
} from './compression.js'
import { useSettings } from '../settings.js'
import type { Session } from './types.js'

const running = new Set<string>()

/** 会话当前分支最后一条有 usage 的回答的上下文百分比（1M 为 100%）。 */
export const contextPercentOfSession = (session: Session): number | null => {
  const path = getVisibleMessages(session)
  for (let i = path.length - 1; i >= 0; i -= 1) {
    const message = path[i]
    if (message.role !== 'assistant' || message.summary || !message.usage) {
      continue
    }
    const tokens =
      (message.usage.input_tokens ?? 0) +
      (message.usage.cache_creation_input_tokens ?? 0) +
      (message.usage.cache_read_input_tokens ?? 0) +
      (message.usage.output_tokens ?? 0)
    return (tokens / 1_000_000) * 100
  }
  return null
}

/**
 * 回答完成后调用：开了「无感自动」、填了阈值和保留轮次且到阈值，就自动压一次。
 * 失败静默（不影响聊天）；返回是否真的压缩了。
 */
export const maybeAutoCompress = async (sessionId: string): Promise<boolean> => {
  const settings = useCompressSettings.getState()
  if (settings.mode !== 'auto' || settings.threshold === null || settings.keep === null) {
    return false
  }
  if (running.has(sessionId)) {
    return false
  }
  const state = useChatStore.getState()
  if (state.importingHistory) {
    return false
  }
  const session = state.sessionCache[sessionId]
  if (!session) {
    return false
  }
  const percent = contextPercentOfSession(session)
  if (percent === null || percent < settings.threshold) {
    return false
  }
  const path = getVisibleMessages(session)
  const rounds = collectCompressRounds(path)
  if (rounds.length <= settings.keep) {
    return false
  }
  if (!useSettings.getState().apiKey) {
    return false
  }
  running.add(sessionId)
  try {
    const toSummarize = rounds.slice(0, rounds.length - settings.keep)
    const keepIds = rounds.slice(rounds.length - settings.keep).map((round) => round.userId)
    const text = await generateSummary(
      toSummarize.map((round) => ({ question: round.question, answer: round.answer })),
      priorSummaryOf(path)
    )
    return applyCompression(sessionId, text, keepIds)
  } catch {
    return false
  } finally {
    running.delete(sessionId)
  }
}
