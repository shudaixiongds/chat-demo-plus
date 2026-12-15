# Chat Demo Plus - Android APK 构建脚本（Windows / PowerShell）
#
# 用法（先在仓库根目录构建好 dist/）：
#   $env:ANDROID_HOME = "C:\Users\you\AppData\Local\Android\Sdk"
#   $env:JAVA_HOME = "C:\Program Files\Microsoft\jdk-21..."
#   .\build.ps1 -Keystore ..\my-release.jks -KeyAlias chatdemo -KeystorePass <密码>
#
# 不传 -Keystore 时只生成未签名的 aligned.apk，需要自己用 apksigner 签名。

param(
  [string]$Keystore = "",
  [string]$KeyAlias = "chatdemo",
  [string]$KeystorePass = $env:KEYSTORE_PASS,
  [string]$BuildToolsVersion = "35.0.0",
  [string]$Platform = "android-35",
  [string]$WebDist = "",
  [string]$Out = ""
)

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
if (-not $WebDist) { $WebDist = Join-Path $root "dist" }
if (-not $Out) { $Out = Join-Path (Join-Path $root "release") "chat-demo-plus.apk" }
if (-not $env:ANDROID_HOME) { throw "请先设置 ANDROID_HOME" }
if (-not $env:JAVA_HOME) { throw "请先设置 JAVA_HOME" }
$bt = Join-Path (Join-Path $env:ANDROID_HOME "build-tools") $BuildToolsVersion
$aapt2 = Join-Path $bt "aapt2.exe"
$zipalign = Join-Path $bt "zipalign.exe"
$apksigner = Join-Path $bt "apksigner.bat"
$d8 = Join-Path $bt "d8.bat"
$androidJar = Join-Path (Join-Path $env:ANDROID_HOME "platforms") (Join-Path $Platform "android.jar")
$javac = Join-Path $env:JAVA_HOME "bin\javac.exe"
if (-not (Test-Path $WebDist)) { throw "找不到网页构建产物：$WebDist（先在仓库根目录构建网页端）" }
Set-Location $here

if (Test-Path "assets") { Remove-Item "assets" -Recurse -Force }
Copy-Item $WebDist "assets" -Recurse
& $aapt2 compile --dir "res" -o "res.zip"
& $aapt2 link -o "base-unaligned.apk" -I $androidJar --manifest "AndroidManifest.xml" -A "assets" -R "res.zip" --java "gen" --auto-add-overlay
if (Test-Path "classes") { Remove-Item "classes" -Recurse -Force }
New-Item -ItemType Directory "classes" | Out-Null
& $javac -encoding UTF-8 -source 8 -target 8 -classpath $androidJar -d "classes" "src\com\dshchat\demo\MainActivity.java" "gen\com\dshchat\demo\R.java"
if (Test-Path "dex") { Remove-Item "dex" -Recurse -Force }
New-Item -ItemType Directory "dex" | Out-Null
$classFiles = Get-ChildItem "classes" -Recurse -Filter *.class | ForEach-Object { $_.FullName }
& $d8 --lib $androidJar --output "dex" $classFiles
python "package_apk.py"
& $zipalign -f 4 "base.apk" "aligned.apk"

New-Item -ItemType Directory -Force (Split-Path -Parent $Out) | Out-Null
if ($Keystore) {
  $signArgs = @("sign", "--ks", $Keystore, "--ks-key-alias", $KeyAlias, "--out", $Out, "aligned.apk")
  if ($KeystorePass) {
    $signArgs = @("sign", "--ks", $Keystore, "--ks-key-alias", $KeyAlias, "--ks-pass", "pass:$KeystorePass", "--key-pass", "pass:$KeystorePass", "--out", $Out, "aligned.apk")
  }
  & $apksigner @signArgs
  Write-Host "已签名输出：$Out"
} else {
  Copy-Item "aligned.apk" $Out -Force
  Write-Warning "未提供 -Keystore，已输出未签名 APK：$Out（需要自行用 apksigner 签名）"
}
