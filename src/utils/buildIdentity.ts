/** 作者发布 APK 的签名证书 SHA-256（与 README 的签名指纹一致）。 */
export const OFFICIAL_SIGNER_SHA256 =
  'd27b8b4e3f941253e4d77a233ffbea2e5a4a1d6ca997233ed9b3524b75036a5c'

type AndroidIdentityBridge = {
  getSignerSha256?: () => string
  getVersion?: () => string
}

export const readSignerSha256 = (): string => {
  try {
    const bridge = (window as unknown as { AndroidUI?: AndroidIdentityBridge }).AndroidUI
    return (bridge?.getSignerSha256?.() ?? '').trim().toLowerCase()
  } catch {
    return ''
  }
}
