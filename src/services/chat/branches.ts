import type { Message, Session } from './types.js'

/** 分支树主支/侧支的默认浅色。 */
export const DEFAULT_MAIN_COLOR = '#DDEFE3'
export const DEFAULT_SIDE_COLOR = '#FFF1B8'

/** 按时间戳取最晚的叶子；导入会话用它选主支。 */
export const latestLeafId = (messages: Message[]): string | undefined => {
  const parentIds = new Set<string>()
  for (const message of messages) {
    if (message.parentId) {
      parentIds.add(message.parentId)
    }
  }
  let latest: Message | undefined
  for (const message of messages) {
    if (parentIds.has(message.id)) {
      continue
    }
    if (!latest || message.createdAt > latest.createdAt) {
      latest = message
    }
  }
  return latest?.id
}

/** 读取会话主支落点；旧会话没有标记时按最晚叶子兜底。 */
export const resolveMainLeafId = (session: Session): string | undefined => {
  if (session.mainLeafId && session.messages.some((message) => message.id === session.mainLeafId)) {
    return session.mainLeafId
  }
  return latestLeafId(session.messages)
}

/** 当前主支路径（根 → 主支落点）的节点集合。 */
export const getMainPathIds = (session: Session): Set<string> => {
  const ids = new Set<string>()
  const byId = new Map(session.messages.map((message) => [message.id, message]))
  let current = resolveMainLeafId(session)
  while (current && !ids.has(current)) {
    ids.add(current)
    const message = byId.get(current)
    if (!message) {
      break
    }
    current = message.parentId ?? undefined
  }
  return ids
}

/** 将线性消息列表规范化为单分支，保留消息 ID、内容及时间。 */
export const normalizeSession = (session: Session): Session =>
  session.rootMessageId !== undefined
    ? session
    : {
        ...session,
        rootMessageId: session.messages[0]?.id ?? null,
        messages: session.messages.map((message, index, messages) => ({
          ...message,
          parentId: messages[index - 1]?.id ?? null,
          selectedChildId: messages[index + 1]?.id,
        })),
      }

/** 展示内容与请求上下文共用当前选中的分支路径。 */
export const getVisibleMessages = (session: Session): Message[] => {
  if (session.rootMessageId === undefined) {
    return session.messages
  }
  const byId = new Map(session.messages.map((message) => [message.id, message]))
  const path: Message[] = []
  let id = session.rootMessageId
  while (id) {
    const message = byId.get(id)
    if (!message) {
      break
    }
    path.push(message)
    byId.delete(id)
    id = message.selectedChildId ?? null
  }
  return path
}

export type MessageVersions = { ids: string[]; index: number }

/** 一次遍历收集兄弟版本；版本列表未变化时复用旧对象与索引，避免流式正文更新重绘历史消息。 */
export const buildMessageVersions = (
  session: Session,
  previous: ReadonlyMap<string, MessageVersions>
): ReadonlyMap<string, MessageVersions> => {
  const groups = new Map<string | null | undefined, string[]>()
  for (const message of session.messages) {
    const key = session.rootMessageId === undefined ? message.id : message.parentId
    const ids = groups.get(key)
    if (ids) {
      ids.push(message.id)
    } else {
      groups.set(key, [message.id])
    }
  }

  const versions = new Map<string, MessageVersions>()
  let unchanged = previous.size === session.messages.length
  for (const ids of groups.values()) {
    const cachedIds = previous.get(ids[0])?.ids
    const stableIds =
      cachedIds?.length === ids.length && ids.every((id, index) => id === cachedIds[index])
        ? cachedIds
        : ids
    ids.forEach((id, index) => {
      const cached = previous.get(id)
      const version =
        cached?.ids === stableIds && cached.index === index ? cached : { ids: stableIds, index }
      versions.set(id, version)
      if (version !== cached) {
        unchanged = false
      }
    })
  }
  return unchanged ? previous : versions
}

/** 新消息挂在指定父节点下，并选择新分支；原节点与其后续对话保持不变。 */
export const appendBranch = (
  original: Session,
  parentId: string | null,
  messages: Message[]
): Session => {
  const session = normalizeSession(original)
  const first = messages[0]
  if (!first) {
    return session
  }
  const next: Session = {
    ...session,
    rootMessageId: parentId === null ? first.id : session.rootMessageId,
    messages: [
      ...session.messages.map((message) =>
        message.id === parentId ? { ...message, selectedChildId: first.id } : message
      ),
      ...messages.map((message, index) => ({
        ...message,
        parentId: messages[index - 1]?.id ?? parentId,
        selectedChildId: messages[index + 1]?.id,
      })),
    ],
  }
  const previousLeafId = getVisibleMessages(session).at(-1)?.id
  let mainLeafId = session.mainLeafId ?? previousLeafId
  if (!previousLeafId) {
    mainLeafId = getVisibleMessages(next).at(-1)?.id
  } else if (mainLeafId === parentId && previousLeafId === parentId) {
    // 只有从主支叶子继续往下聊时才延伸主支；在旧节点上另开分支不抢主支。
    mainLeafId = getVisibleMessages(next).at(-1)?.id
  }
  return mainLeafId ? { ...next, mainLeafId } : next
}

/** 仅允许切换当前路径上某一节点的兄弟版本，恢复该版本已选中的后续分支。 */
export const selectVersion = (original: Session, messageId: string): Session => {
  const session = normalizeSession(original)
  const message = session.messages.find((item) => item.id === messageId)
  if (!message || !getVisibleMessages(session).some((item) => item.parentId === message.parentId)) {
    return original
  }
  return {
    ...session,
    rootMessageId: message.parentId === null ? message.id : session.rootMessageId,
    messages: session.messages.map((item) =>
      item.id === message.parentId ? { ...item, selectedChildId: message.id } : item
    ),
  }
}
