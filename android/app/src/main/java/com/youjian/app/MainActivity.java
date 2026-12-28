package com.youjian.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ResultReceiver;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.GeolocationPermissions;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.webkit.ScriptHandler;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public final class MainActivity extends Activity implements NativeEvents.Listener {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String ENTRY = ORIGIN + "/assets/www/index.html";
    private static final String CHANNEL_OBJECT = "__YoujianNativeChannel";
    private static final int REQUEST_LOCATION = 1101, REQUEST_NOTIFICATIONS = 1102,
            REQUEST_BACKGROUND = 1103, REQUEST_GEO = 1104, REQUEST_FILE = 1105;
    private static final String CSP = "default-src 'self' https: data: blob:; " +
            "script-src 'self' https://unpkg.com https://webapi.amap.com 'unsafe-inline' blob:; style-src 'self' https: 'unsafe-inline'; " +
            "img-src 'self' https: data: blob:; connect-src 'self' https:; font-src 'self' https: data:; " +
            "media-src 'self' blob:; frame-src 'none'; child-src 'self' blob: https://unpkg.com; object-src 'none'; " +
            "worker-src 'self' blob: https://unpkg.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private NativeStore store;
    private ScriptHandler documentScript;
    private boolean resumed, pageReady, bridgeAvailable, permissionRequestActive, settingsPending;
    private PendingStart pendingStart;
    private AlertDialog permissionDialog;
    private ValueCallback<Uri[]> fileCallback;
    private List<String> fileMimeTypes = Collections.emptyList();
    private boolean fileMultiple;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    private boolean geoPermissionFinished;

    private static final class PendingStart {
        final String id;
        final List<GeofenceEngine.Point> points;
        final long dwellMs;
        boolean askedLocation, askedNotifications, askedBackground, launched;
        PendingStart(String id, List<GeofenceEngine.Point> points, long dwellMs) {
            this.id = id; this.points = points; this.dwellMs = dwellMs;
        }
    }

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        store = NativeStore.get(this);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(244, 234, 213));
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                // 全屏沉浸：系统栏隐藏，只留刘海/挖孔的 inset 做安全边距。
                android.graphics.Insets cut = insets.getInsets(WindowInsets.Type.displayCutout());
                view.setPadding(cut.left, cut.top, cut.right, cut.bottom);
            } else {
                view.setPadding(0, 0, 0, 0);
            }
            return insets;
        });
        setContentView(root);
        root.requestApplyInsets();
        applyImmersiveFullscreen();
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSafeBrowsingEnabled(true);
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return true;
                return navigate(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) { return navigate(Uri.parse(url)); }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme(), path = uri.getPath() == null ? "" : uri.getPath();
                String destination = request.getRequestHeaders().get("Sec-Fetch-Dest");
                if ("iframe".equalsIgnoreCase(destination) || "frame".equalsIgnoreCase(destination)) return blocked(403);
                if (request.isForMainFrame() && !trustedEntry(uri.toString())) return blocked(403);
                if (trustedOrigin(uri)) {
                    // The only HTML document is the local main frame; local iframe navigation is denied too.
                    if (!path.startsWith("/assets/www/") || (!request.isForMainFrame() &&
                            (path.endsWith(".html") || path.endsWith(".htm")))) return blocked(403);
                    WebResourceResponse response = assetLoader.shouldInterceptRequest(uri);
                    if (response == null) return blocked(404); // Never fall through to DNS/network for appassets.
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Cache-Control", "no-store");
                    headers.put("X-Content-Type-Options", "nosniff");
                    headers.put("Referrer-Policy", "no-referrer");
                    if ("/assets/www/index.html".equals(path)) {
                        headers.put("Content-Security-Policy", CSP);
                        headers.put("X-Frame-Options", "DENY");
                    }
                    response.setResponseHeaders(headers);
                    return response;
                }
                if ("https".equals(scheme) || "data".equals(scheme) || "blob".equals(scheme)) return null;
                return blocked(403);
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) { pageReady = false; }
            @Override public void onPageFinished(WebView view, String url) {
                pageReady = trustedEntry(url);
                if (pageReady) onNativeEvent(NativeStore.json("type", "status", "status", store.status(MainActivity.this)));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (!resumed || !pageReady || !trustedEntry(web.getUrl()) || !trustedOrigin(Uri.parse(origin))) {
                    callback.invoke(origin, false, false); return;
                }
                if (NativeStore.hasFine(MainActivity.this)) { callback.invoke(origin, true, false); return; }
                if (permissionRequestActive || pendingStart != null || geoCallback != null) { callback.invoke(origin, false, false); return; }
                geoOrigin = origin; geoCallback = callback; geoPermissionFinished = false; permissionRequestActive = true;
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQUEST_GEO);
            }
            @Override public void onGeolocationPermissionsHidePrompt() { finishGeo(false); }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!resumed || !pageReady || !trustedEntry(view.getUrl())) { callback.onReceiveValue(null); return true; }
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                fileMultiple = params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                fileMimeTypes = new ArrayList<>();
                for (String mime : params.getAcceptTypes()) {
                    if (mime != null && (mime.startsWith("image/") || "application/json".equals(mime))) fileMimeTypes.add(mime);
                    else if (".json".equals(mime)) fileMimeTypes.add("application/json");
                }
                if (fileMimeTypes.isEmpty()) fileMimeTypes.add("image/*");
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(fileMimeTypes.size() == 1 ? fileMimeTypes.get(0) : "*/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, fileMultiple)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (fileMimeTypes.size() > 1) picker.putExtra(Intent.EXTRA_MIME_TYPES, fileMimeTypes.toArray(new String[0]));
                try { startActivityForResult(picker, REQUEST_FILE); }
                catch (ActivityNotFoundException failure) { finishFile(null); }
                return true;
            }
        });
        bridgeAvailable = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
                WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
        if (!bridgeAvailable) {
            web.destroy(); web = null;
            TextView error = new TextView(this);
            error.setPadding(32, 64, 32, 32);
            error.setText("请先更新 Android System WebView 或 Chrome，再打开又见。为保护定位与本机数据，本应用不会使用缺少来源校验的旧式 JS 接口。");
            setContentView(error);
            return;
        }
        WebViewCompat.addWebMessageListener(web, CHANNEL_OBJECT, Collections.singleton(ORIGIN),
                (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                    if (!isMainFrame || !trustedOrigin(sourceOrigin) || !trustedEntry(view.getUrl()) ||
                            !pageReady || message.getType() != WebMessageCompat.TYPE_STRING) return;
                    String data = message.getData();
                    if (data != null && data.length() <= 2_000_000) main.post(() -> handleRequest(data));
                });
        // Public protocol object is installed only in the local main frame. All frames are also blocked by CSP.
        // The native channel independently rejects isMainFrame=false, even if a WebView bug exposes its internal name.
        String install = "(()=>{if(window!==window.top||location.href.split('#')[0]!==" + JSONObject.quote(ENTRY) +
                "){try{delete window." + CHANNEL_OBJECT + "}catch(e){};return;}" +
                "const channel=window." + CHANNEL_OBJECT + ";if(!channel)return;" +
                "Object.defineProperty(window,'YoujianNative',{value:Object.freeze({postMessage(message){" +
                "if(typeof message==='string')channel.postMessage(message);}}),writable:false,configurable:false});" +
                "try{delete window." + CHANNEL_OBJECT + "}catch(e){}})();";
        documentScript = WebViewCompat.addDocumentStartJavaScript(web, install, Collections.singleton(ORIGIN));
        web.loadUrl(ENTRY); // Never load Intent data, file://, content://, a dev server, or an external page here.
    }

    private static boolean trustedOrigin(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getHost()) &&
                (uri.getPort() == -1 || uri.getPort() == 443) && uri.getUserInfo() == null;
    }
    private static boolean trustedEntry(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        return trustedOrigin(uri) && "/assets/www/index.html".equals(uri.getPath()) && uri.getQuery() == null;
    }
    private static WebResourceResponse blocked(int status) {
        return new WebResourceResponse("text/plain", "UTF-8", status, status == 404 ? "Not Found" : "Forbidden",
                Collections.singletonMap("Cache-Control", "no-store"),
                new ByteArrayInputStream("Blocked by Youjian local-page policy".getBytes(StandardCharsets.UTF_8)));
    }
    private boolean navigate(Uri uri) {
        if (trustedEntry(uri.toString())) return false;
        if (!trustedOrigin(uri) && ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()) ||
                "mailto".equals(uri.getScheme()) || "tel".equals(uri.getScheme()))) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
            catch (ActivityNotFoundException ignored) { }
        }
        return true;
    }

    private void handleRequest(String raw) {
        if (!resumed || !pageReady || web == null || !trustedEntry(web.getUrl())) return;
        String id = null;
        try {
            JSONObject request = new JSONObject(raw);
            Object requestId = request.opt("id");
            if (!(requestId instanceof String) || !((String) requestId).startsWith("req-") || ((String) requestId).length() > 128) return;
            id = (String) requestId;
            Object payloadValue = request.opt("payload");
            if (payloadValue != null && !(payloadValue instanceof JSONObject)) throw new JSONException("payload 必须是对象");
            JSONObject payload = payloadValue == null ? new JSONObject() : (JSONObject) payloadValue;
            switch (request.getString("type")) {
                case "status": succeed(id, store.status(this)); break;
                case "start":
                    if (pendingStart != null || permissionRequestActive || geoCallback != null) {
                        fail(id, "BUSY", "已有授权或启动请求进行中"); break;
                    }
                    pendingStart = new PendingStart(id, NativeStore.parsePoints(payload.opt("points")), NativeStore.parseDwell(payload.opt("dwellMs")));
                    advanceStart();
                    break;
                case "stop":
                    if (pendingStart != null) finishStartError("CANCELLED", "后台记录启动已取消");
                    LocationService.stopFromActivity();
                    succeed(id, store.status(this));
                    break;
                case "syncPoints":
                    store.saveConfiguration(NativeStore.parsePoints(payload.opt("points")), store.dwellMs());
                    LocationService.configurationChanged();
                    succeed(id, store.status(this));
                    break;
                case "drainVisits": succeed(id, NativeStore.json("visits", store.drainVisits())); break;
                case "ackVisits":
                    store.acknowledge(payload.opt("ids"));
                    succeed(id, store.status(this));
                    onNativeEvent(NativeStore.json("type", "status", "status", store.status(this)));
                    break;
                case "openSettings":
                    if (pendingStart != null) { fail(id, "BUSY", "请先完成或取消当前授权"); break; }
                    succeed(id, store.status(this));
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
                    break;
                default: fail(id, "UNKNOWN_METHOD", "不支持的原生方法");
            }
        } catch (JSONException | IllegalArgumentException failure) {
            if (id != null) fail(id, "INVALID_ARGUMENT", failure.getMessage());
        } catch (RuntimeException failure) {
            if (id != null) fail(id, "NATIVE_ERROR", failure.getMessage());
        }
    }

    private void advanceStart() {
        PendingStart task = pendingStart;
        if (task == null || task.launched || !resumed || permissionRequestActive || settingsPending || permissionDialog != null) return;
        if (web == null || !pageReady || !trustedEntry(web.getUrl())) { finishStartError("UNTRUSTED_PAGE", "本地页面未就绪"); return; }
        if (!NativeStore.hasFine(this)) {
            if (task.askedLocation) { finishStartError("LOCATION_PERMISSION_REQUIRED", "需要精确定位权限；若只允许大致位置，请前往系统设置开启精确定位"); return; }
            task.askedLocation = true; permissionRequestActive = true;
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQUEST_LOCATION);
            return;
        }
        if (!NativeStore.hasNotifications(this)) {
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && !task.askedNotifications) {
                task.askedNotifications = true; permissionRequestActive = true;
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_NOTIFICATIONS);
            } else finishStartError("NOTIFICATION_PERMISSION_REQUIRED", "请在系统设置中允许又见通知及后台到访通知分类，便于看见运行状态并随时停止");
            return;
        }
        if (!NativeStore.hasBackground(this)) {
            if (task.askedBackground) { finishStartError("BACKGROUND_PERMISSION_REQUIRED", "尚未获得始终允许定位权限，后台记录没有启动"); return; }
            task.askedBackground = true;
            String detail = Build.VERSION.SDK_INT == 29 ? "下一步请在单独的系统权限请求中允许后台定位。" :
                    "下一步将打开应用设置，请进入「权限 → 位置信息」，选择「始终允许」，保留精确定位，再返回又见。";
            permissionDialog = new AlertDialog.Builder(this).setTitle("后台到访需要始终允许定位")
                    .setMessage("只有你手动开启后，又见才会持续 GPS/network 定位并显示可停止通知；不会自动重启，也不会自动授予金币。" + detail)
                    .setPositiveButton("继续授权", (dialog, which) -> {
                        permissionDialog = null;
                        if (pendingStart != task) return;
                        if (Build.VERSION.SDK_INT == 29) {
                            permissionRequestActive = true;
                            requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION}, REQUEST_BACKGROUND);
                        } else {
                            settingsPending = true;
                            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
                        }
                    })
                    .setNegativeButton("暂不开启", (dialog, which) -> { permissionDialog = null; finishStartError("BACKGROUND_PERMISSION_REQUIRED", "你取消了后台定位授权，后台记录没有启动"); })
                    .setOnCancelListener(dialog -> { permissionDialog = null; finishStartError("CANCELLED", "后台定位授权已取消"); }).create();
            permissionDialog.show();
            return;
        }
        // Runtime dialogs and app settings temporarily remove window focus. Wait for the visible activity again.
        if (!hasWindowFocus()) return;
        try {
            store.saveConfiguration(task.points, task.dwellMs);
            task.launched = true;
            ResultReceiver reply = new ResultReceiver(main) {
                @Override protected void onReceiveResult(int resultCode, Bundle resultData) {
                    if (pendingStart != task) return;
                    if (resultCode == 0 && LocationService.isRunning()) {
                        pendingStart = null; succeed(task.id, store.status(MainActivity.this));
                    } else finishStartError("START_FAILED", resultData == null ? "后台记录启动失败" : resultData.getString("message", "后台记录启动失败"));
                }
            };
            startForegroundService(new Intent(this, LocationService.class).setAction(LocationService.ACTION_START).putExtra("reply", reply));
            main.postDelayed(() -> {
                if (pendingStart == task && task.launched) {
                    LocationService.stopFromActivity();
                    finishStartError("START_TIMEOUT", "前台服务启动超时，请回到前台手动重试");
                }
            }, 12_000L);
        } catch (RuntimeException failure) { finishStartError("START_FAILED", failure.getMessage()); }
    }

    private void finishStartError(String code, String message) {
        PendingStart task = pendingStart; pendingStart = null;
        if (task == null) return;
        try { store.setError(message == null ? code : message); } catch (RuntimeException ignored) { }
        fail(task.id, code, message);
        onNativeEvent(NativeStore.json("type", "status", "status", store.status(this)));
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(requestCode, permissions, grants);
        if (requestCode == REQUEST_LOCATION || requestCode == REQUEST_BACKGROUND || requestCode == REQUEST_NOTIFICATIONS) {
            permissionRequestActive = false;
            main.post(this::advanceStart);
        } else if (requestCode == REQUEST_GEO) {
            permissionRequestActive = false; geoPermissionFinished = true;
            main.post(this::completeGeoIfPossible);
        }
        onNativeEvent(NativeStore.json("type", "status", "status", store.status(this)));
    }

    private void completeGeoIfPossible() {
        if (geoCallback == null || !geoPermissionFinished || !resumed || !hasWindowFocus()) return;
        finishGeo(web != null && pageReady && trustedEntry(web.getUrl()) && NativeStore.hasFine(this));
    }
    private void finishGeo(boolean allow) {
        GeolocationPermissions.Callback callback = geoCallback;
        String origin = geoOrigin;
        geoCallback = null; geoOrigin = null; geoPermissionFinished = false;
        if (callback != null) callback.invoke(origin, allow, false);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_FILE) return;
        if (resultCode != RESULT_OK || data == null) { finishFile(null); return; }
        List<Uri> selected = new ArrayList<>();
        if (data.getData() != null) selected.add(data.getData());
        ClipData clips = data.getClipData();
        if (clips != null) for (int i = 0; i < Math.min(clips.getItemCount(), fileMultiple ? 20 : 1); i++) {
            Uri uri = clips.getItemAt(i).getUri(); if (!selected.contains(uri)) selected.add(uri);
        }
        List<Uri> accepted = new ArrayList<>();
        for (Uri uri : selected) {
            if (uri == null || !"content".equals(uri.getScheme())) continue;
            try {
                String type = getContentResolver().getType(uri);
                boolean allowed = type != null && fileMimeTypes.stream().anyMatch(mime -> mime.equals(type) || ("image/*".equals(mime) && type.startsWith("image/")));
                if (allowed) accepted.add(uri);
            } catch (RuntimeException ignored) { }
            if (!fileMultiple && !accepted.isEmpty()) break;
        }
        finishFile(accepted.isEmpty() ? null : accepted.toArray(new Uri[0]));
    }
    private void finishFile(Uri[] result) {
        ValueCallback<Uri[]> callback = fileCallback; fileCallback = null;
        if (callback != null) callback.onReceiveValue(result);
    }

    private void succeed(String id, JSONObject result) { dispatch(NativeStore.json("id", id, "ok", true, "result", result)); }
    private void fail(String id, String code, String message) {
        dispatch(NativeStore.json("id", id, "ok", false, "error", NativeStore.json("code", code, "message", message == null ? code : message)));
    }
    @Override public void onNativeEvent(JSONObject event) { dispatch(event); }
    private void dispatch(JSONObject event) {
        if (Looper.myLooper() != Looper.getMainLooper()) { main.post(() -> dispatch(event)); return; }
        if (!resumed || !pageReady || web == null || !trustedEntry(web.getUrl())) return;
        // Serialize the entire event, JSON-quote the serialized string, then parse it inside JavaScript.
        // Explicit U+2028/U+2029 escaping keeps older JS parsers safe. Never interpolate user fields as code.
        String quoted = JSONObject.quote(event.toString()).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        web.evaluateJavascript("(()=>{if(window===window.top&&location.href.split('#')[0]===" + JSONObject.quote(ENTRY) +
                ")window.dispatchEvent(new CustomEvent('youjian:native',{detail:JSON.parse(" + quoted + ")}));})()", null);
    }

    @Override protected void onResume() {
        super.onResume(); resumed = true;
        NativeEvents.add(this);
        if (web != null) web.onResume();
        if (settingsPending) settingsPending = false;
        main.post(() -> {
            advanceStart(); completeGeoIfPossible();
            onNativeEvent(NativeStore.json("type", "status", "status", store.status(this)));
        });
    }
    @Override protected void onPause() {
        resumed = false; NativeEvents.remove(this);
        if (web != null) web.onPause();
        super.onPause();
    }
    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) { applyImmersiveFullscreen(); main.post(this::advanceStart); main.post(this::completeGeoIfPossible); }
    }
    private void applyImmersiveFullscreen() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController c = window.getInsetsController();
            if (c != null) {
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsets.Type.systemBars());
            }
        } else {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }
    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
    @Override protected void onDestroy() {
        NativeEvents.remove(this); pendingStart = null;
        if (permissionDialog != null) { permissionDialog.dismiss(); permissionDialog = null; }
        main.removeCallbacksAndMessages(null);
        finishGeo(false); finishFile(null);
        if (web != null) {
            if (documentScript != null) documentScript.remove();
            if (bridgeAvailable) WebViewCompat.removeWebMessageListener(web, CHANNEL_OBJECT);
            web.stopLoading(); web.setWebChromeClient(null); web.destroy(); web = null;
        }
        super.onDestroy();
    }
}
