import { formatDate } from '../../utils/format.js'
import * as db from './db.js'
import type { ImportProgressCallback } from './history/importArchive.js'
import { appendHistory, replaceHistory, useChatStore } from './store.js'
import type { BackupEntry } from './db.js'
import type { Session } from './types.js'

export { BackupError } from './history/errors.js'

// 导入、导出与全部删除串行处理，避免读取归档时数据被清空或两个替换事务交错。
let backupQueue: Promise<unknown> = Promise.resolve()

const enqueueBackup = <T>(run: () => Promise<T>): Promise<T> => {
  const task = backupQueue.then(run)
  backupQueue = task.catch(() => {})
  return task
}

const backupFileName = (date: Date) => `deepseek_data-${formatDate(date)}.zip`

/** 导出为历史会话导出格式的 ZIP，可再次导入（本身不入队，供内部复用）。 */
const exportHistoryNow = async (): Promise<{ name: string; blob: Blob }> => {
  // 列表和已加载内容保留导出开始时的快照；未打开的会话逐条读取，不填满详情缓存。
  const { sessions, sessionCache } = useChatStore.getState()
  async function* readSessions(): AsyncGenerator<Session> {
    for (const summary of sessions) {
      const session = Object.hasOwn(sessionCache, summary.id)
        ? sessionCache[summary.id]
        : await db.loadSession(summary.id)
      if (!session) {
        throw new Error(`History session disappeared during export: ${summary.id}`)
      }
      // 详情读取期间可能重命名，归档标题与开始时的列表保持一致。
      yield { ...session, ...summary }
    }
  }
  const { exportArchive } = await import('./history/exportArchive.js')
  const now = new Date()
  const blob = await exportArchive(readSessions())
  return { name: backupFileName(now), blob }
}

export const exportHistory = (): Promise<{ name: string; blob: Blob }> =>
  enqueueBackup(exportHistoryNow)

/** 在应用自己的存储里存一份整库备份（DeepSeek ZIP），返回备份条目。 */
export const createLocalBackup = (): Promise<BackupEntry> =>
  enqueueBackup(async () => {
    const { name, blob } = await exportHistoryNow()
    const entry: BackupEntry = {
      id: 'backup-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      createdAt: Date.now(),
      name,
      blob,
    }
    await db.saveBackup(entry)
    return entry
  })

export const listLocalBackups = (): Promise<BackupEntry[]> => db.loadBackups()

export const deleteLocalBackup = (id: string): Promise<void> => db.deleteBackup(id)

/** 用某份本地备份覆盖恢复全部对话（App 内备份本身就是 DeepSeek 导出 ZIP）。 */
export const restoreLocalBackup = async (
  id: string,
  onProgress?: ImportProgressCallback
): Promise<number> => {
  const entry = await db.loadBackup(id)
  if (!entry) {
    throw new Error('backup not found')
  }
  const file = new File([entry.blob], entry.name || 'backup.zip', {
    type: 'application/zip',
  })
  const result = await importHistory(file, onProgress)
  return result.count
}

export type HistoryImportResult = { count: number; skipped: number }

/**
 * 先检查 ZIP 格式与版本，校验失败时保留正在生成的回答；
 * 通过后从 ZIP 流式写入暂存，成功后：
 * - mode = 'replace'（默认）：替换原有会话与图片原件；
 * - mode = 'append'：并入现有会话，不覆盖已有对话；
 * - mode = 'append-dedupe'：并入现有会话，并跳过内容完全相同的会话。
 * 返回导入数与跳过的重复数。
 */
export const importHistory = (
  file: File,
  onProgress?: ImportProgressCallback,
  mode: 'replace' | 'append' | 'append-dedupe' = 'replace'
): Promise<HistoryImportResult> =>
  enqueueBackup(async () => {
    const { checkArchiveFormat, importArchive } = await import('./history/importArchive.js')
    await checkArchiveFormat(file)
    if (mode === 'replace') {
      const count = await replaceHistory(() => importArchive(file, onProgress))
      return { count, skipped: 0 }
    }
    return appendHistory(
      () => importArchive(file, onProgress),
      mode === 'append-dedupe'
    )
  })

/** 确认删除后调用：以空历史原子替换全部本地会话与附件，保留 API Key 和其他设置。 */
export const clearHistory = (): Promise<void> =>
  enqueueBackup(async () => {
    await replaceHistory(async () => {})
  })
