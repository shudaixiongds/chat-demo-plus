import { getVisibleMessages } from './branches.js'
import { getContextRounds, getReplyText } from './reply.js'
import { readSystemPrompt } from './systemPrompt.js'
import type { AssistantMessage, FileAttachment, Message, Session, UserMessage } from './types.js'

/** 窗口大小。只用于显示和阈值判断的近似占比，不用于账单。 */
export const CONTEXT_WINDOW = 1_000_000

/** DeepSeek 官方给的大致换算：中文字符约 0.6 token，英文字符约 0.3 token。 */
const CJK_PATTERN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g
const estimateTextTokens = (text: string): number => {
  if (!text) {
    return 0
  }
  const cjk = (text.match(CJK_PATTERN) ?? []).length
  return Math.ceil(cjk * 0.6 + (text.length - cjk) * 0.3)
}

/** 图片按官方上限 1,024 token/张估；其余附件没有 tokenizer，按大小粗估。 */
const IMAGE_TOKENS = 1024
const estimateFileTokens = (file: FileAttachment): number =>
  file.isImage ? IMAGE_TOKENS : Math.ceil(Math.max(0, file.size) / 4)

/** 普通搜索/深度搜索的网页结果不会回放到后续请求；read_link 的网页会。 */
export const hasTransientWebSearch = (reply: AssistantMessage): boolean =>
  reply.blocks.some((block) => {
    if (block.type === 'web_search_tool_result') {
      return true
    }
    if (block.type === 'server_tool_use') {
      return block.kind !== 'read_link'
    }
    if (block.type === 'web_fetch_tool_result') {
      return block.kind !== 'read_link'
    }
    return false
  })

/** 回答正文会作为下一轮历史回传；思考、普通搜索结果不会。 */
const estimateAssistantTextTokens = (reply: AssistantMessage): number =>
  reply.blocks.reduce(
    (tokens, block) =>
      block.type === 'text' && !block.isTemplate ? tokens + estimateTextTokens(block.text) : tokens,
    0
  )

/**
 * 回传的 read_link 网页正文在服务端，客户端只有加密签名，拿不到正文 token。
 * 按签名长度粗估，作为“约”口径的一部分；普通网页搜索结果不算。
 */
const estimateReadLinkTokens = (reply: AssistantMessage): number =>
  reply.blocks.reduce((tokens, block) => {
    if (block.type === 'web_fetch_tool_result' && block.kind === 'read_link') {
      return tokens + Math.ceil((block.signature?.length ?? 0) / 4)
    }
    if (block.type === 'server_tool_use' && block.kind === 'read_link') {
      return tokens + estimateTextTokens(JSON.stringify(block.input ?? '')) + 8
    }
    return tokens
  }, 0)

const estimateAssistantHistoryTokens = (reply: AssistantMessage): number =>
  estimateAssistantTextTokens(reply) + estimateReadLinkTokens(reply)

const estimateUserTokens = (message: UserMessage, includeUnuploadedFiles: boolean): number => {
  let tokens = estimateTextTokens(message.content ?? '')
  for (const file of message.files ?? []) {
    if (!includeUnuploadedFiles && !file.serverId) {
      continue
    }
    tokens += estimateFileTokens(file)
  }
  return tokens
}

const estimateSystemTokens = (path: Message[]): number => {
  let tokens = estimateTextTokens(readSystemPrompt())
  const summary = path.find(
    (message): message is AssistantMessage =>
      message.role === 'assistant' && message.summary === true
  )
  if (summary) {
    tokens += estimateTextTokens(getReplyText(summary))
  }
  return tokens
}

/**
 * 下一轮会继续带上的上下文（粗略值）：
 * - 普通对话、当前路径、附件、前情提要、回答正文、read_link 网页；
 * - 不含普通 web_search/deep_search 的临时网页结果、历史思考、失败/拒答轮；
 * - 下一轮才发的问题和那时才触发的 MCP 检索不在里面。
 *
 * 有普通回答的真实 usage 时拿它的输入 token 校准；带搜索的回答不用它，
 * 因为搜索结果的 token 会计进那一轮 usage，但下一轮不会原样回放。
 */
export const nextContextTokensOfSession = (session: Session): number => {
  const path = getVisibleMessages(session)
  const rounds = getContextRounds(path)
  let tokens = estimateSystemTokens(path)
  let previousReminder: string | undefined

  for (const [user, reply] of rounds) {
    if (reply.usage && !hasTransientWebSearch(reply)) {
      // 真实输入 + 这条回答会回传的正文；输出里的思考不回传，不额外加。
      tokens =
        (reply.usage.input_tokens ?? 0) +
        (reply.usage.cache_creation_input_tokens ?? 0) +
        (reply.usage.cache_read_input_tokens ?? 0) +
        estimateAssistantTextTokens(reply)
    } else {
      tokens += estimateUserTokens(user, false) + estimateAssistantHistoryTokens(reply)
      const reminder = reply.latestReminder ?? ''
      if (reminder && reminder !== previousReminder) {
        tokens += estimateTextTokens(reminder)
      }
    }
    previousReminder = reply.latestReminder ?? previousReminder
  }

  // 路径末尾若是一条尚未得到回答的提问，下一轮也会带上它。
  const last = path.at(-1)
  if (last?.role === 'user') {
    tokens += estimateUserTokens(last, false)
  }
  return Math.max(0, tokens)
}

export const nextContextPercentOfSession = (session: Session): number =>
  (nextContextTokensOfSession(session) / CONTEXT_WINDOW) * 100

/** 导出/迁移弹窗用：只算选中的问答正文和附件，不含系统提示词和下一条提问。 */
export const estimateSelectedContentTokens = (
  rounds: { user: UserMessage; reply: AssistantMessage }[]
): number =>
  rounds.reduce(
    (tokens, { user, reply }) =>
      tokens + estimateUserTokens(user, true) + estimateAssistantHistoryTokens(reply),
    0
  )
