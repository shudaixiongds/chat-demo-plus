import clsx from 'clsx'
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  IconDarkOutline16,
  IconDataOutline16,
  IconDownloadOutline16,
  IconFollowsystemOutline16,
  IconLightOutline16,
  IconLoadingOutline16,
  IconPlayMediaOutline16,
  IconSettingsOutline16,
  IconThinkOutline16,
  IconUploadOutline14,
} from '../base/icons.js'
import {
  BackupError,
  clearHistory,
  deleteLocalBackup,
  exportHistory,
  importHistory,
  listLocalBackups,
  restoreLocalBackup,
} from '../../services/chat/backup.js'
import type { BackupEntry } from '../../services/chat/db.js'
import {
  getBackupDays,
  getBackupKeep,
  getLastBackupAt,
  maybeAutoBackup,
  pruneBackups,
  setBackupDays,
  setBackupKeep,
} from '../../services/chat/autoBackup.js'
import { useIsMobile } from '../../app/viewport.js'
import { openManualSession, useChatStore } from '../../services/chat/store.js'
import {
  DIM_MAX,
  useAutoRead,
  useDisplay,
  useTtsEngine,
  ZOOM_MAX,
  ZOOM_MIN,
} from '../../services/chat/extras.js'
import { useBalance } from '../../services/balance.js'
import { avatarFromFile, usePersona } from '../../services/chat/persona.js'
import { OFFICIAL_SYSTEM_PROMPT, useSystemPrompt } from '../../services/chat/systemPrompt.js'
import { useCompressSettings, type CompressMode } from '../../services/chat/compression.js'
import { testMcpConnection, useMcpSettings } from '../../services/chat/mcp.js'
import { saveFile } from '../../services/download.js'
import { SessionExportDialog } from '../session/SessionExportDialog.js'
import { regionCodes, getRegionName, provinces } from '../../services/location.js'
import {
  isChineseBrowser,
  setChatBackground,
  setChatBackgroundDim,
  setLocale,
  setLocation,
  setLongPasteToTxt,
  setLongPressSelect,
  setReadThinking,
  LONG_PASTE_TXT_THRESHOLD,
  setThemePreference,
  setTtsVoice,
  setVoiceInputEnabled,
  useSettings,
  type ThemePreference,
} from '../../services/settings.js'
import { chatBackgroundFromFile } from '../../utils/chatBackground.js'
import { useTranslate, type TranslationKey, type TranslationMessage } from '../../i18n/index.js'
import { OFFICIAL_SIGNER_SHA256, readSignerSha256 } from '../../utils/buildIdentity.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { ApiKeyConfirm, ApiKeyField, useApiKeyEditor } from './ApiKeyField.js'
import { closeSettings, useSettingsDialog, type SettingsSection } from './settingsDialogState.js'
import styles from './Settings.module.css'

/**
 * 设置弹窗：分「通用设置」（主题、语言、朗读音色、位置）与「数据管理」（API Key、导入、导出、删除）。
 * 桌面端为居中弹窗、左侧导航；移动端为底部弹层、导航横排在内容上方
 */
export const SettingsDialog = () => {
  const open = useSettingsDialog((state) => state.open)
  const historyImport = useHistoryImport()
  return open ? <SettingsContent historyImport={historyImport} /> : null
}

const sections: { value: SettingsSection; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'general',
    label: 'settingDialogAsideGeneralOptionLabel',
    icon: <IconSettingsOutline16 />,
  },
  {
    value: 'voice',
    label: 'settingDialogAsideVoiceOptionLabel',
    icon: <IconPlayMediaOutline16 />,
  },
  {
    value: 'advanced',
    label: 'settingDialogAsideAdvancedOptionLabel',
    icon: <IconThinkOutline16 />,
  },
  { value: 'data', label: 'settingDialogAsideDataOptionLabel', icon: <IconDataOutline16 /> },
]

const SettingsContent = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  // 打开时按调用方指定的分组选中，之后在弹窗内切换
  const [section, setSection] = useState(() => useSettingsDialog.getState().section)
  // 手机上是「分组菜单 → 详细页」；桌面仍是左侧分组栏。缺 API Key 打开时直接进数据管理。
  const [mobileSection, setMobileSection] = useState<SettingsSection | null>(() =>
    isMobile && useSettingsDialog.getState().section === 'data' ? 'data' : null
  )
  // 切换分组不丢失正在输入的 API Key
  const apiKeyEditor = useApiKeyEditor()
  const historyDelete = useHistoryDelete()
  const replacingHistory = useChatStore((state) => state.importingHistory)
  const historyBusy = historyImport.busy || historyDelete.busy || replacingHistory
  return (
    <>
      <Modal
        title={t('settings')}
        closable
        className={styles.dialog}
        mainClassName={styles.dialogMain}
        onClose={() => {
          if (!historyDelete.busy) {
            historyImport.dismiss()
            closeSettings()
          }
        }}
      >
        {isMobile && mobileSection === null ? (
          <div className={styles.mobileMenu}>
            {sections.map((item) => (
              <button
                key={item.value}
                type="button"
                className={styles.mobileMenuItem}
                onClick={() => {
                  setSection(item.value)
                  setMobileSection(item.value)
                }}
              >
                {item.icon}
                <span>{t(item.label)}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            {!isMobile ? (
              <div role="tablist" className={styles.navigation}>
                {sections.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    role="tab"
                    aria-selected={section === item.value}
                    className={clsx(styles.navItem, section === item.value && styles.navItemActive)}
                    onClick={() => setSection(item.value)}
                  >
                    {item.icon}
                    {t(item.label)}
                  </button>
                ))}
              </div>
            ) : null}
            <div role="tabpanel" className={styles.content}>
              {isMobile ? (
                <button
                  type="button"
                  className={styles.mobileBack}
                  onClick={() => setMobileSection(null)}
                >
                  ← 返回
                </button>
              ) : null}
              {section === 'general' ? (
                <>
                  <ThemeSetting />
                  <DisplaySetting />
                  <ChatBackgroundSetting />
                  <TextSelectionSetting />
                  <PersonaSetting />
                  <LocaleSetting />
                  <BalanceSetting />
                  <LocationSetting />
                </>
              ) : section === 'voice' ? (
                <>
                  <VoiceInputSetting />
                  <TtsVoiceSetting />
                  <TtsEngineSetting />
                  <SystemVoiceSetting />
                  <AutoReadSetting />
                  <ReadThinkingSetting />
                  <SystemTtsSetting />
                </>
              ) : section === 'advanced' ? (
                <>
                  <CompressionSetting />
                  <LongPasteToTxtSetting />
                  <McpSetting />
                  <SystemPromptSetting />
                  <ManualSetting />
                  <AboutSetting />
                </>
              ) : (
                <>
                  <ApiKeyField editor={apiKeyEditor} />
                  <ImportHistory historyImport={historyImport} disabled={historyBusy} />
                  <ExportHistory disabled={historyBusy} />
                  <ExportSessionSetting />
                  <SettingsBackupSetting disabled={historyBusy} />
                  <BackupSetting disabled={historyBusy} />
                  <DangerZone historyDelete={historyDelete} disabled={historyBusy} />
                  {isMobile ? <ApiKeyConfirm editor={apiKeyEditor} /> : null}
                </>
              )}
            </div>
          </>
        )}
      </Modal>
      {historyImport.file ? <ImportConfirm historyImport={historyImport} /> : null}
      {historyDelete.opened ? <DeleteAllConfirm historyDelete={historyDelete} /> : null}
    </>
  )
}

