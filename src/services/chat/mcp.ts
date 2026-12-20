import { create } from 'zustand'
import type { McpInjection } from './types.js'

const ENABLED_KEY = 'dsh-ext:mcp-enabled'
const URL_KEY = 'dsh-ext:mcp-url'
const TOKEN_KEY = 'dsh-ext:mcp-token'
const RETRIEVE_KEY = 'dsh-ext:mcp-auto-retrieve'
const WRITE_KEY = 'dsh-ext:mcp-auto-write'

const readBool = (key: string, fallback: boolean) => {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : raw === '1'
  } catch {
    return fallback
  }
}

const readString = (key: string) => {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* ignore */
  }
}

type McpSettingsState = {
  enabled: boolean
  url: string
  token: string
  /** 每次提问前自动调 breath 检索记忆 */
  autoRetrieve: boolean
  /** 每次回答完成后自动调 hold 写入记忆 */
  autoWrite: boolean
  setEnabled: (value: boolean) => void
  setUrl: (value: string) => void
  setToken: (value: string) => void
  setAutoRetrieve: (value: boolean) => void
  setAutoWrite: (value: boolean) => void
}

export const useMcpSettings = create<McpSettingsState>((set) => ({
  enabled: readBool(ENABLED_KEY, false),
  url: readString(URL_KEY),
  token: readString(TOKEN_KEY),
  autoRetrieve: readBool(RETRIEVE_KEY, true),
  autoWrite: readBool(WRITE_KEY, true),
  setEnabled: (value) => {
    write(ENABLED_KEY, value ? '1' : '0')
    set({ enabled: value })
  },
  setUrl: (value) => {
    write(URL_KEY, value)
    set({ url: value })
  },
  setToken: (value) => {
    write(TOKEN_KEY, value)
    set({ token: value })
  },
  setAutoRetrieve: (value) => {
    write(RETRIEVE_KEY, value ? '1' : '0')
    set({ autoRetrieve: value })
  },
  setAutoWrite: (value) => {
    write(WRITE_KEY, value ? '1' : '0')
    set({ autoWrite: value })
  },
}))

type JsonRpcError = { code?: number; message?: string }
type JsonRpcResponse = {
  jsonrpc?: string
  id?: number | string | null
  result?: unknown
  error?: JsonRpcError
}

type McpSession = {
  key: string
  sessionId: string | null
  protocolVersion: string
  serverName: string
}

let requestId = 1
let session: McpSession | null = null
let initializing: Promise<McpSession> | null = null
let initializingKey = ''

const nextId = () => {
  requestId += 1
  return requestId
}

const connectionKey = (url: string, token: string) => `${url.trim()}\n${token.trim()}`

const buildHeaders = (active: McpSession | null, token: string): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  }
  if (active?.sessionId) {
    headers['Mcp-Session-Id'] = active.sessionId
  }
  if (active?.protocolVersion) {
    headers['MCP-Protocol-Version'] = active.protocolVersion
  }
  const trimmed = token.trim()
  if (trimmed) {
    headers.Authorization = `Bearer ${trimmed}`
  }
  return headers
}

const parseRpcBody = async (
  response: Response,
  id: number | null
): Promise<{ message: JsonRpcResponse | null; sessionId: string | null }> => {
  const sessionId = response.headers.get('mcp-session-id')
  if (response.status === 202 || response.status === 204) {
    return { message: null, sessionId }
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('text/event-stream')) {
    const text = await response.text()
    let fallback: JsonRpcResponse | null = null
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith('data:')) {
        continue
      }
      const data = line.slice(5).trim()
      if (!data || data === '[DONE]') {
        continue
      }
      try {
        const parsed = JSON.parse(data) as JsonRpcResponse | JsonRpcResponse[]
        const list = Array.isArray(parsed) ? parsed : [parsed]
        for (const item of list) {
          if (id !== null && item.id === id) {
            return { message: item, sessionId }
          }
          fallback = item
        }
      } catch {
        /* 忽略解析不了的 SSE 行 */
      }
    }
    return { message: fallback, sessionId }
  }
  const text = await response.text()
  if (!text.trim()) {
    return { message: null, sessionId }
  }
  const parsed = JSON.parse(text) as JsonRpcResponse | JsonRpcResponse[]
  const list = Array.isArray(parsed) ? parsed : [parsed]
  const message = id === null ? list[0] : (list.find((item) => item.id === id) ?? list[0])
  return { message: message ?? null, sessionId }
}

