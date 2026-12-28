package com.youjian.app;

import android.os.Handler;
import android.os.Looper;
import org.json.JSONObject;
import java.util.concurrent.CopyOnWriteArraySet;

/** In-process delivery only; no exported broadcast receiver or WebView reference in the service. */
final class NativeEvents {
    interface Listener { void onNativeEvent(JSONObject event); }
    private static final CopyOnWriteArraySet<Listener> listeners = new CopyOnWriteArraySet<>();
    private static final Handler main = new Handler(Looper.getMainLooper());
    static void add(Listener listener) { listeners.add(listener); }
    static void remove(Listener listener) { listeners.remove(listener); }
    static void emit(JSONObject event) {
        main.post(() -> { for (Listener listener : listeners) listener.onNativeEvent(event); });
    }
}