/** 删除确认保留在设置之上；失败可重试，成功只关闭确认弹窗。 */
const DeleteAllConfirm = ({
  historyDelete,
}: {
  historyDelete: ReturnType<typeof useHistoryDelete>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('deleteAllSessionsModalTitle')}
      className={styles.deleteConfirm}
      onClose={historyDelete.cancel}
      footer={
        <div className={styles.deleteActions} aria-busy={historyDelete.busy}>
          <Button
            variant="outlined"
            autoFocus
            disabled={historyDelete.busy}
            onClick={historyDelete.cancel}
          >
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={historyDelete.busy}
            onClick={() => void historyDelete.confirm()}
          >
            {t(historyDelete.busy ? 'historyDeleting' : 'deleteAllSessions')}
          </Button>
        </div>
      }
    >
      {t('deleteAllSessionsModalDescription')}
    </Modal>
  )
}

const useHistoryDelete = () => {
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const deleting = useRef(false)

  const confirm = async () => {
    if (deleting.current) {
      return
    }
    deleting.current = true
    setBusy(true)
    try {
      await clearHistory()
      setOpened(false)
      showToast({ key: 'historyDeleted' })
    } catch {
      showToast({ key: 'historyDeleteFailed', type: 'error' })
    } finally {
      deleting.current = false
      setBusy(false)
    }
  }

  return {
    opened,
    busy,
    open: () => setOpened(true),
    cancel: () => {
      if (!deleting.current) {
        setOpened(false)
      }
    },
    confirm,
  }
}

const LocationSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const location = useSettings((state) => state.location)
  const province =
    location?.region === 'CN'
      ? provinces.find((item) => item.code === location.province)
      : undefined

  return (
    <SettingCell
      label={t('settingsLocation')}
      status={null}
      className={styles.locationCell}
      action={
        <div className={styles.locationSelectors}>
          {isChineseBrowser() ? (
            <>
              <Select
                ariaLabel={t('settingsLocationProvince')}
                className={styles.provinceSelect}
                value={province?.code ?? ''}
                placeholder={t('settingsLocationProvince')}
                options={provinces.map((item) => ({ value: item.code, label: item.name }))}
                onChange={(value) => {
                  if (value !== province?.code) {
                    setLocation({ region: 'CN', province: value })
                  }
                }}
              />
              <Select
                ariaLabel={t('settingsLocationCity')}
                className={styles.citySelect}
                value={province ? (location?.city ?? '') : ''}
                disabled={!province?.cities.length}
                placeholder={t('settingsLocationCity')}
                options={
                  province?.cities.map((item) => ({ value: item.code, label: item.name })) ?? []
                }
                onChange={(value) => {
                  if (province) {
                    setLocation({ region: 'CN', province: province.code, city: value })
                  }
                }}
              />
            </>
          ) : (
            <Select
              ariaLabel={t('settingsLocationRegion')}
              className={styles.regionSelect}
              value={location?.region ?? ''}
              placeholder={t('settingsLocationRegion')}
              options={regionCodes
                .map((code) => ({ value: code, label: getRegionName(code, locale) }))
                .sort((a, b) => a.label.localeCompare(b.label, locale))}
              onChange={(value) => setLocation({ region: value })}
            />
          )}
        </div>
      }
    />
  )
}

const LocaleSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  return (
    <SettingCell
      label={t('settingsLocalePreference')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsLocalePreference')}
          value={locale}
          options={[
            { value: 'zh-CN', label: t('settingsLocaleZhCN'), lang: 'zh-CN' },
            { value: 'en-US', label: t('settingsLocaleEnUS'), lang: 'en' },
          ]}
          onChange={setLocale}
        />
      }
    />
  )
}

/** 字号 / 夜间遮罩：滑块调节，立即生效并存本机 */
const DisplaySetting = () => {
  const zoom = useDisplay((state) => state.zoom)
  const dim = useDisplay((state) => state.dim)
  const setZoom = useDisplay((state) => state.setZoom)
  const setDim = useDisplay((state) => state.setDim)
  return (
    <>
      <SettingCell
        label="字号大小"
        description={`${Math.round(zoom * 100)}%`}
        status={null}
        action={
          <input
            type="range"
            aria-label="字号大小"
            min={Math.round(ZOOM_MIN * 100)}
            max={Math.round(ZOOM_MAX * 100)}
            step={5}
            value={Math.round(zoom * 100)}
            onChange={(event) => setZoom(Number(event.target.value) / 100)}
            style={{ width: 180 }}
          />
        }
      />
      <SettingCell
        label="夜间遮罩"
        description={`${Math.round(dim * 100)}% · 仅夜间模式生效`}
        status={null}
        action={
          <input
            type="range"
            aria-label="夜间遮罩"
            min={0}
            max={Math.round(DIM_MAX * 100)}
            step={1}
            value={Math.round(dim * 100)}
            onChange={(event) => setDim(Number(event.target.value) / 100)}
            style={{ width: 180 }}
          />
        }
      />
    </>
  )
}