const postRpc = async (
  body: unknown,
  id: number | null,
  timeoutMs = 8000
): Promise<{ message: JsonRpcResponse | null; sessionId: string | null }> => {
  const { url, token } = useMcpSettings.getState()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let response: Response
    try {
      response = await fetch(url.trim(), {
        method: 'POST',
        headers: buildHeaders(session, token),
        body: JSON.stringify(body),
        signal: controller.signal,
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new Error('MCP 请求超时')
      }
      throw new Error('MCP 连接失败（网络不通或被跨域拦截）')
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      if (response.status === 401 || response.status === 403) {
        throw new Error(`MCP 鉴权失败（${response.status}）`)
      }
      if (response.status === 404) {
        throw new Error('MCP 地址或会话不存在（404），请检查地址是否以 /mcp 结尾')
      }
      throw new Error(
        `MCP 请求失败（${response.status}）${detail ? ': ' + detail.slice(0, 120) : ''}`
      )
    }
    return await parseRpcBody(response, id)
  } finally {
    clearTimeout(timer)
  }
}

const initialize = async (): Promise<McpSession> => {
  const { url, token } = useMcpSettings.getState()
  const cleanUrl = url.trim()
  if (!cleanUrl) {
    throw new Error('未配置 MCP 地址')
  }
  const key = connectionKey(cleanUrl, token)
  if (session?.key !== key) {
    session = null
  }
  const protocolVersion = '2025-03-26'
  const id = nextId()
  const { message, sessionId } = await postRpc(
    {
      jsonrpc: '2.0',
      id,
      method: 'initialize',
      params: {
        protocolVersion,
        capabilities: {},
        clientInfo: { name: 'ChatDemoPlus', version: '4.5' },
      },
    },
    id,
    6000
  )
  if (!message) {
    throw new Error('MCP 初始化没有返回结果')
  }
  if (message.error) {
    throw new Error(message.error.message || 'MCP 初始化失败')
  }
  const result = (message.result ?? {}) as {
    protocolVersion?: string
    serverInfo?: { name?: string }
  }
  session = {
    key,
    sessionId,
    protocolVersion: result.protocolVersion ?? protocolVersion,
    serverName: result.serverInfo?.name ?? 'MCP 服务',
  }
  // 初始化完成通知（没有 id，服务器通常回 202）
  await postRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, null, 4000).catch(
    () => undefined
  )
  return session
}

const ensureSession = async (): Promise<McpSession> => {
  const { url, token } = useMcpSettings.getState()
  if (!url.trim()) {
    throw new Error('未配置 MCP 地址')
  }
  const key = connectionKey(url, token)
  if (session?.key === key) {
    return session
  }
  if (initializing && initializingKey === key) {
    return initializing
  }
  initializingKey = key
  initializing = initialize().finally(() => {
    initializing = null
    initializingKey = ''
  })
  return initializing
}

const rpc = async (method: string, params: Record<string, unknown>, timeoutMs = 8000) => {
  const { url } = useMcpSettings.getState()
  if (!url.trim()) {
    throw new Error('未配置 MCP 地址')
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await ensureSession()
    const id = nextId()
    try {
      const { message, sessionId } = await postRpc(
        { jsonrpc: '2.0', id, method, params },
        id,
        timeoutMs
      )
      if (session && sessionId) {
        session.sessionId = sessionId
      }
      if (!message) {
        throw new Error('MCP 没有返回结果')
      }
      if (message.error) {
        throw new Error(message.error.message || 'MCP 调用失败')
      }
      return message.result
    } catch (error) {
      const text = error instanceof Error ? error.message : ''
      if (attempt === 0 && /(404|session|会话)/i.test(text)) {
        session = null
        continue
      }
      throw error
    }
  }
  throw new Error('MCP 调用失败')
}

const callTool = async (
  name: string,
  args: Record<string, unknown>,
  timeoutMs = 9000
): Promise<{ text: string; isError: boolean }> => {
  const result = (await rpc('tools/call', { name, arguments: args }, timeoutMs)) as
    | { content?: { type?: string; text?: string }[]; isError?: boolean }
    | undefined
  const text = (result?.content ?? [])
    .filter((item) => item?.type === 'text' && typeof item.text === 'string')
    .map((item) => item.text)
    .join('\n')
    .trim()
  return { text, isError: Boolean(result?.isError) }
}

