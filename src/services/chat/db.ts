import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { createId } from '../../utils/id.js'
import {
  toSessionSummary,
  type Message,
  type Session,
  type SessionSummary,
} from './types.js'

/** IndexedDB 存储结构版本；新增或调整存储、索引时递增。 */
const DB_VERSION = 12

/** 文件原件按附件的本地 id 存储，所有引用同一 id 的消息共用一份；用于缩略图、打开查看，以及没有 serverId 时补传。 */
export type StoredFile = {
  id: string
  blob: Blob
}

/** 文件引用留在摘要中，删除会话时通过索引判断原件是否仍被引用。 */
type StoredSessionSummary = SessionSummary & { fileIds: string[] }

/** 整库备份：blob 是 DeepSeek 导出格式的 ZIP，可直接再导入。 */
export type BackupEntry = {
  id: string
  createdAt: number
  name: string
  blob: Blob
}

interface ChatDB extends DBSchema {
  /** 当前使用的会话，界面读写都在这里 */
  sessions: { key: string; value: Session }
  sessionSummaries: {
    key: string
    value: StoredSessionSummary
    indexes: { fileIds: string }
  }
  /** 当前使用的文件原件 */
  files: { key: string; value: StoredFile }
  /**
   * 历史导入的暂存：导入过程中会话与原件只写入这两个存储，`sessions` / `files` 保持不变；
   * 全部校验通过后在一个事务中替换正式数据并清空暂存，失败时只清空暂存。
   */
  sessionsStaging: { key: string; value: Session }
  filesStaging: { key: string; value: StoredFile }
  /** 自动/手动备份的整库 ZIP（不会被「删除全部对话」清掉） */
  backups: { key: string; value: BackupEntry }
}

let dbPromise: Promise<IDBPDatabase<ChatDB>> | null = null

const storedSummary = (session: Session): StoredSessionSummary => ({
  ...toSessionSummary(session),
  fileIds: [
    ...new Set(
      session.messages.flatMap((message) =>
        message.role === 'user' ? message.files.map((file) => file.id) : []
      )
    ),
  ],
})

const abortTransaction = (tx: { abort(): void }) => {
  try {
    tx.abort()
  } catch {
    // 事务已因请求失败中止。
  }
}

// 每个操作拿到连接后立即创建事务；IndexedDB 按创建顺序执行范围重叠的事务，读取总能看到之前发起的写入。
const getDB = () =>
  (dbPromise ??= openDB<ChatDB>('chat-demo', DB_VERSION, {
    upgrade(db, _oldVersion, _newVersion, tx) {
      // 初始化当前格式需要的存储与索引，不迁移旧消息。
      for (const name of ['sessions', 'files', 'sessionsStaging', 'filesStaging', 'backups'] as const) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' })
        }
      }
      const summaries = db.objectStoreNames.contains('sessionSummaries')
        ? tx.objectStore('sessionSummaries')
        : db.createObjectStore('sessionSummaries', { keyPath: 'id' })
      if (!summaries.indexNames.contains('fileIds')) {
        summaries.createIndex('fileIds', 'fileIds', { multiEntry: true })
      }
    },
  }).catch((error: unknown) => {
    // 打开失败后允许界面重试，避免一直复用已拒绝的 Promise。
    dbPromise = null
    throw error
  }))

export const loadSessionSummaries = async (): Promise<SessionSummary[]> =>
  (await (await getDB()).getAll('sessionSummaries')).map(toSessionSummary)

export const loadSession = async (id: string): Promise<Session | undefined> =>
  (await getDB()).get('sessions', id)