/** 系统语音：列出手机里已安装的 TTS 引擎，可切换 */
const SystemVoiceSetting = () => {
  const enginePackage = useTtsEngine((state) => state.enginePackage)
  const setEnginePackage = useTtsEngine((state) => state.setEnginePackage)
  const [engines, setEngines] = useState<{ package: string; label: string }[]>([])
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    const bridge = (
      window as unknown as {
        AndroidTTS?: { listEngines?: () => string; setEngine?: (pkg: string) => void }
      }
    ).AndroidTTS
    if (!bridge || typeof bridge.listEngines !== 'function') {
      return
    }
    setAvailable(true)
    try {
      const parsed: unknown = JSON.parse(bridge.listEngines())
      if (Array.isArray(parsed)) {
        setEngines(
          parsed
            .filter((item): item is { package: string; label: string } =>
              Boolean(
                item &&
                typeof item === 'object' &&
                typeof (item as { package?: unknown }).package === 'string' &&
                typeof (item as { label?: unknown }).label === 'string'
              )
            )
            .map((item) => ({ package: item.package, label: item.label }))
        )
      }
    } catch {
      /* ignore */
    }
  }, [])
  return (
    <SettingCell
      label="系统语音引擎"
      description={
        available
          ? engines.length > 0
            ? '选择手机上已安装的 TTS 引擎（不选 = 系统默认）'
            : '没有读到已安装的 TTS 引擎'
          : '当前环境没有系统语音桥（浏览器里不可用）'
      }
      status={null}
      action={
        <Select
          ariaLabel="系统语音引擎"
          value={enginePackage}
          options={[
            { value: '', label: '系统默认' },
            ...engines.map((item) => ({ value: item.package, label: item.label })),
          ]}
          onChange={(value) => {
            setEnginePackage(value)
            try {
              const bridge = (
                window as unknown as { AndroidTTS?: { setEngine?: (pkg: string) => void } }
              ).AndroidTTS
              bridge?.setEngine?.(value)
            } catch {
              /* ignore */
            }
          }}
        />
      }
    />
  )
}

/** 自动朗读新回复的三档模式 */
const AutoReadSetting = () => {
  const mode = useAutoRead((state) => state.mode)
  const setMode = useAutoRead((state) => state.setMode)
  return (
    <SettingCell
      label="自动朗读新回复"
      description={
        mode === 'off'
          ? '关闭：不自动读'
          : mode === 'session'
            ? '仅当前会话：在本对话里回复生成完就自动读'
            : '所有会话：后台完成的回复也会读'
      }
      status={null}
      action={
        <Select
          ariaLabel="自动朗读新回复"
          value={mode}
          options={[
            { value: 'off', label: '关闭' },
            { value: 'session', label: '仅当前会话' },
            { value: 'always', label: '所有会话' },
          ]}
          onChange={(value) =>
            setMode(value === 'always' ? 'always' : value === 'session' ? 'session' : 'off')
          }
        />
      }
    />
  )
}

/** 朗读时是否连思考一起读：手动点和自动朗读共用，默认关闭。 */
const ReadThinkingSetting = () => {
  const enabled = useSettings((state) => state.readThinking)
  return (
    <SettingCell
      label="朗读时包含思考"
      description="默认关闭。开启后，自动朗读新回复和每条回答的朗读按钮都会先读思考、再读正文；只影响语音，不改文字显示、复制或搜索。"
      status={null}
      action={
        <Select
          ariaLabel="朗读时包含思考"
          value={enabled ? 'on' : 'off'}
          options={[
            { value: 'off', label: '关闭' },
            { value: 'on', label: '开启' },
          ]}
          onChange={(value) => setReadThinking(value === 'on')}
        />
      }
    />
  )
}

/** 朗读引擎：系统 TTS（APK）或 DeepSeek 在线语音 */
const TtsEngineSetting = () => {
  const engine = useTtsEngine((state) => state.engine)
  const setEngine = useTtsEngine((state) => state.setEngine)
  return (
    <SettingCell
      label="朗读方式"
      status={null}
      action={
        <Select
          ariaLabel="朗读方式"
          value={engine}
          options={[
            { value: 'system', label: '系统 TTS（手机自带）' },
            { value: 'api', label: 'DeepSeek 在线语音' },
          ]}
          onChange={(value) => setEngine(value === 'api' ? 'api' : 'system')}
        />
      }
    />
  )
}

/** 系统语音桥状态 + 试听（排查用） */
const SystemTtsSetting = () => {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    const bridge = (window as unknown as { AndroidTTS?: { speak?: unknown } }).AndroidTTS
    setAvailable(Boolean(bridge && typeof bridge.speak === 'function'))
  }, [])
  return (
    <SettingCell
      label="系统语音桥"
      description={
        available
          ? '已连接（AndroidTTS）：用手机的系统 TTS 引擎和音色'
          : '未连接：手机上没有检测到系统语音桥，朗读会走 DeepSeek 在线语音'
      }
      status={null}
      action={
        <Button
          variant="outlined"
          size="m"
          disabled={!available}
          onClick={() => {
            try {
              const bridge = (
                window as unknown as {
                  AndroidTTS?: {
                    speak?: (text: string, lang?: string, rate?: number, pitch?: number) => void
                  }
                }
              ).AndroidTTS
              const { rate, pitch } = useTtsEngine.getState()
              bridge?.speak?.('这是一段测试语音，能听到就说明系统语音通了。', 'zh-CN', rate, pitch)
            } catch {
              /* ignore */
            }
          }}
        >
          试听
        </Button>
      }
    />
  )
}