export type McpTestResult = { tools: string[]; server: string }

/** 设置页「测试连接」：重新初始化 + tools/list，返回发现的工具名。 */
export const testMcpConnection = async (): Promise<McpTestResult> => {
  const { url } = useMcpSettings.getState()
  if (!url.trim()) {
    throw new Error('先填 MCP 地址')
  }
  session = null
  const active = await ensureSession()
  const result = (await rpc('tools/list', {}, 8000)) as { tools?: { name?: string }[] } | undefined
  const tools = (result?.tools ?? [])
    .map((tool) => tool.name)
    .filter((name): name is string => Boolean(name))
  return { tools, server: active.serverName }
}

/** MCP 服务名 → 回答底下显示的小标签。Ombre 固定 ob；其他服务取名字里最前一段。 */
export const mcpShortName = (serverName?: string): string => {
  const name = (serverName ?? '').trim()
  if (/ombre/i.test(name)) {
    return 'ob'
  }
  const cleaned = name
    .replace(/\bmcp\b/gi, '')
    .replace(/\bserver\b/gi, '')
    .trim()
  const first = cleaned.split(/[\s_-]+/).filter(Boolean)[0]
  return (first ?? 'mcp').slice(0, 8)
}

const countMemoryBlocks = (text: string): number =>
  text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean).length

export type McpRetrieveResult = {
  /** 这次请求是否真的触发了 MCP 检索（关闭/未配置/关掉自动检索时为 false）。 */
  triggered: boolean
  text: string
  injection?: McpInjection
}

/** 提问前检索记忆：调用 Ombre 的 breath；失败不影响聊天，但把结果结构化留给回答标注。 */
export const retrieveMemories = async (query: string): Promise<McpRetrieveResult> => {
  const settings = useMcpSettings.getState()
  if (!settings.enabled || !settings.url.trim() || !settings.autoRetrieve) {
    return { triggered: false, text: '' }
  }
  const at = Date.now()
  const knownName = session?.serverName
  const fallbackName = knownName
  try {
    const args: Record<string, unknown> = { max_results: 3 }
    const trimmed = query.trim()
    if (trimmed) {
      args.query = trimmed.slice(0, 500)
    }
    const { text, isError } = await callTool('breath', args, 8000)
    const serverName = session?.serverName ?? fallbackName
    const base = {
      shortName: mcpShortName(serverName),
      ...(serverName ? { serverName } : {}),
      at,
    }
    if (isError) {
      return {
        triggered: true,
        text: '',
        injection: {
          ...base,
          status: 'failed',
          error: text.slice(0, 200) || 'MCP 工具返回错误',
        },
      }
    }
    if (!text || /未找到|没有找到|没有相关|暂无/.test(text)) {
      return {
        triggered: true,
        text: '',
        injection: { ...base, status: 'empty', count: 0 },
      }
    }
    return {
      triggered: true,
      text,
      injection: {
        ...base,
        status: 'injected',
        count: countMemoryBlocks(text),
        text,
      },
    }
  } catch (error) {
    const serverName = session?.serverName ?? fallbackName
    const message = error instanceof Error ? error.message : 'MCP 检索失败'
    return {
      triggered: true,
      text: '',
      injection: {
        shortName: mcpShortName(serverName),
        ...(serverName ? { serverName } : {}),
        status: 'failed',
        error: message.slice(0, 200),
        at,
      },
    }
  }
}

/** 回答完成后写入记忆：调用 hold；后台静默失败，不影响聊天。 */
export const rememberRound = async (question: string, answer: string): Promise<void> => {
  const settings = useMcpSettings.getState()
  if (!settings.enabled || !settings.url.trim() || !settings.autoWrite) {
    return
  }
  const answerText = answer.trim()
  if (!answerText) {
    return
  }
  const questionText = question.trim()
  const content = `【聊天记录】用户：${questionText}\n\n助手：${answerText}`.slice(0, 6000)
  try {
    await callTool('hold', { content, tags: 'chat-demo-plus', importance: 5 }, 15000)
  } catch {
    /* 静默降级 */
  }
}
