import { createLocalBackup, deleteLocalBackup, listLocalBackups } from './backup.js'
import { useChatStore } from './store.js'

const DAYS_KEY = 'dsh-ext:backup-days'
const KEEP_KEY = 'dsh-ext:backup-keep'
const LAST_KEY = 'dsh-ext:backup-last'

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

const writeNumber = (key: string, value: number) => {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    /* ignore */
  }
}

export const getBackupDays = () => Math.max(0, Math.min(30, Math.round(readNumber(DAYS_KEY, 0))))
export const setBackupDays = (days: number) =>
  writeNumber(DAYS_KEY, Math.max(0, Math.min(30, Math.round(days))))

export const getBackupKeep = () => Math.max(1, Math.min(20, Math.round(readNumber(KEEP_KEY, 3))))
export const setBackupKeep = (keep: number) =>
  writeNumber(KEEP_KEY, Math.max(1, Math.min(20, Math.round(keep))))

export const getLastBackupAt = () => Math.max(0, readNumber(LAST_KEY, 0))

/** 按保留份数删除最早的备份。 */
export const pruneBackups = async (keep = getBackupKeep()): Promise<void> => {
  const list = await listLocalBackups()
  for (const entry of list.slice(Math.max(1, keep))) {
    await deleteLocalBackup(entry.id)
  }
}

/**
 * 到点就做一次整库备份，并按保留份数覆盖最早的；失败静默（不打扰聊天）。
 * force=true 表示「立即备份」，不看间隔。
 */
export const maybeAutoBackup = async (force = false): Promise<void> => {
  const state = useChatStore.getState()
  if (state.importingHistory || state.sessions.length === 0) {
    return
  }
  if (!force) {
    const days = getBackupDays()
    if (days <= 0) {
      return
    }
    const last = getLastBackupAt()
    if (last > 0 && Date.now() - last < days * 86400000) {
      return
    }
  }
  try {
    await createLocalBackup()
    writeNumber(LAST_KEY, Date.now())
    await pruneBackups()
  } catch {
    /* 备份失败不打扰用户 */
  }
}
