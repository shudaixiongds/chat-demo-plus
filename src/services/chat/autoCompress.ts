import { getVisibleMessages } from './branches.js'
import { applyCompression, useChatStore } from './store.js'
import {
  collectCompressRounds,
  generateSummary,
  priorSummaryOf,
  useCompressSettings,
} from './compression.js'
import { useSettings } from '../settings.js'
import { nextContextPercentOfSession } from './nextContext.js'

const running = new Set<string>()

/**
 * 回答完成后调用：开了「无感自动」、填了阈值和保留轮次且到阈值，就自动压一次。
 * 失败静默（不影响聊天）；返回是否真的压缩了。
 */
export const maybeAutoCompress = async (sessionId: string): Promise<string | null> => {
  const settings = useCompressSettings.getState()
  if (settings.mode !== 'auto' || settings.threshold === null || settings.keep === null) {
    return null
  }
  if (running.has(sessionId)) {
    return null
  }
  const state = useChatStore.getState()
  if (state.importingHistory) {
    return null
  }
  const session = state.sessionCache[sessionId]
  if (!session) {
    return null
  }
  const percent = nextContextPercentOfSession(session)
  if (percent < settings.threshold) {
    return null
  }
  const path = getVisibleMessages(session)
  const rounds = collectCompressRounds(path)
  if (rounds.length <= settings.keep) {
    return null
  }
  if (!useSettings.getState().apiKey) {
    return null
  }
  running.add(sessionId)
  try {
    const toSummarize = rounds.slice(0, rounds.length - settings.keep)
    const keepIds = rounds.slice(rounds.length - settings.keep).map((round) => round.userId)
    const text = await generateSummary(
      toSummarize.map((round) => ({ question: round.question, answer: round.answer })),
      priorSummaryOf(path)
    )
    // 压缩成功后返回旧分支根 id，供「切回压缩前」提示使用。
    return applyCompression(sessionId, text, keepIds, { auto: true }) ? (path[0]?.id ?? null) : null
  } catch {
    return null
  } finally {
    running.delete(sessionId)
  }
}
