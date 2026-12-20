import type { TranslationMessage } from '../../i18n/index.js'
import type { ApiErrorKind } from '../api/client.js'
import type {
  ChatModel,
  MessageUsage,
  ServerToolBlock,
  StopDetails,
  StopReason,
  TextCitation,
} from '../api/types.js'

/**
 * 消息附件。id 是本地标识（IndexedDB files 表的主键，原件按它存储，所有引用同一 id 的消息共用一份），
 * 导入的附件沿用导出产物里的文件 ID；本地没有原件的附件只展示文件名，不进入请求。
 * serverId 是 Files API 返回的 file_id，导入的数据或尚未上传成功的文件为 null，发送前补传。
 */
export type FileAttachment = {
  id: string
  serverId: string | null
  /** 当前 serverId 对应的上传图片已确认符合长边限制。旧记录缺少此字段。 */
  imageSizeChecked?: boolean
  name: string
  size: number
  /** 附件类别；导入时沿用归档的 is_image，不由 MIME 识别结果决定。 */
  isImage: boolean
  /** 具体 MIME；导入时没有原件或无法识别的为空字符串，不影响图片身份。 */
  mimeType: string
}

/** 本地消息的分支关系；字段缺省时按线性消息列表处理。 */
type MessageBranch = {
  parentId?: string | null
  /** 当前选中的下一条消息；切换版本时保留每条分支原有的选择。 */
  selectedChildId?: string
}

export type UserMessage = MessageBranch & {
  id: string
  role: 'user'
  content: string
  files: FileAttachment[]
  createdAt: number
}

/** 思考块：thinking_delta 累积，签名随 signature_delta 到达；历史轮次的思考服务端会丢弃，不回传 */
export type ThinkingPart = {
  type: 'thinking'
  thinking: string
  signature?: string
  /** content_block_start 的时间；没有事件时间的历史块缺省 */
  startedAt?: number
  /** content_block_stop（或回复结束）的时间 */
  endedAt?: number
  /** 仅有耗时、没有事件时间时保存秒数。 */
  elapsedSeconds?: number
}

/** 文本块：text_delta 累积，citations_delta 追加引用 */
export type TextPart = {
  type: 'text'
  text: string
  citations?: TextCitation[]
  /** 服务端提示文案，仅用于展示，不作为模型回答参与上下文或续写。 */
  isTemplate?: boolean
}

/** 服务端工具调用与结果块按协议原样保存；历史请求只回传 read_link 调用与结果 */
export type ReplyBlock = ThinkingPart | TextPart | ServerToolBlock

/**
 * pending：已发出请求，还没收到事件；streaming：正在接收；
 * done：收到 message_stop；stopped：用户停止或页面关闭；error：请求或流出错
 */
export type ReplyStatus = 'pending' | 'streaming' | 'done' | 'stopped' | 'error'

export type AssistantMessage = MessageBranch & {
  id: string
  role: 'assistant'
  createdAt: number
  /** 未记录模型时为 null，续写使用当前默认模型。 */
  model: ChatModel | null
  /** 请求时是否开启深度思考 */
  thinking?: boolean
  /** 请求时是否声明 deepseek_web_search；关闭时仍声明 deepseek_read_url */
  search?: boolean
  /** 本轮请求的系统信息快照；各回答版本独立保存，续写沿用。历史消息中缺省的快照保持为空。 */
  latestReminder?: string
  /** 本轮回答请求时实际发生的 MCP 检索结果（不是自动 hold 写入）。历史消息可能没有。 */
  mcpInjection?: McpInjection
  /** 是否允许作为续写前缀；仍需满足回复状态与内容限制。 */
  prefix: boolean
  /** 压缩上下文生成的「前情提要」卡；会附在系统提示词后，本身不按普通回答回传。 */
  summary?: boolean
  /** 压缩前的旧分支根 id（用于「切回压缩前」） */
  compressedFrom?: string
  /** 被压缩掉的轮次（用户/回答消息 id）；卡里可以折叠展开查看 */
  compressedRounds?: { userId: string; assistantId: string }[]
  /** 是否是「无感自动」触发的压缩 */
  compressedAuto?: boolean
  status: ReplyStatus
  /** 可识别的内容块按接收顺序排列；续写产生的块追加在已有块之后 */
  blocks: ReplyBlock[]
  stopReason?: StopReason
  stopDetails?: StopDetails
  /** 最近一次请求的用量，续写后更新 */
  usage?: MessageUsage
  error?: {
    /** upload：发送前补传附件失败，请求没有发出 */
    kind: ApiErrorKind | 'upload'
    message: string
    status?: number
    localMessage?: TranslationMessage
    /** 仅 upload：重新上传是否可能成功（网络、限流、服务端繁忙）；过大、格式不支持为 false */
    retryable?: boolean
  }
}

