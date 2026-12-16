import { create } from 'zustand'

/** 名字 / 头像只用于显示，不改系统提示词，也不影响模型行为；留空即保持原样。 */
export type Persona = {
  meName: string
  meAvatar: string
  aiName: string
  aiAvatar: string
}

const PERSONA_KEY = 'dsh-ext:persona-v1'

const emptyPersona = (): Persona => ({ meName: '', meAvatar: '', aiName: '', aiAvatar: '' })

const readPersona = (): Persona => {
  try {
    const raw = localStorage.getItem(PERSONA_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Persona>
      return {
        meName: typeof parsed.meName === 'string' ? parsed.meName : '',
        meAvatar: typeof parsed.meAvatar === 'string' ? parsed.meAvatar : '',
        aiName: typeof parsed.aiName === 'string' ? parsed.aiName : '',
        aiAvatar: typeof parsed.aiAvatar === 'string' ? parsed.aiAvatar : '',
      }
    }
  } catch {
    /* ignore */
  }
  return emptyPersona()
}

const persistPersona = (persona: Persona) => {
  try {
    localStorage.setItem(PERSONA_KEY, JSON.stringify(persona))
  } catch {
    /* ignore */
  }
}

type PersonaState = Persona & {
  setField: (key: keyof Persona, value: string) => void
}

export const usePersona = create<PersonaState>((set, get) => ({
  ...readPersona(),
  setField: (key, value) =>
    set(() => {
      const current = get()
      const next: Persona = {
        meName: current.meName,
        meAvatar: current.meAvatar,
        aiName: current.aiName,
        aiAvatar: current.aiAvatar,
      }
      next[key] = value
      persistPersona(next)
      return next
    }),
}))

/** 把用户选的图片裁成方形小头像（96px PNG data URL），避免 localStorage 过大。 */
export const avatarFromFile = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      try {
        const size = 96
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          throw new Error('no 2d context')
        }
        const side = Math.min(image.width, image.height)
        const sx = (image.width - side) / 2
        const sy = (image.height - side) / 2
        ctx.drawImage(image, sx, sy, side, side, 0, 0, size, size)
        resolve(canvas.toDataURL('image/png'))
      } catch (error) {
        reject(error instanceof Error ? error : new Error('avatar failed'))
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('image load failed'))
    }
    image.src = url
  })