/** 聊天背景图与可调遮罩；图片只存本机，选图时压缩成 JPEG。 */
const ChatBackgroundSetting = () => {
  const background = useSettings((state) => state.chatBackground)
  const dim = useSettings((state) => state.chatBackgroundDim)
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) {
      return
    }
    setBusy(true)
    try {
      const dataUrl = await chatBackgroundFromFile(file)
      setChatBackground(dataUrl)
      showToast('聊天背景已保存')
    } catch {
      showToast('背景图片读取失败，换一张试试')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={styles.cell}>
      <div className={styles.row}>
        <div className={styles.text}>
          <div className={styles.label}>聊天背景</div>
          <div className={styles.description}>只作用于聊天区，图片存本机、自动压缩，不上传。</div>
          {background ? (
            <div className={styles.backgroundControls}>
              <img className={styles.backgroundPreview} src={background} alt="聊天背景预览" />
              <label className={styles.backgroundSlider}>
                背景遮罩
                <input
                  type="range"
                  min={0}
                  max={90}
                  value={dim}
                  onChange={(event) => setChatBackgroundDim(Number(event.target.value))}
                />
                <span>{dim}%</span>
              </label>
            </div>
          ) : null}
        </div>
        <div className={styles.backgroundActions}>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(event) => void choose(event)}
          />
          <Button
            variant="outlined"
            size="m"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {busy ? '处理中…' : background ? '更换图片' : '选择图片'}
          </Button>
          {background ? (
            <Button variant="outlined" size="m" onClick={() => setChatBackground(null)}>
              清除
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/** 账户余额与余额不足提醒阈值 */
const BalanceSetting = () => {
  const value = useBalance((state) => state.value)
  const error = useBalance((state) => state.error)
  const warn = useBalance((state) => state.warn)
  const loading = useBalance((state) => state.loading)
  const updatedAt = useBalance((state) => state.updatedAt)
  const setWarn = useBalance((state) => state.setWarn)
  const refresh = useBalance((state) => state.refresh)
  useEffect(() => {
    void refresh()
  }, [refresh])
  const updatedLabel =
    updatedAt > 0
      ? ' · 上次更新 ' +
        new Date(updatedAt).toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
      : ''
  const low = value !== null && warn > 0 && value < warn
  return (
    <SettingCell
      label="账户余额"
      description={
        (loading || value === null ? (error ?? '查询中…') : (error ?? '¥' + value.toFixed(2))) +
        (low ? ' ⚠ 低于提醒值，该充值啦' : '') +
        '（提醒阈值 ¥' +
        warn +
        '，设 0 关闭；每条回答完成后检查一次）' +
        updatedLabel
      }
      status={null}
      action={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="number"
            min={0}
            step={1}
            value={warn}
            aria-label="余额提醒阈值"
            style={{ width: 64 }}
            onChange={(event) => {
              const next = Number(event.target.value)
              setWarn(Number.isFinite(next) && next >= 0 ? next : 0)
            }}
          />
          <Button variant="outlined" size="m" onClick={() => void refresh()}>
            刷新
          </Button>
        </div>
      }
    />
  )
}

/** 长按消息复制键选择文本：默认开启；关闭后点按复制整条不变，长按无动作。 */
const TextSelectionSetting = () => {
  const enabled = useSettings((state) => state.longPressSelect)
  return (
    <SettingCell
      label="长按复制键选择文本"
      description="点按复制键仍是复制整条；开启后长按可打开选择文本层，复制或分享选中片段。关闭后长按无动作，界面不变。"
      status={null}
      action={
        <Select
          ariaLabel="长按复制键选择文本"
          value={enabled ? 'on' : 'off'}
          options={[
            { value: 'on', label: '开启' },
            { value: 'off', label: '关闭' },
          ]}
          onChange={(value) => setLongPressSelect(value === 'on')}
        />
      }
    />
  )
}

/** 超长粘贴转 TXT 附件：默认关闭；固定阈值，防止用户填太大又卡。 */
const LongPasteToTxtSetting = () => {
  const enabled = useSettings((state) => state.longPasteToTxt)
  return (
    <SettingCell
      label="超长粘贴转 TXT 附件"
      description={`默认关闭。开启后，在输入框粘贴或输入法插入超过 ${LONG_PASTE_TXT_THRESHOLD.toLocaleString()} 字的纯文本，会自动转成 .txt 附件（仍由你自己点发送）；关闭时保持原版直接粘贴，超长文本可能延迟。转出的 TXT 附件在 App 内不支持查看/编辑，要改就关掉开关后用输入框。原版输入框如此，Plus 优先不改壳；附件也会按模型输入计费。`}
      status={null}
      action={
        <Select
          ariaLabel="超长粘贴转 TXT 附件"
          value={enabled ? 'on' : 'off'}
          options={[
            { value: 'off', label: '关闭' },
            { value: 'on', label: '开启' },
          ]}
          onChange={(value) => setLongPasteToTxt(value === 'on')}
        />
      }
    />
  )
}

/** 语音转文字：默认关闭；关闭时不申请、不使用麦克风。 */
const VoiceInputSetting = () => {
  const enabled = useSettings((state) => state.voiceInputEnabled)
  return (
    <SettingCell
      label="语音转文字（麦克风）"
      description="默认关闭。关闭时不会申请或使用麦克风；开启后，第一次点输入框的麦克风才会弹系统授权，录音会发送到 DeepSeek 做语音转文字。"
      status={null}
      action={
        <Select
          ariaLabel="语音转文字"
          value={enabled ? 'on' : 'off'}
          options={[
            { value: 'off', label: '关闭' },
            { value: 'on', label: '开启' },
          ]}
          onChange={(value) => setVoiceInputEnabled(value === 'on')}
        />
      }
    />
  )
}

/** 朗读音色：stella（海星，女声）/ tide（暗潮，男声） */
const TtsVoiceSetting = () => {
  const t = useTranslate()
  const ttsVoice = useSettings((state) => state.ttsVoice)
  return (
    <SettingCell
      label={t('settingsTtsVoice')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsTtsVoice')}
          value={ttsVoice}
          options={[
            { value: 'stella', label: t('settingsTtsVoiceStella') },
            { value: 'tide', label: t('settingsTtsVoiceTide') },
          ]}
          onChange={setTtsVoice}
        />
      }
    />
  )
}

/** 导入方式选择（追加存副本 / 追加跳过重复 / 覆盖），叠在设置弹窗上 */
const ImportConfirm = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  const [mode, setMode] = useState<'append' | 'append-dedupe' | 'replace'>('append')
  const options: { value: typeof mode; label: string; description: string }[] = [
    {
      value: 'append',
      label: t('historyImportModeAppendCopy'),
      description: '保留现有对话；重复的会话也全部加进来（存副本）',
    },
    {
      value: 'append-dedupe',
      label: t('historyImportModeAppendDedupe'),
      description:
        '保留现有对话；完全一样的会话跳过——以后从官方 App 重新导出再导入，旧会话不会变多，新聊的会正常补进来。',
    },
    {
      value: 'replace',
      label: t('historyImportModeReplace'),
      description: '清空现有对话后再导入',
    },
  ]
  return (
    <Modal
      title={t('historyImportConfirmTitle')}
      className={styles.importConfirm}
      onClose={historyImport.cancel}
      footer={
        <>
          <Button variant="outlined" size="m" autoFocus onClick={historyImport.cancel}>
            {t('cancel')}
          </Button>
          <Button variant="outlined" size="m" onClick={() => void historyImport.confirm(mode)}>
            {t('historyImportConfirm')}
          </Button>
        </>
      }
    >
      <div className={styles.importConfirmText}>{t('historyImportConfirmDescription')}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
        {options.map((option) => (
          <label
            key={option.value}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              fontSize: 13,
              lineHeight: 1.5,
              cursor: 'pointer',
            }}
          >
            <input
              type="radio"
              name="history-import-mode"
              checked={mode === option.value}
              onChange={() => setMode(option.value)}
              style={{ marginTop: 3 }}
            />
            <span>
              {option.label}
              <br />
              <span style={{ fontSize: 12, opacity: 0.75 }}>{option.description}</span>
            </span>
          </label>
        ))}
      </div>
    </Modal>
  )
}

const themeOptions: { value: ThemePreference; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'avatarMenuSettingsDialogThemeSelectLightOption',
    icon: <IconLightOutline16 />,
  },
  {
    value: 'dark',
    label: 'avatarMenuSettingsDialogThemeSelectDarkOption',
    icon: <IconDarkOutline16 />,
  },
  {
    value: 'system',
    label: 'avatarMenuSettingsDialogThemeSelectSystemOption',
    icon: <IconFollowsystemOutline16 />,
  },
]

/**
 * 主题项：标题下方浅色 / 深色 / 跟随系统三个选块。
 * 与下方语言选项连续排列。
 */
