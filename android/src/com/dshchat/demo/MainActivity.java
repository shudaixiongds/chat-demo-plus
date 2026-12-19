package com.dshchat.demo;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.JavascriptInterface;
import android.webkit.WebViewClient;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final int FILE_CHOOSER = 1001;
    private static final int AUDIO_PERMISSION_REQUEST = 1002;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean voiceInputEnabled = false;
    private PermissionRequest pendingAudioPermissionRequest = null;
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private String pendingTtsText = null;
    private volatile String ttsLastUtteranceId = null;
    private volatile float ttsRate = 1.0f;
    private volatile float ttsPitch = 1.0f;
    private java.io.OutputStream saveStream = null;
    private android.net.Uri saveUri = null;
    private java.io.File saveFileRef = null;
    private String saveFileName = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        // 本地页面是 https://appassets...，局域网 MCP 常是 http://192.168.x.x:8000/mcp；
        // 允许混合内容，否则 WebView 会拦截 http 的 fetch。只用于用户自己配置的 MCP 地址。
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setLoadWithOverviewMode(false);
        settings.setUseWideViewPort(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!HOST.equals(url.getHost())) {
                    return null;
                }
                String path = url.getPath();
                if (path == null || path.isEmpty() || "/".equals(path)) {
                    path = "/index.html";
                }
                String assetPath = path.startsWith("/") ? path.substring(1) : path;
                try {
                    InputStream in = getAssets().open(assetPath);
                    return new WebResourceResponse(mimeOf(assetPath), "utf-8", in);
                } catch (IOException e) {
                    if (assetPath.indexOf('.') < 0) {
                        try {
                            return new WebResourceResponse("text/html", "utf-8",
                                    getAssets().open("index.html"));
                        } catch (IOException ignored) {
                            // fall through to 404
                        }
                    }
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                            null, new ByteArrayInputStream("404".getBytes()));
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (HOST.equals(url.getHost())) {
                    return false;
                }
                String scheme = url.getScheme();
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url));
                    } catch (Exception ignored) {
                        // no browser available
                    }
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        handleAudioPermissionRequest(request);
                    }
                });
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingAudioPermissionRequest == request) {
                    pendingAudioPermissionRequest = null;
                }
            }
        });

        webView.addJavascriptInterface(new TtsBridge(), "AndroidTTS");
        webView.addJavascriptInterface(new UiBridge(), "AndroidUI");
        initTts(null);

        applySystemBars(isSystemDark(), null);
        webView.loadUrl(START_URL);
    }

    private boolean isSystemDark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
    }

    /** 同步状态栏/导航栏颜色和图标明暗；color 为空时使用主题默认背景色。 */
    private void applySystemBars(final boolean dark, final String color) {
        Window window = getWindow();
        if (window == null) {
            return;
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        int barColor;
        try {
            barColor = color != null && !color.isEmpty()
                    ? Color.parseColor(color)
                    : Color.parseColor(dark ? "#151517" : "#FFFFFF");
        } catch (IllegalArgumentException e) {
            barColor = dark ? 0xFF151517 : 0xFFFFFFFF;
        }
        window.setStatusBarColor(barColor);
        window.setNavigationBarColor(barColor);
        View decor = window.getDecorView();
        if (decor == null) {
            return;
        }
        int flags = decor.getSystemUiVisibility();
        if (Build.VERSION.SDK_INT >= 23) {
            if (dark) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            } else {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            }
        }
        if (Build.VERSION.SDK_INT >= 26) {
            if (dark) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            } else {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        }
        decor.setSystemUiVisibility(flags);
    }

    private void notifyWebSystemTheme() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('dsh-system-theme-changed'))", null);
        }
    }

    /** 只给本站页面放行麦克风；语音输入设置关闭时绝不请求/授予。 */
    private void handleAudioPermissionRequest(PermissionRequest request) {
        if (request == null) {
            return;
        }
        if (!voiceInputEnabled) {
            denyPermissionRequest(request);
            return;
        }
        Uri origin = request.getOrigin();
        if (origin == null || !HOST.equals(origin.getHost())) {
            denyPermissionRequest(request);
            return;
        }
        boolean wantsAudio = false;
        String[] resources = request.getResources();
        if (resources != null) {
            for (String resource : resources) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                    wantsAudio = true;
                    break;
                }
            }
        }
        if (!wantsAudio) {
            denyPermissionRequest(request);
            return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED) {
            try {
                request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            } catch (Exception ignored) {
            }
            return;
        }
        if (pendingAudioPermissionRequest != null) {
            denyPermissionRequest(pendingAudioPermissionRequest);
        }
        pendingAudioPermissionRequest = request;
        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},
                AUDIO_PERMISSION_REQUEST);
    }

    private void denyPermissionRequest(PermissionRequest request) {
        try {
            request.deny();
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        boolean dark = (newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        applySystemBars(dark, null);
        notifyWebSystemTheme();
    }

    @Override
    protected void onResume() {
        super.onResume();
        notifyWebSystemTheme();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER) {
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(
                        WebChromeClient.FileChooserParams.parseResult(resultCode, data));
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions,
                                           int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != AUDIO_PERMISSION_REQUEST) {
            return;
        }
        PermissionRequest pending = pendingAudioPermissionRequest;
        pendingAudioPermissionRequest = null;
        if (pending == null) {
            return;
        }
        if (voiceInputEnabled && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            try {
                pending.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            } catch (Exception ignored) {
            }
        } else {
            denyPermissionRequest(pending);
        }
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        // 先让页面关闭最上层的弹窗/面板/抽屉；没关掉才走 WebView 历史或退出。
        webView.evaluateJavascript(
            "(function(){try{return !!(window.__dshHandleBack && window.__dshHandleBack());}catch(e){return false;}})()",
            new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String value) {
                    if ("true".equals(value)) {
                        return;
                    }
                    if (webView != null && webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        MainActivity.this.finish();
                    }
                }
            });
    }

    public class TtsBridge {
        @JavascriptInterface
        public String listEngines() {
            org.json.JSONArray array = new org.json.JSONArray();
            if (tts != null) {
                try {
                    for (TextToSpeech.EngineInfo info : tts.getEngines()) {
                        org.json.JSONObject object = new org.json.JSONObject();
                        object.put("package", info.name);
                        object.put("label", info.label);
                        array.put(object);
                    }
                } catch (Exception ignored) {
                }
            }
            return array.toString();
        }

        @JavascriptInterface
        public void setEngine(final String pkg) {
            if (pkg == null) {
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    initTts(pkg);
                }
            });
        }

        @JavascriptInterface
        public void speak(final String text, final String lang, final float rate,
                          final float pitch) {
            if (text == null) {
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    ttsRate = clampSpeech(rate);
                    ttsPitch = clampSpeech(pitch);
                    speakOnUi(text);
                }
            });
        }

        @JavascriptInterface
        public void stop() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pendingTtsText = null;
                    ttsLastUtteranceId = null;
                    if (tts != null) {
                        try {
                            tts.stop();
                        } catch (Exception ignored) {
                        }
                    }
                }
            });
        }
    }

    private void initTts(String enginePackage) {
        ttsReady = false;
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ignored) {
            }
            try {
                tts.shutdown();
            } catch (Exception ignored) {
            }
            tts = null;
        }
        TextToSpeech.OnInitListener listener = new TextToSpeech.OnInitListener() {
            @Override
            public void onInit(int status) {
                onTtsInit(status);
            }
        };
        if (enginePackage != null && !enginePackage.isEmpty()) {
            tts = new TextToSpeech(this, listener, enginePackage);
        } else {
            tts = new TextToSpeech(this, listener);
        }
    }

    private void onTtsInit(int status) {
        if (status != TextToSpeech.SUCCESS || tts == null) {
            return;
        }
        int result = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
        if (result == TextToSpeech.LANG_MISSING_DATA
                || result == TextToSpeech.LANG_NOT_SUPPORTED) {
            result = tts.setLanguage(Locale.CHINA);
            if (result == TextToSpeech.LANG_MISSING_DATA
                    || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.getDefault());
            }
        }
        try {
            tts.setSpeechRate(ttsRate);
            tts.setPitch(ttsPitch);
        } catch (Exception ignored) {
        }
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
            }

            @Override
            public void onDone(String utteranceId) {
                if (utteranceId != null && utteranceId.equals(ttsLastUtteranceId)) {
                    notifyTtsDone();
                }
            }

            @Override
            public void onError(String utteranceId) {
                if (utteranceId != null && utteranceId.equals(ttsLastUtteranceId)) {
                    notifyTtsError();
                }
            }
        });
        ttsReady = true;
        if (pendingTtsText != null) {
            final String queued = pendingTtsText;
            pendingTtsText = null;
            speakOnUi(queued);
        }
    }

    private static float clampSpeech(float value) {
        if (Float.isNaN(value) || value <= 0f) {
            return 1.0f;
        }
        return Math.max(0.5f, Math.min(2.0f, value));
    }

    private void speakOnUi(String text) {
        if (text == null) {
            return;
        }
        if (tts == null || !ttsReady) {
            pendingTtsText = text;
            return;
        }
        String normalized = text.trim();
        if (normalized.isEmpty()) {
            return;
        }
        try {
            tts.setSpeechRate(ttsRate);
            tts.setPitch(ttsPitch);
        } catch (Exception ignored) {
        }
        try {
            tts.stop();
        } catch (Exception ignored) {
        }
        ttsLastUtteranceId = null;
        // 安卓系统 TTS 单次只接受约 4000 字以内，超长会被直接拒绝；
        // 所以按换行/中文标点切成小段，用 QUEUE_ADD 排队连着读。
        final int max = 300;
        int offset = 0;
        int index = 0;
        boolean first = true;
        while (offset < normalized.length()) {
            int end = Math.min(normalized.length(), offset + max);
            if (end < normalized.length()) {
                int cut = normalized.lastIndexOf('\n', end - 1);
                if (cut <= offset) {
                    cut = normalized.lastIndexOf('。', end - 1);
                }
                if (cut <= offset) {
                    cut = normalized.lastIndexOf('，', end - 1);
                }
                if (cut <= offset) {
                    cut = normalized.lastIndexOf(' ', end - 1);
                }
                if (cut > offset) {
                    end = cut + 1;
                }
            }
            String chunk = normalized.substring(offset, end).trim();
            offset = end;
            if (chunk.isEmpty()) {
                continue;
            }
            String id = "dsh-tts-" + System.nanoTime() + "-" + index;
            index++;
            try {
                int result = tts.speak(chunk,
                        first ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, id);
                if (result == TextToSpeech.SUCCESS) {
                    ttsLastUtteranceId = id;
                    first = false;
                }
            } catch (Exception ignored) {
            }
        }
        if (ttsLastUtteranceId == null) {
            notifyTtsError();
        }
    }

    public class UiBridge {
        @JavascriptInterface
        public void setVoiceInputEnabled(final boolean enabled) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    voiceInputEnabled = enabled;
                    if (!enabled && pendingAudioPermissionRequest != null) {
                        denyPermissionRequest(pendingAudioPermissionRequest);
                        pendingAudioPermissionRequest = null;
                    }
                }
            });
        }

        @JavascriptInterface
        public String getSystemTheme() {
            return isSystemDark() ? "dark" : "light";
        }

        @JavascriptInterface
        public void setSystemBars(final String theme, final String color) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    applySystemBars("dark".equals(theme), color);
                }
            });
        }

        @JavascriptInterface
        public void setTextZoom(final int percent) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (webView != null) {
                        int clamped = Math.max(50, Math.min(200, percent));
                        webView.getSettings().setTextZoom(clamped);
                    }
                }
            });
        }

        @JavascriptInterface
        public String getVersion() {
            try {
                android.content.pm.PackageInfo info = getPackageManager()
                        .getPackageInfo(getPackageName(), 0);
                return info.versionName != null ? info.versionName : "";
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public String getSignerSha256() {
            try {
                PackageInfo info = getPackageManager()
                        .getPackageInfo(getPackageName(), PackageManager.GET_SIGNATURES);
                Signature[] signatures = info.signatures;
                if (signatures == null || signatures.length == 0) {
                    return "";
                }
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                byte[] hash = digest.digest(signatures[0].toByteArray());
                StringBuilder hex = new StringBuilder(hash.length * 2);
                for (byte value : hash) {
                    hex.append(String.format("%02x", value & 0xff));
                }
                return hex.toString();
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean copyText(final String text) {
            if (text == null) {
                return false;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        ClipboardManager manager =
                                (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                        if (manager != null) {
                            manager.setPrimaryClip(ClipData.newPlainText("chat-demo-text", text));
                        }
                    } catch (Exception ignored) {
                    }
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean shareText(final String text) {
            if (text == null || text.isEmpty()) {
                return false;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent send = new Intent(Intent.ACTION_SEND);
                        send.setType("text/plain");
                        send.putExtra(Intent.EXTRA_TEXT, text);
                        startActivity(Intent.createChooser(send, "分享文本"));
                    } catch (Exception e) {
                        try {
                            ClipboardManager manager =
                                    (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                            if (manager != null) {
                                manager.setPrimaryClip(
                                        ClipData.newPlainText("chat-demo-text", text));
                            }
                        } catch (Exception ignored) {
                        }
                        android.widget.Toast.makeText(
                                MainActivity.this,
                                "没有可用的分享目标，已复制文本",
                                android.widget.Toast.LENGTH_SHORT).show();
                    }
                }
            });
            return true;
        }

        @JavascriptInterface
        public void beginFile(final String name, final String mime) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    beginFileOnUi(name, mime);
                }
            });
        }

        @JavascriptInterface
        public void writeChunk(final String base64) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    writeChunkOnUi(base64);
                }
            });
        }

        @JavascriptInterface
        public void endFile() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    endFileOnUi();
                }
            });
        }

        @JavascriptInterface
        public void abortFile() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    abortFileOnUi();
                }
            });
        }
    }

    private void closeSaveStream() {
        if (saveStream != null) {
            try {
                saveStream.close();
            } catch (Exception ignored) {
            }
            saveStream = null;
        }
    }

    private void beginFileOnUi(String name, String mime) {
        closeSaveStream();
        saveUri = null;
        saveFileRef = null;
        saveFileName = null;
        try {
            String safeName = (name != null ? name : "export")
                    .replaceAll("[\\\\/:*?\"<>|]", "_");
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                android.content.ContentValues values = new android.content.ContentValues();
                values.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                values.put(android.provider.MediaStore.MediaColumns.MIME_TYPE,
                        mime != null ? mime : "application/octet-stream");
                values.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH,
                        android.os.Environment.DIRECTORY_DOWNLOADS);
                android.net.Uri uri = getContentResolver().insert(
                        android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    throw new Exception("insert failed");
                }
                java.io.OutputStream out = getContentResolver().openOutputStream(uri);
                if (out == null) {
                    throw new Exception("open failed");
                }
                saveUri = uri;
                saveStream = out;
            } else {
                java.io.File dir = getExternalFilesDir(
                        android.os.Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) {
                    dir = getFilesDir();
                }
                if (!dir.exists()) {
                    dir.mkdirs();
                }
                java.io.File file = new java.io.File(dir, safeName);
                saveFileRef = file;
                saveStream = new java.io.FileOutputStream(file);
            }
            saveFileName = safeName;
        } catch (Exception e) {
            closeSaveStream();
            saveUri = null;
            saveFileRef = null;
            saveFileName = null;
            android.widget.Toast.makeText(MainActivity.this, "保存失败",
                    android.widget.Toast.LENGTH_SHORT).show();
        }
    }

    private void writeChunkOnUi(String base64) {
        if (saveStream == null || base64 == null) {
            return;
        }
        try {
            byte[] data = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
            saveStream.write(data);
        } catch (Exception e) {
            closeSaveStream();
        }
    }

    private void endFileOnUi() {
        boolean ok = saveStream != null;
        closeSaveStream();
        if (ok && saveFileName != null) {
            String where = saveUri != null
                    ? "下载/" + saveFileName
                    : (saveFileRef != null ? saveFileRef.getAbsolutePath() : saveFileName);
            android.widget.Toast.makeText(MainActivity.this, "已保存到 " + where,
                    android.widget.Toast.LENGTH_SHORT).show();
        } else {
            android.widget.Toast.makeText(MainActivity.this, "保存失败",
                    android.widget.Toast.LENGTH_SHORT).show();
        }
        saveUri = null;
        saveFileRef = null;
        saveFileName = null;
    }

    private void abortFileOnUi() {
        closeSaveStream();
        try {
            if (saveUri != null) {
                getContentResolver().delete(saveUri, null, null);
            } else if (saveFileRef != null) {
                saveFileRef.delete();
            }
        } catch (Exception ignored) {
        }
        saveUri = null;
        saveFileRef = null;
        saveFileName = null;
    }

    private void notifyTtsDone() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(
                            "window.__dsAndroidTtsDone && window.__dsAndroidTtsDone()", null);
                }
            }
        });
    }

    private void notifyTtsError() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(
                            "window.__dsAndroidTtsError && window.__dsAndroidTtsError()", null);
                }
            }
        });
    }

    @Override
    protected void onDestroy() {
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ignored) {
            }
            try {
                tts.shutdown();
            } catch (Exception ignored) {
            }
            tts = null;
        }
        ttsReady = false;
        pendingTtsText = null;
        ttsLastUtteranceId = null;
        closeSaveStream();
        super.onDestroy();
    }

    private static String mimeOf(String p) {
        String q = p.toLowerCase(Locale.ROOT);
        if (q.endsWith(".html") || q.endsWith(".htm")) return "text/html";
        if (q.endsWith(".js") || q.endsWith(".mjs")) return "text/javascript";
        if (q.endsWith(".css")) return "text/css";
        if (q.endsWith(".json")) return "application/json";
        if (q.endsWith(".svg")) return "image/svg+xml";
        if (q.endsWith(".png")) return "image/png";
        if (q.endsWith(".jpg") || q.endsWith(".jpeg")) return "image/jpeg";
        if (q.endsWith(".webp")) return "image/webp";
        if (q.endsWith(".gif")) return "image/gif";
        if (q.endsWith(".ico")) return "image/x-icon";
        if (q.endsWith(".woff")) return "font/woff";
        if (q.endsWith(".woff2")) return "font/woff2";
        if (q.endsWith(".ttf")) return "font/ttf";
        if (q.endsWith(".wasm")) return "application/wasm";
        if (q.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }
}
