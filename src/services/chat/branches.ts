import type { BranchLabel, Message, Session } from './types.js'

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
  const result = mainLeafId ? { ...next, mainLeafId } : next
  return result
}

export type BranchInfo = {
  /** 支根消息 id；主支的根是主支的根消息。 */
  id: string
  /** 父支根 id；主支为 null。 */
  parentId: string | null
  /** 主支为 0，每从岔口分出去一级 +1。 */
  depth: number
  isMain: boolean
  /** 这一支自己设的名字/颜色（不含跟随父支的部分）。 */
  ownName?: string
  ownColor?: string
  /**
   * 实际显示的名字路径：自己有名字 = 有自己名字的祖先依次 + 自己；
   * 自己没名字但会话名字跟随打开 = 父支的显示名；否则为空。
   */
  name?: string
  /**
   * 实际填底的颜色：主支用主支色；其他支优先自己的颜色，其次子树里最近的
   * 自设色支（同距离先设色者优先），最后才是名字跟随打开时的父支自身颜色。
   */
  color?: string
  /** 当前显示名是不是从父支跟随来的。 */
  followsName?: boolean
  /** 当前显示颜色是不是从父支跟随来的（父支自己的颜色）。 */
  followsColor?: boolean
  /** 这条支自己的线走到头的叶子（非主支沿着最老的儿子继续，不受当前选中影响）。 */
  leafId?: string
}

export type BranchStructure = {
  /** 消息 id → 所属支根消息 id（显示名字/颜色时取这条支）。 */
  nodeBranch: Map<string, string>
  /** 全部支，父支排在子支前面。 */
  branches: BranchInfo[]
  byId: Map<string, BranchInfo>
}

/**
 * 按主支把对话划成“支”：主支固定参考线；从主支岔出去的、以及支上再岔出去的，
 * 每个岔口之后的第一条消息各开一条新支。支根存名字/颜色，子支可另设；颜色从岔口往下传，不传进主支。
 */
