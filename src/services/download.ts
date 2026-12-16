type AndroidUiBridge = {
  beginFile?: (name: string, mime: string) => void
  writeChunk?: (base64: string) => void
  endFile?: () => void
  abortFile?: () => void
}

const getBridge = (): AndroidUiBridge | undefined => {
  if (typeof window === 'undefined') {
    return undefined
  }
  const bridge = (window as unknown as { AndroidUI?: AndroidUiBridge }).AndroidUI
  return bridge &&
    typeof bridge.beginFile === 'function' &&
    typeof bridge.writeChunk === 'function' &&
    typeof bridge.endFile === 'function'
    ? bridge
    : undefined
}

const readChunkBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      const index = result.indexOf(',')
      resolve(index >= 0 ? result.slice(index + 1) : '')
    }
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    reader.readAsDataURL(blob)
  })

const CHUNK_SIZE = 256 * 1024

/**
 * 保存文件：APK 里通过 AndroidUI 的 beginFile / writeChunk / endFile 分块写入系统「下载」目录。
 * 分块是为了避免整份内容一次性转 base64 造成 Java 端 OOM（大 JSON / 含图片的 ZIP）。
 * 浏览器里回退到 <a download>。
 */
export const saveFile = async (
  content: string | Blob,
  name: string,
  mime = 'text/plain'
): Promise<void> => {
  const blob = typeof content === 'string' ? new Blob([content], { type: mime }) : content
  const bridge = getBridge()
  if (bridge) {
    // 注意必须带着 AndroidUI 这个接收者调用桥方法，不能把方法摘出来单独调。
    bridge.beginFile!(name, blob.type || mime)
    try {
      for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
        const base64 = await readChunkBase64(blob.slice(offset, offset + CHUNK_SIZE))
        bridge.writeChunk!(base64)
      }
      if (blob.size === 0) {
        bridge.writeChunk!('')
      }
      bridge.endFile!()
      return
    } catch (error) {
      try {
        bridge.abortFile!()
      } catch {
        /* ignore */
      }
      throw error
    }
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