const ThemeSetting = () => {
  const t = useTranslate()
  const themePreference = useSettings((state) => state.themePreference)
  const label = t('avatarMenuSettingsDialogThemeItemLabel')
  return (
    <div className={styles.theme}>
      {label}
      <div role="radiogroup" aria-label={label} className={styles.themeOptions}>
        {themeOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={themePreference === option.value}
            className={clsx(
              styles.themeOption,
              themePreference === option.value && styles.themeOptionSelected
            )}
            onClick={() => setThemePreference(option.value)}
          >
            {option.icon}
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** `reason` 为失败原因的文案 key，展示时按当前语言翻译后填入 `message` 参数。 */
type Status = (TranslationMessage & { error?: boolean; reason?: TranslationKey }) | null

/** 导出失败附带原因：预期的错误用对应文案作原因，其他错误用错误信息。 */
const errorStatus = (key: TranslationKey, error: unknown): Status => ({
  key,
  ...(error instanceof BackupError
    ? { reason: error.key }
    : { params: { message: error instanceof Error ? error.message : String(error) } }),
  error: true,
})

const SettingCell = ({
  label,
  description,
  status,
  action,
  className,
}: {
  label: string
  description?: string
  status: Status
  action: ReactNode
  className?: string
}) => {
  const t = useTranslate()
  return (
    <div className={clsx(styles.cell, styles.row, className)}>
      <div className={styles.text}>
        <div className={styles.label}>{label}</div>
        {status || description ? (
          <div className={clsx(styles.description, status?.error && styles.error)}>
            {status
              ? t(status.key, status.reason ? { message: t(status.reason) } : status.params)
              : description}
          </div>
        ) : null}
      </div>
      {action}
    </div>
  )
}

/** 选文件后先提示覆盖；确认后才检查文件并执行导入，任何错误都提示导入失败。 */
const useHistoryImport = () => {
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<{ processed: number; total?: number } | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const importing = useRef(false)

  const confirm = async (mode: 'replace' | 'append' | 'append-dedupe') => {
    if (!file || importing.current) {
      return
    }
    importing.current = true
    setFile(null)
    setProgress({ processed: 0 })
    setStatus(null)
    try {
      const result = await importHistory(
        file,
        (processed, total) => setProgress({ processed, total }),
        mode
      )
      setStatus({
        key:
          result.skipped > 0
            ? result.count === 1
              ? 'historyImportedSkippedOne'
              : 'historyImportedSkipped'
            : result.count === 1
              ? 'historyImportedOne'
              : 'historyImported',
        params: { count: result.count, skipped: result.skipped },
      })
    } catch {
      setStatus({ key: 'historyImportFailed', error: true })
    } finally {
      importing.current = false
      setProgress(null)
    }
  }

  return {
    file,
    busy: progress !== null,
    progress,
    status,
    select: setFile,
    cancel: () => setFile(null),
    dismiss: () => {
      setFile(null)
      setStatus(null)
    },
    confirm,
  }
}

/** 导入 = 覆盖：用选中文件替换本地全部会话与附件。 */
const ImportHistory = ({
  historyImport,
  disabled,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
  disabled: boolean
}) => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)
  const { progress } = historyImport

  return (
    <SettingCell
      className={progress ? styles.importing : undefined}
      label={t('historyImport')}
      description={t('historyImportDescription')}
      status={historyImport.status}
      action={
        <>
          <Button
            variant="outlined"
            size="m"
            className={clsx(styles.cellButton, styles.uploadButton)}
            aria-busy={historyImport.busy}
            aria-label={historyImport.busy ? t('historyImport') : undefined}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {progress ? (
              <IconLoadingOutline16 />
            ) : (
              <>
                <IconUploadOutline14 />
                {t('upload')}
              </>
            )}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                historyImport.select(file)
              }
            }}
          />
          {progress?.total !== undefined && (
            <div className={styles.importProgress}>
              <div
                className={styles.importTrack}
                role="progressbar"
                aria-label={t('historyImport')}
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.processed}
              >
                <span
                  style={{
                    width: `${progress.total ? (progress.processed / progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
              <span>
                {progress.processed} / {progress.total}
              </span>
            </div>
          )}
        </>
      }
    />
  )
}

/** 将全部会话及图片导出为 ZIP 文件并下载 */
const ExportHistory = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslate()
  const empty = useChatStore((state) => state.sessions.length === 0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  const onExport = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const { name, blob } = await exportHistory()
      await saveFile(blob, name)
    } catch (error) {
      setStatus(errorStatus('historyExportFailed', error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCell
      label={t('exportAllLabel')}
      description={t('historyExportDescription')}
      status={status}
      action={
        <Button
          variant="outlined"
          size="m"
          className={styles.cellButton}
          disabled={disabled || busy || empty}
          onClick={() => void onExport()}
        >
          <IconDownloadOutline16 />
          {t('exportAllDownload')}
        </Button>
      }
    />
  )
}

const ExportSessionSetting = () => {
  const [exporting, setExporting] = useState(false)
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  return (
    <>
      <SettingCell
        label="导出当前对话"
        description="勾选轮次导出 Markdown、复制成新对话，或导出含全部分支的对话"
        status={null}
        action={
          <Button
            variant="outlined"
            size="m"
            className={styles.cellButton}
            disabled={!session}
            onClick={() => setExporting(true)}
          >
            导出 / 迁移…
          </Button>
        }
      />
      {session && exporting ? (
        <SessionExportDialog session={session} onClose={() => setExporting(false)} />
      ) : null}
    </>
  )
}

const SETTINGS_BACKUP_PREFIXES = ['chat-demo:', 'dsh-ext:']

const collectSettings = (): Record<string, string> => {
  const data: Record<string, string> = {}
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (!key) {
      continue
    }
    if (key === 'chat-demo:api-key' || key.startsWith('dsh-ext:draft:')) {
      continue
    }
    if (!SETTINGS_BACKUP_PREFIXES.some((prefix) => key.startsWith(prefix))) {
      continue
    }
    const value = localStorage.getItem(key)
    if (value !== null) {
      data[key] = value
    }
  }
  return data
}

/** 设置备份：导出/导入本机的界面与朗读等设置（不含 API key 与对话）。 */
const SettingsBackupSetting = ({ disabled }: { disabled: boolean }) => {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <SettingCell
      label="设置备份（JSON）"
      description="导出/导入本机设置（主题、字号、朗读、余额提醒等；不含 API key 与对话）。只接受这里导出的 JSON；聊天记录 ZIP 请用上方「导入历史对话」。"
      status={null}
      action={
        <>
          <Button
            variant="outlined"
            size="m"
            className={styles.cellButton}
            disabled={disabled}
            onClick={() => {
              void saveFile(
                JSON.stringify(collectSettings(), null, 2),
                'chat-demo-plus-settings.json',
                'application/json'
              )
            }}
          >
            导出设置
          </Button>
          <Button
            variant="outlined"
            size="m"
            className={styles.cellButton}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            导入设置
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={async (event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) {
                return
              }
              try {
                const head = new Uint8Array(await file.slice(0, 4).arrayBuffer())
                const isZip =
                  head.length >= 3 &&
                  head[0] === 0x50 &&
                  head[1] === 0x4b &&
                  (head[2] === 3 || head[2] === 5 || head[2] === 7)
                if (isZip) {
                  showToast(
                    '这是聊天记录 ZIP，不是设置备份。请用上方「导入历史对话」上传；「导入设置」只认设置 JSON。'
                  )
                  return
                }
                const parsed: unknown = JSON.parse(await file.text())
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                  throw new Error('bad settings file')
                }
                let count = 0
                for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
                  if (
                    typeof value !== 'string' ||
                    key === 'chat-demo:api-key' ||
                    key.startsWith('dsh-ext:draft:') ||
                    !SETTINGS_BACKUP_PREFIXES.some((prefix) => key.startsWith(prefix))
                  ) {
                    continue
                  }
                  localStorage.setItem(key, value)
                  count += 1
                }
                if (count === 0) {
                  throw new Error('empty settings file')
                }
                location.reload()
              } catch {
                showToast('设置文件无法识别，请选择由上方「导出设置」生成的 JSON 文件。')
              }
            }}
          />
        </>
      }
    />
  )
}

/** 头像选择（选图 → 裁成小方形；清除恢复默认）。 */
const AvatarPicker = ({
  avatar,
  onPick,
  onClear,
}: {
  avatar: string
  onPick: (file: File) => void
  onClear: () => void
}) => {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      {avatar ? (
        <img
          src={avatar}
          alt=""
          style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover' }}
        />
      ) : null}
      <Button
        variant="outlined"
        size="m"
        className={styles.cellButton}
        onClick={() => inputRef.current?.click()}
      >
        {avatar ? '更换' : '选择图片'}
      </Button>
      {avatar ? (
        <Button variant="outlined" size="m" className={styles.cellButton} onClick={onClear}>
          清除
        </Button>
      ) : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) {
            onPick(file)
          }
        }}
      />
    </div>
  )
}

/** 可选的名字头像：只影响显示，不改系统提示词；都留空时保持原样。 */
const PersonaSetting = () => {
  const persona = usePersona()
  const pickAvatar = (field: 'meAvatar' | 'aiAvatar', file: File) => {
    void avatarFromFile(file)
      .then((url) => persona.setField(field, url))
      .catch(() => window.alert('头像读取失败'))
  }
  return (
    <>
      <SettingCell
        label="名字和头像（可选）"
        description="只改显示：不会改系统提示词，也不影响模型行为；都留空就和原来完全一样。"
        status={null}
        action={null}
      />
      <SettingCell
        label="我的名字"
        status={null}
        action={
          <input
            value={persona.meName}
            aria-label="我的名字"
            placeholder="默认不显示"
            style={{ width: 140 }}
            onChange={(event) => persona.setField('meName', event.target.value)}
          />
        }
      />
      <SettingCell
        label="我的头像"
        status={null}
        action={
          <AvatarPicker
            avatar={persona.meAvatar}
            onPick={(file) => pickAvatar('meAvatar', file)}
            onClear={() => persona.setField('meAvatar', '')}
          />
        }
      />
      <SettingCell
        label="助手名字"
        status={null}
        action={
          <input
            value={persona.aiName}
            aria-label="助手名字"
            placeholder="默认不显示"
            style={{ width: 140 }}
            onChange={(event) => persona.setField('aiName', event.target.value)}
          />
        }
      />
      <SettingCell
        label="助手头像"
        status={null}
        action={
          <AvatarPicker
            avatar={persona.aiAvatar}
            onPick={(file) => pickAvatar('aiAvatar', file)}
            onClear={() => persona.setField('aiAvatar', '')}
          />
        }
      />
    </>
  )
}

/** 上下文压缩设置：默认无感自动，但阈值/保留轮次留空时不会自动压。 */
const CompressionSetting = () => {
  const mode = useCompressSettings((state) => state.mode)
  const threshold = useCompressSettings((state) => state.threshold)
  const keep = useCompressSettings((state) => state.keep)
  const setMode = useCompressSettings((state) => state.setMode)
  const setThreshold = useCompressSettings((state) => state.setThreshold)
  const setKeep = useCompressSettings((state) => state.setKeep)
  return (
    <>
      <SettingCell
        label="压缩上下文"
        description="聊长了把前面的对话压成一张「前情提要」卡（旧消息全部保留在分支树里）。手动入口：分支树面板底部 →「压缩上下文」。提醒线和自动压缩按下一轮可持续上下文（约）算，不含普通搜索的临时网页结果；到自动压缩阈值的 90% 会弹一次提醒（未设阈值或自动压缩未生效时仍按 90%）。"
        status={null}
        action={null}
      />
      <SettingCell
        label="压缩方式"
        description={
          mode === 'auto'
            ? '无感自动：填了阈值和保留轮次后，回答完成时自动压'
            : '自己操作：到分支树底部点「压缩上下文」，自己勾保留哪些轮'
        }
        status={null}
        action={
          <Select
            ariaLabel="压缩方式"
            value={mode}
            options={[
              { value: 'auto', label: '无感自动' },
              { value: 'manual', label: '自己操作' },
            ]}
            onChange={(value) => setMode(value as CompressMode)}
          />
        }
      />
      <SettingCell
        label="自动压缩阈值"
        description="到了这个下一轮可持续上下文百分比（约）就自动压一次（留空 = 不自动压缩）。会在它的 90% 先弹提醒，不会没提示就自动压；留空或自动压缩未生效时，提醒线仍是 90%。"
        status={null}
        action={
          <input
            type="number"
            min={1}
            max={99}
            value={threshold === null ? '' : threshold}
            placeholder="空 = 不自动"
            aria-label="自动压缩阈值"
            style={{ width: 96 }}
            onChange={(event) => {
              const raw = event.target.value
              setThreshold(raw.trim() === '' ? null : Number(raw))
            }}
          />
        }
      />
      <SettingCell
        label="自动压缩保留轮次"
        description="自动压缩时最近 N 轮不压（留空 = 不限制，全部保留，自动压缩不会发生）。手动压缩时默认勾选最近 N 轮。"
        status={null}
        action={
          <input
            type="number"
            min={0}
            max={999}
            value={keep === null ? '' : keep}
            placeholder="空 = 不限制"
            aria-label="自动压缩保留轮次"
            style={{ width: 96 }}
            onChange={(event) => {
              const raw = event.target.value
              setKeep(raw.trim() === '' ? null : Number(raw))
            }}
          />
        }
      />
    </>
  )
}

/** MCP 记忆（Ombre）：提问前自动检索 breath、回答后自动 hold；连不上静默降级。 */
const McpSetting = () => {
  const enabled = useMcpSettings((state) => state.enabled)
  const url = useMcpSettings((state) => state.url)
  const token = useMcpSettings((state) => state.token)
  const autoRetrieve = useMcpSettings((state) => state.autoRetrieve)
  const autoWrite = useMcpSettings((state) => state.autoWrite)
  const setEnabled = useMcpSettings((state) => state.setEnabled)
  const setUrl = useMcpSettings((state) => state.setUrl)
  const setToken = useMcpSettings((state) => state.setToken)
  const setAutoRetrieve = useMcpSettings((state) => state.setAutoRetrieve)
  const setAutoWrite = useMcpSettings((state) => state.setAutoWrite)
  const [testing, setTesting] = useState(false)
  const [status, setStatus] = useState('')
  const inputStyle = {
    width: '100%',
    boxSizing: 'border-box' as const,
    padding: '9px 12px',
    border: '1px solid var(--dsw-alias-border-l2)',
    borderRadius: 10,
    background: 'transparent',
    color: 'inherit',
    fontSize: 14,
    fontFamily: 'inherit',
  }
  const test = async () => {
    setTesting(true)
    setStatus('')
    try {
      const result = await testMcpConnection()
      setStatus(
        `连接成功：${result.server}${result.tools.length ? '；工具：' + result.tools.join('、') : ''}`
      )
    } catch (error) {
      setStatus('连接失败：' + (error instanceof Error ? error.message : '未知错误'))
    } finally {
      setTesting(false)
    }
  }
  return (
    <>
      <SettingCell
        label="MCP 记忆（Ombre）"
        description="接入外部 MCP 记忆库：提问前自动检索、回答后自动写入；连不上会静默跳过，不影响聊天。Ombre 需以 streamable-http 方式运行，地址一般以 /mcp 结尾；可以是同一 WiFi 下 http://电脑IP:8000/mcp，也可以是 https 隧道。"
        status={null}
        action={
          <Select
            ariaLabel="启用 MCP 记忆"
            value={enabled ? 'on' : 'off'}
            options={[
              { value: 'on', label: '开' },
              { value: 'off', label: '关' },
            ]}
            onChange={(value) => setEnabled(value === 'on')}
          />
        }
      />
      {enabled ? (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '2px 0 10px' }}>
            <input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="MCP 地址，例如 https://xxx.trycloudflare.com/mcp"
              aria-label="MCP 地址"
              style={inputStyle}
            />
            <input
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="访问令牌（可选；会作为 Authorization: Bearer 发送）"
              aria-label="MCP 访问令牌"
              style={inputStyle}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Button
                variant="outlined"
                size="m"
                disabled={testing || !url.trim()}
                onClick={() => void test()}
              >
                {testing ? '测试中…' : '测试连接'}
              </Button>
              <span style={{ fontSize: 12, color: '#888', lineHeight: 1.5 }}>
                {status || '填好地址后点测试连接，会列出发现的工具（如 breath / hold / pulse）'}
              </span>
            </div>
          </div>
          <SettingCell
            label="提问时自动检索"
            description="发送前用本轮问题调用 breath，把检索到的记忆附在系统提示词后面"
            status={null}
            action={
              <Select
                ariaLabel="提问时自动检索记忆"
                value={autoRetrieve ? 'on' : 'off'}
                options={[
                  { value: 'on', label: '开' },
                  { value: 'off', label: '关' },
                ]}
                onChange={(value) => setAutoRetrieve(value === 'on')}
              />
            }
          />
          <SettingCell
            label="回答后自动写入"
            description="每轮回答完成后调用 hold 写入 Ombre（会消耗 Ombre 自己的打标模型）"
            status={null}
            action={
              <Select
                ariaLabel="回答后自动写入记忆"
                value={autoWrite ? 'on' : 'off'}
                options={[
                  { value: 'on', label: '开' },
                  { value: 'off', label: '关' },
                ]}
                onChange={(value) => setAutoWrite(value === 'on')}
              />
            }
          />
        </>
      ) : null}
    </>
  )
}

/** 高级：自定义系统提示词。默认官方原句，改后可能影响回答风味，可一键复原。 */
const SystemPromptSetting = () => {
  const t = useTranslate()
  const custom = useSystemPrompt((state) => state.custom)
  const setCustom = useSystemPrompt((state) => state.setCustom)
  const reset = useSystemPrompt((state) => state.reset)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  return (
    <>
      <SettingCell
        label="系统提示词（高级）"
        description={
          custom
            ? '已自定义（代替官方原句，可能影响回答风味；可随时恢复）'
            : '默认官方原句：「' + OFFICIAL_SYSTEM_PROMPT + '」'
        }
        status={null}
        action={
          <Button
            variant="outlined"
            size="m"
            className={styles.cellButton}
            onClick={() => {
              setDraft(custom || OFFICIAL_SYSTEM_PROMPT)
              setOpen(true)
            }}
          >
            编辑
          </Button>
        }
      />
      {open ? (
        <Modal
          title="系统提示词"
          className={styles.importConfirm}
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button
                variant="outlined"
                size="m"
                onClick={() => {
                  reset()
                  setOpen(false)
                }}
              >
                恢复官方原句
              </Button>
              <Button variant="outlined" size="m" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="outlined"
                size="m"
                onClick={() => {
                  setCustom(draft)
                  setOpen(false)
                }}
              >
                保存
              </Button>
            </>
          }
        >
          <div className={styles.importConfirmText}>
            官方 chat-demo 的原句是「{OFFICIAL_SYSTEM_PROMPT}
            」。这里会直接替换它，修改可能影响回答风味（也可能让模型不再按官方风格回答）；留空保存或点「恢复官方原句」即可复原。
          </div>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={6}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              marginTop: 12,
              border: '1px solid #cbd0dd',
              borderRadius: 10,
              padding: 10,
              fontSize: 13,
              lineHeight: 1.6,
              fontFamily: 'inherit',
              background: 'transparent',
              color: 'inherit',
              resize: 'vertical',
            }}
          />
        </Modal>
      ) : null}
    </>
  )
}

/** 把功能介绍生成成一条对话（方便截图/分享），不覆盖现有会话。 */
const ManualSetting = () => (
  <SettingCell
    label="使用说明对话"
    description="内置说明书会随安装 / 升级自动带一条；删了可以在这里重新载入。内容随版本更新，不会覆盖其他对话。"
    status={null}
    action={
      <Button
        variant="outlined"
        size="m"
        className={styles.cellButton}
        onClick={() => {
          void openManualSession().then((id) => {
            if (id) {
              closeSettings()
            }
          })
        }}
      >
        载入说明对话
      </Button>
    }
  />
)

/** 关于：显示应用版本（来自 APK 桥） */
const AboutSetting = () => {
  const [version, setVersion] = useState('')
  const [signer, setSigner] = useState('')
  useEffect(() => {
    try {
      const bridge = (window as unknown as { AndroidUI?: { getVersion?: () => string } }).AndroidUI
      const value = bridge?.getVersion?.()
      setVersion(typeof value === 'string' && value ? value : '网页预览')
    } catch {
      setVersion('网页预览')
    }
    setSigner(readSignerSha256())
  }, [])
  const signerStatus = !signer
    ? '网页预览（APK 内会读取作者签名）'
    : signer === OFFICIAL_SIGNER_SHA256
      ? '校验通过：这是作者签名发布包'
      : '校验不匹配：可能不是作者发布包，可能被二次打包；别花钱买免费包'
  return (
    <>
      <SettingCell
        label="关于"
        description={
          'Chat Demo Plus · v' + (version || '…') + ' · 基于 deepseek-ai/chat-demo 的非官方修改版'
        }
        status={null}
        action={null}
      />
      <SettingCell label="作者签名" description={signerStatus} status={null} action={null} />
      <SettingCell
        label="免费声明"
        description="作者永久免费发布，从未收费。收费卖这个包的是二道贩子，别买。"
        status={null}
        action={null}
      />
    </>
  )
}

const formatBackupTime = (time: number) => {
  const date = new Date(time)
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    date.getFullYear() +
    '-' +
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    ' ' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  )
}

const formatBytes = (bytes: number) => {
  if (bytes < 1024) {
    return bytes + ' B'
  }
  if (bytes < 1024 * 1024) {
    return Math.round(bytes / 1024) + ' KB'
  }
  return (bytes / 1024 / 1024).toFixed(2) + ' MB'
}

/** 本地自动备份：间隔、保留份数、列表、立即备份、导出/恢复/删除 */
const BackupSetting = ({ disabled }: { disabled: boolean }) => {
  const [days, setDays] = useState(() => getBackupDays())
  const [keep, setKeepState] = useState(() => getBackupKeep())
  const [list, setList] = useState<BackupEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const lastAt = getLastBackupAt()
  const refresh = async () => {
    try {
      setList(await listLocalBackups())
    } catch {
      setList([])
    }
  }
  useEffect(() => {
    void refresh()
  }, [])
  return (
    <>
      <SettingCell
        label="自动备份（应用内）"
        description={
          '和「导出所有历史对话」是同一份整库数据，只是自动存进应用自己的备份区 · 每 ' +
          (days > 0 ? days + ' 天' : '（关闭）') +
          ' 备份一次' +
          (lastAt > 0 ? ' · 上次 ' + formatBackupTime(lastAt) : '')
        }
        status={null}
        action={
          <Select
            ariaLabel="自动备份间隔"
            value={String(days)}
            options={[
              { value: '0', label: '关闭' },
              { value: '1', label: '每 1 天' },
              { value: '3', label: '每 3 天' },
              { value: '7', label: '每 7 天' },
            ]}
            onChange={(value) => {
              const next = Number(value)
              setDays(next)
              setBackupDays(next)
            }}
          />
        }
      />
      <SettingCell
        label="备份保留份数"
        description="超过份数时自动删掉最早的备份"
        status={null}
        action={
          <Select
            ariaLabel="备份保留份数"
            value={String(keep)}
            options={[1, 2, 3, 5, 10].map((n) => ({ value: String(n), label: n + ' 份' }))}
            onChange={(value) => {
              const next = Number(value)
              setKeepState(next)
              setBackupKeep(next)
              void pruneBackups(next)
            }}
          />
        }
      />
      <SettingCell
        label="本地备份"
        description={
          list === null
            ? '读取中…'
            : list.length === 0
              ? '还没有备份'
              : '共 ' + list.length + ' 份（整库 ZIP，含图片；可导出或恢复）'
        }
        status={null}
        action={
          <Button
            variant="outlined"
            size="m"
            className={styles.cellButton}
            disabled={disabled || busy}
            onClick={async () => {
              setBusy(true)
              try {
                await maybeAutoBackup(true)
                await refresh()
              } finally {
                setBusy(false)
              }
            }}
          >
            立即备份
          </Button>
        }
      />
      {list && list.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {list.map((entry) => (
            <div
              key={entry.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
                padding: '2px 0',
              }}
            >
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {formatBackupTime(entry.createdAt)} · {formatBytes(entry.blob.size)}
              </span>
              <Button
                size="s"
                variant="outlined"
                disabled={disabled || busy}
                onClick={() => void saveFile(entry.blob, entry.name)}
              >
                导出
              </Button>
              <Button
                size="s"
                variant="outlined"
                disabled={disabled || busy}
                onClick={async () => {
                  if (!window.confirm('用这份备份覆盖当前全部对话？当前未备份的内容会丢失。')) {
                    return
                  }
                  setBusy(true)
                  try {
                    await restoreLocalBackup(entry.id)
                    location.reload()
                  } catch {
                    showToast({ key: 'historyImportFailed', type: 'error' })
                    setBusy(false)
                  }
                }}
              >
                恢复
              </Button>
              <Button
                size="s"
                variant="dangerOutlined"
                disabled={disabled || busy}
                onClick={async () => {
                  if (!window.confirm('删除这份备份？')) {
                    return
                  }
                  await deleteLocalBackup(entry.id)
                  await refresh()
                }}
              >
                删除
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </>
  )
}

/** 危险操作默认收起：需要点「展开」才会出现「删除全部对话」 */
const DangerZone = ({
  historyDelete,
  disabled,
}: {
  historyDelete: ReturnType<typeof useHistoryDelete>
  disabled: boolean
}) => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <SettingCell
        label="危险操作"
        description="删除全部对话等不可恢复的操作（默认收起）"
        status={null}
        action={
          <Button
            variant="outlined"
            size="m"
            className={styles.cellButton}
            disabled={disabled}
            onClick={() => setOpen(true)}
          >
            展开
          </Button>
        }
      />
    )
  }
  return (
    <>
      <SettingCell
        label="危险操作"
        description="点下面的按钮并再次确认才会执行"
        status={null}
        action={
          <Button variant="outlined" size="s" onClick={() => setOpen(false)}>
            收起
          </Button>
        }
      />
      <SettingCell
        label={t('deleteAllSessions')}
        status={null}
        action={
          <Button
            variant="dangerOutlined"
            size="m"
            className={styles.cellButton}
            disabled={disabled}
            onClick={historyDelete.open}
          >
            {t('delete')}
          </Button>
        }
      />
    </>
  )
}