export const getBranchStructure = (session: Session): BranchStructure => {
  const byId = new Map(session.messages.map((message) => [message.id, message]))
  const childrenMap = new Map<string | null, Message[]>()
  for (const message of session.messages) {
    const key = message.parentId ?? null
    const list = childrenMap.get(key)
    if (list) {
      list.push(message)
    } else {
      childrenMap.set(key, [message])
    }
  }
  const mainPathIds = getMainPathIds(session)
  let mainRootId: string | null = null
  let mainCursor = byId.get(resolveMainLeafId(session) ?? '')
  while (mainCursor) {
    mainRootId = mainCursor.id
    mainCursor = mainCursor.parentId ? byId.get(mainCursor.parentId) : undefined
  }

  const branches: BranchInfo[] = []
  const branchById = new Map<string, BranchInfo>()
  const nodeBranch = new Map<string, string>()

  const addBranch = (
    id: string,
    depth: number,
    isMain: boolean,
    parentId: string | null
  ): BranchInfo => {
    const label: BranchLabel | undefined = session.branchLabels?.[id]
    const ownName = label?.name?.trim() || undefined
    const ownColor = label?.color?.trim() || undefined
    const info: BranchInfo = {
      id,
      parentId,
      depth,
      isMain,
      ...(ownName ? { ownName } : {}),
      ...(ownColor ? { ownColor } : {}),
    }
    branches.push(info)
    branchById.set(id, info)
    return info
  }

  const visit = (message: Message, branch: BranchInfo, onMainPath: boolean) => {
    nodeBranch.set(message.id, branch.id)
    const children = childrenMap.get(message.id) ?? []
    if (children.length === 0) {
      return
    }
    if (onMainPath) {
      for (const child of children) {
        if (mainPathIds.has(child.id)) {
          visit(child, branch, true)
        } else {
          visit(child, addBranch(child.id, branch.depth + 1, false, branch.id), false)
        }
      }
      return
    }
    // 非主支里，最老的那条子消息继续这条支（和主支一样，原线不断）；
    // 后来在某个节点另开的版本才是这条支下面的细支。
    visit(children[0], branch, false)
    for (let index = 1; index < children.length; index += 1) {
      const child = children[index]
      visit(child, addBranch(child.id, branch.depth + 1, false, branch.id), false)
    }
  }

  for (const root of childrenMap.get(null) ?? []) {
    if (root.id === mainRootId) {
      visit(root, addBranch(root.id, 0, true, null), true)
    } else {
      visit(root, addBranch(root.id, 1, false, null), false)
    }
  }

  // 颜色沿共享河段往上：每一段先看自己的自设色；没有就看子树里距离最近的自设色支，
  // 同距离按设色时间先者；最后才是名字跟随打开时的父支自身颜色。
  const branchChildren = new Map<string, BranchInfo[]>()
  for (const branch of branches) {
    if (!branch.parentId) {
      continue
    }
    const list = branchChildren.get(branch.parentId)
    if (list) {
      list.push(branch)
    } else {
      branchChildren.set(branch.parentId, [branch])
    }
  }
  type ColorCandidate = {
    branchId: string
    color: string
    setAt: number
    order: number
    distance: number
  }
  const branchOrder = new Map(branches.map((branch, index) => [branch.id, index]))
  const nearestSelfColor = new Map<string, ColorCandidate | undefined>()
  for (const branch of [...branches].sort((left, right) => right.depth - left.depth)) {
    const label = session.branchLabels?.[branch.id]
    let best: ColorCandidate | undefined
    if (branch.ownColor) {
      best = {
        branchId: branch.id,
        color: branch.ownColor,
        setAt: label?.colorSetAt ?? byId.get(branch.id)?.createdAt ?? 0,
        order: branchOrder.get(branch.id) ?? 0,
        distance: 0,
      }
    } else {
      for (const child of branchChildren.get(branch.id) ?? []) {
        const candidate = nearestSelfColor.get(child.id)
        if (!candidate) {
          continue
        }
        const next = { ...candidate, distance: candidate.distance + 1 }
        if (
          !best ||
          next.distance < best.distance ||
          (next.distance === best.distance &&
            (next.setAt < best.setAt ||
              (next.setAt === best.setAt && next.order < best.order)))
        ) {
          best = next
        }
      }
    }
    nearestSelfColor.set(branch.id, best)
  }

  for (const branch of branches) {
    if (branch.isMain) {
      branch.color = branch.ownColor ?? session.mainColor ?? DEFAULT_MAIN_COLOR
      continue
    }
    const parent = branch.parentId ? branchById.get(branch.parentId) : undefined
    if (branch.ownColor) {
      branch.color = branch.ownColor
      continue
    }
    const nearest = nearestSelfColor.get(branch.id)
    if (nearest) {
      branch.color = nearest.color
      continue
    }
    if (session.nameFollow && parent?.ownColor) {
      branch.color = parent.ownColor
      branch.followsColor = true
    }
  }

  // 名字路径：自己有名字时 = 所有有自己名字的祖先（从根到父）+ 自己；
  // 自己没名字但会话的名字跟随打开时 = 父支的显示名；否则空着。
  const resolveName = (branch: BranchInfo): string | undefined => {
    if (branch.ownName) {
      const names: string[] = []
      let current: BranchInfo | undefined = branch
      while (current) {
        if (current.ownName) {
          names.unshift(current.ownName)
        }
        current = current.parentId ? branchById.get(current.parentId) : undefined
      }
      return names.join('-')
    }
    if (!session.nameFollow) {
      return undefined
    }
    const parent = branch.parentId ? branchById.get(branch.parentId) : undefined
    return parent ? resolveName(parent) : undefined
  }
  for (const branch of branches) {
    const name = resolveName(branch)
    if (name) {
      branch.name = name
    }
    if (!branch.ownName && session.nameFollow && name) {
      branch.followsName = true
    }
  }

  const mainLeafId = resolveMainLeafId(session)
  for (const branch of branches) {
    if (branch.isMain) {
      branch.leafId = mainLeafId ?? branch.id
      continue
    }
    let cursor = byId.get(branch.id)
    let leaf = branch.id
    while (cursor) {
      leaf = cursor.id
      const children = childrenMap.get(cursor.id) ?? []
      if (children.length === 0) {
        break
      }
      cursor = children[0]
    }
    branch.leafId = leaf
  }

  return { nodeBranch, branches, byId: branchById }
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
