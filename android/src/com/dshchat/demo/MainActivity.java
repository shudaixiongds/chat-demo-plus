package com.dshchat.demo;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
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
import java.util.Locale;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final int FILE_CHOOSER = 1001;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private String pendingTtsText = null;
    private volatile String ttsLastUtteranceId = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setLoadWithOverviewMode(false);
        settings.setUseWideViewPort(false);

        WebView.setWebContentsDebuggingEnabled(true);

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
        });

        webView.addJavascriptInterface(new TtsBridge(), "AndroidTTS");
        webView.addJavascriptInterface(new UiBridge(), "AndroidUI");
        tts = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
            @Override
            public void onInit(int status) {
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    int result = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                    if (result == TextToSpeech.LANG_MISSING_DATA
                            || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                        result = tts.setLanguage(Locale.CHINA);
                        if (result == TextToSpeech.LANG_MISSING_DATA
                                || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                            tts.setLanguage(Locale.getDefault());
                        }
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
            }
        });

        webView.loadUrl(START_URL);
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
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    public class TtsBridge {
        @JavascriptInterface
        public void speak(final String text, final String lang) {
            if (text == null) {
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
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