export const saveSession = async (session: Session, files: StoredFile[] = []): Promise<void> => {
  const summary = storedSummary(session)
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        for (const file of files) {
          await tx.objectStore('files').put(file)
        }
        await tx.objectStore('sessions').put(session)
        await tx.objectStore('sessionSummaries').put(summary)
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 未打开的会话也可重命名，只读取该会话，原子更新详情和列表。 */
export const renameSession = async (id: string, title: string): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const sessions = tx.objectStore('sessions')
        const session = await sessions.get(id)
        if (session) {
          session.title = title
          await sessions.put(session)
          await tx.objectStore('sessionSummaries').put(storedSummary(session))
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 删除会话，仅清理已无会话引用的本地原件；远端文件不删。 */
export const deleteSession = async (sessionId: string): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const summaries = tx.objectStore('sessionSummaries')
        const summary = await summaries.get(sessionId)
        await tx.objectStore('sessions').delete(sessionId)
        await summaries.delete(sessionId)
        for (const id of summary?.fileIds ?? []) {
          if ((await summaries.index('fileIds').count(id)) === 0) {
            await tx.objectStore('files').delete(id)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

const putFiles = async (store: 'files' | 'filesStaging', files: StoredFile[]) => {
  if (!files.length) {
    return
  }
  const tx = (await getDB()).transaction(store, 'readwrite')
  await Promise.all([...files.map((file) => tx.store.put(file)), tx.done])
}

export const saveFiles = (files: StoredFile[]): Promise<void> => putFiles('files', files)

export const loadFile = async (id: string): Promise<Blob | undefined> =>
  (await (await getDB()).get('files', id))?.blob

/** 清空导入暂存：开始导入前清除上次中断（如关闭页面）遗留的数据，导入失败后清除本次写入。 */
export const clearStaging = async (): Promise<void> => {
  const tx = (await getDB()).transaction(['sessionsStaging', 'filesStaging'], 'readwrite')
  await Promise.all([
    tx.objectStore('sessionsStaging').clear(),
    tx.objectStore('filesStaging').clear(),
    tx.done,
  ])
}

export const addStagingSessions = async (sessions: Session[]): Promise<void> => {
  if (!sessions.length) {
    return
  }
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([...sessions.map((session) => tx.store.add(session)), tx.done])
}

export const saveStagingFiles = (files: StoredFile[]): Promise<void> =>
  putFiles('filesStaging', files)

/** 回填 MIME，保留归档中的 isImage 标识。 */
export const updateStagingFileTypes = async (
  types: ReadonlyMap<string, string>,
  sessionIds: ReadonlySet<string>
): Promise<void> => {
  if (sessionIds.size === 0) {
    return
  }
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([
    (async () => {
      try {
        for (const id of sessionIds) {
          const session = await tx.store.get(id)
          if (!session) {
            continue
          }
          let changed = false
          for (const message of session.messages) {
            if (message.role !== 'user') {
              continue
            }
            for (const file of message.files) {
              const type = types.get(file.id) ?? ''
              if (file.mimeType !== type) {
                file.mimeType = type
                changed = true
              }
            }
          }
          if (changed) {
            await tx.store.put(session)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/**
 * 导入完成后用暂存替换正式数据：同一事务中替换会话、摘要和原件，并清空暂存。
 * 逐条游标复制，同一时间只读取一条记录；事务失败时整体回滚，正式数据不变。
 */
export const commitStaging = async (): Promise<SessionSummary[]> => {
  const summaries: SessionSummary[] = []
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'files', 'sessionsStaging', 'filesStaging'],
    'readwrite'
  )
  const move = async (from: 'sessionsStaging' | 'filesStaging', to: 'sessions' | 'files') => {
    try {
      const target = tx.objectStore(to)
      await target.clear()
      if (to === 'sessions') {
        await tx.objectStore('sessionSummaries').clear()
      }
      for (
        let cursor = await tx.objectStore(from).openCursor();
        cursor;
        cursor = await cursor.continue()
      ) {
        await target.put(cursor.value)
        if (to === 'sessions') {
          const summary = storedSummary(cursor.value as Session)
          await tx.objectStore('sessionSummaries').put(summary)
          summaries.push(toSessionSummary(summary))
        }
      }
      await tx.objectStore(from).clear()
    } catch (error) {
      // 同步抛出的错误不会让事务自动回滚，需显式中止，避免只提交清空和部分移入。
      abortTransaction(tx)
      throw error
    }
  }
  await Promise.all([move('sessionsStaging', 'sessions'), move('filesStaging', 'files'), tx.done])
  // 直接返回本次提交的列表，调用方无需在替换成功后再发起可能失败的读取。
  return summaries
}

/** 给一条会话和它的所有消息换新 id，避免并入时和已有会话/消息冲突。 */
const cloneSessionWithNewIds = (session: Session): Session => {
  const idMap = new Map<string, string>()
  for (const message of session.messages) {
    idMap.set(message.id, createId())
  }
  const messages: Message[] = session.messages.map((message) => {
    const next: Message = { ...message, id: idMap.get(message.id) ?? createId() }
    if (next.parentId !== undefined) {
      next.parentId = next.parentId === null ? null : (idMap.get(next.parentId) ?? next.parentId)
    }
    if (next.selectedChildId !== undefined) {
      next.selectedChildId = idMap.get(next.selectedChildId) ?? next.selectedChildId
    }
    return next
  })
  const root =
    session.rootMessageId == null
      ? session.rootMessageId
      : (idMap.get(session.rootMessageId) ?? session.rootMessageId)
  return { ...session, id: createId(), messages, rootMessageId: root }
}

const feedHash = (hash: number, text: string): number => {
  let h = hash
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h
}

/** 会话内容指纹：标题 + 全部消息内容（忽略 id、时间、分支结构）。 */
const sessionFingerprint = (session: Session): string => {
  let h1 = 2166136261
  let h2 = 0x9e3779b9
  const feed = (text: string) => {
    h1 = feedHash(h1, text)
    h2 = feedHash(h2, text + '\u0000')
  }
  feed(session.title ?? '')
  for (const message of session.messages) {
    feed(message.role)
    if (message.role === 'user') {
      feed(message.content)
      for (const file of message.files) {
        feed(file.name)
        feed(String(file.size))
        feed(file.isImage ? 'i' : 'f')
      }
    } else {
      for (const block of message.blocks) {
        if (block.type === 'text') {
          feed('t' + block.text)
        } else if (block.type === 'thinking') {
          feed('k' + block.thinking)
        } else {
          feed('o' + block.type)
        }
      }
    }
    feed('\u0001')
  }
  return h1.toString(16) + '-' + h2.toString(16) + '-' + session.messages.length
}

/**
 * 追加导入：把暂存里的会话/文件并入现有数据，不清空已有会话。
 * dedupe=true 时跳过与现有会话（或此前已加入的会话）内容完全相同的会话，不新增副本；
 * 同 id 但内容不同的仍作为新副本加入（新 id）。
 * 返回本次新加入的会话摘要与被跳过的数量。
 */
export const mergeStaging = async (
  dedupe = false
): Promise<{ added: SessionSummary[]; skipped: number }> => {
  const added: SessionSummary[] = []
  let skipped = 0
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'files', 'sessionsStaging', 'filesStaging'],
    'readwrite'
  )
  try {
    for (
      let cursor = await tx.objectStore('filesStaging').openCursor();
      cursor;
      cursor = await cursor.continue()
    ) {
      await tx.objectStore('files').put(cursor.value)
    }
    const sessionsStore = tx.objectStore('sessions')
    const summariesStore = tx.objectStore('sessionSummaries')
    const usedIds = new Set(
      (await summariesStore.getAll()).map((summary) => summary.id)
    )
    const seen = new Set<string>()
    if (dedupe) {
      for (
        let cursor = await sessionsStore.openCursor();
        cursor;
        cursor = await cursor.continue()
      ) {
        seen.add(sessionFingerprint(cursor.value as Session))
      }
    }
    for (
      let cursor = await tx.objectStore('sessionsStaging').openCursor();
      cursor;
      cursor = await cursor.continue()
    ) {
      const staged = cursor.value as Session
      if (dedupe) {
        const fingerprint = sessionFingerprint(staged)
        if (seen.has(fingerprint)) {
          skipped += 1
          continue
        }
        seen.add(fingerprint)
      }
      const session = usedIds.has(staged.id) ? cloneSessionWithNewIds(staged) : staged
      usedIds.add(session.id)
      await sessionsStore.put(session)
      const summary = storedSummary(session)
      await summariesStore.put(summary)
      added.push(toSessionSummary(summary))
    }
    await tx.objectStore('sessionsStaging').clear()
    await tx.objectStore('filesStaging').clear()
  } catch (error) {
    abortTransaction(tx)
    throw error
  }
  await tx.done
  return { added, skipped }
}

/** 本地存储失败不打断对话，只在控制台留痕 */
export const reportStorageError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[storage] ${action} failed`, error)
}

/** 备份的读写（按创建时间倒序返回）。 */
export const saveBackup = async (entry: BackupEntry): Promise<void> => {
  await (await getDB()).put('backups', entry)
}

export const loadBackups = async (): Promise<BackupEntry[]> => {
  const list = await (await getDB()).getAll('backups')
  return list.sort((a, b) => b.createdAt - a.createdAt)
}

export const loadBackup = async (id: string): Promise<BackupEntry | undefined> =>
  (await getDB()).get('backups', id)

export const deleteBackup = async (id: string): Promise<void> => {
  await (await getDB()).delete('backups', id)
}