export type Message = UserMessage | AssistantMessage

/** 一次回答请求实际发生的 MCP 记忆检索结果（自动 hold 写入不算注入）。 */
export type McpInjection = {
  /** 极短的服务名，如 ob。 */
  shortName: string
  serverName?: string
  /** injected：检索到并注入；empty：触发了但没检索到；failed：触发但出错。 */
  status: 'injected' | 'empty' | 'failed'
  /** 返回内容大约分成多少段（由空行分段估算）。 */
  count?: number
  error?: string
  /** 实际拼进系统提示词的记忆原文；empty/failed 时为空。 */
  text?: string
  at: number
}

/** 回收站条目：只引用会话里仍保留的消息（删除不真删内容），记录删除时前面的消息以便恢复。 */
export type TrashEntry = {
  id: string
  userId: string
  assistantId?: string
  /** 删除时前面的消息；null 表示会话开头 */
  anchorId: string | null
  deletedAt: number
}

/** 一条分支自己的名字和颜色；键是支的根消息 id（主支是根消息，其他支是从岔口出去后的第一条消息）。 */
export type BranchLabel = {
  name?: string
  color?: string
  /** 这条支自己设色的时间；同一距离多个自设色支并列时，先设色的优先。没有则退回支根消息时间。 */
  colorSetAt?: number
  /** 旧版在「名字跟随」打开时给新建子支留下的标记；现在是否跟随由 Session.nameFollow 决定，保留字段用于兼容旧数据。 */
  followParent?: boolean
}

export type Session = {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  /** 包含所有分支的消息，按创建顺序存储。 */
  messages: Message[]
  /** undefined 表示线性消息列表；null 表示空会话。 */
  rootMessageId?: string | null
  /** 分支树的主支落点（叶子）；缺省时按导入最新/本地最早规则补。 */
  mainLeafId?: string
  /** 分支树主支颜色（浅色）；缺省为 DEFAULT_MAIN_COLOR。 */
  mainColor?: string
  /** 旧版侧支颜色；v4.12 起“当前”改用线框高亮，不再用侧支颜色填底。保留字段用于兼容旧数据。 */
  sideColor?: string
  /** 各支自己设的名字/颜色。颜色由「离自己最近的子支自设色」沿共享河段往上填，不向下传。 */
  branchLabels?: Record<string, BranchLabel>
  /** 会话级名字跟随开关：打开后所有没自己名字/颜色的子支（已有的和以后新建的）都跟父支的显示名和父支自身颜色；关闭后都不跟。自己的名字/颜色优先。 */
  nameFollow?: boolean
  /** 回收站（按删除顺序）；内容本身仍保留在 messages 的旁支里。 */
  trash?: TrashEntry[]
}

/** 会话列表元数据；消息只在打开会话时加载。 */
export type SessionSummary = Pick<Session, 'id' | 'title' | 'createdAt' | 'updatedAt'>

/** 显式提取字段，避免将完整会话的消息带进列表。 */
export const toSessionSummary = (session: SessionSummary): SessionSummary => ({
  id: session.id,
  title: session.title,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
})
