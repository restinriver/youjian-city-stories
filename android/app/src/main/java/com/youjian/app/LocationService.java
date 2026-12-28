package com.youjian.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.os.ResultReceiver;
import android.os.SystemClock;

import org.json.JSONObject;

/** Started only from the visible MainActivity. No boot receiver, sticky restart, wake lock or battery exemption. */
public final class LocationService extends Service implements LocationListener {
    static final String ACTION_START = "com.youjian.app.START_LOCATION";
    private static final String ACTION_STOP = "com.youjian.app.STOP_LOCATION";
    private static final String CHANNEL = "youjian.background.location";
    private static final int NOTIFICATION_ID = 2201;
    private static volatile boolean running;
    private static volatile LocationService active;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final GeofenceEngine engine = new GeofenceEngine();
    private HandlerThread workerThread;
    private Handler worker;
    private LocationManager locations;
    private NativeStore store;
    private volatile boolean stopping;

    static boolean isRunning() { return running; }

    static void stopFromActivity() {
        LocationService service = active;
        if (service != null) service.shutdown("");
    }

    static void configurationChanged() {
        LocationService service = active;
        if (service != null && service.worker != null) service.worker.post(() -> {
            if (service.stopping) return;
            try { service.reloadConfiguration(); service.publishStatus(); }
            catch (RuntimeException failure) { service.failAndStop("原生地点配置读取失败：" + failure.getMessage()); }
        });
    }

    @Override public void onCreate() {
        super.onCreate();
        active = this;
        store = NativeStore.get(this);
        locations = (LocationManager) getSystemService(LOCATION_SERVICE);
        workerThread = new HandlerThread("YoujianLocation");
        workerThread.start();
        worker = new Handler(workerThread.getLooper());
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager != null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "后台到访记录", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("持续定位并在地点内停留后保存到访；可随时停止");
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            shutdown("");
            return START_NOT_STICKY;
        }
        if (!ACTION_START.equals(intent.getAction())) {
            if (!running) shutdown("");
            return START_NOT_STICKY;
        }
        ResultReceiver receiver;
        if (Build.VERSION.SDK_INT >= 33) receiver = intent.getParcelableExtra("reply", ResultReceiver.class);
        else receiver = intent.getParcelableExtra("reply");
        if (!NativeStore.hasFine(this) || !NativeStore.hasBackground(this) || !NativeStore.hasNotifications(this)) {
            safeError("后台记录所需的精确定位、始终允许定位或通知权限已被收回，请在前台手动开启");
            reply(receiver, false);
            shutdown(null);
            return START_NOT_STICKY;
        }
        try {
            // Promotion happens on the main thread immediately, before requesting GPS or network fixes.
            Notification notification = notification();
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTIFICATION_ID, notification);
            running = true;
            stopping = false;
            worker.post(() -> {
                if (stopping) { reply(receiver, false); return; }
                try {
                    if (locations == null || !locations.isLocationEnabled()) throw new IllegalStateException("系统定位已关闭，请开启系统定位后手动重试");
                    locations.removeUpdates(this);
                    reloadConfiguration();
                    int enabled = 0;
                    for (String provider : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                        if (locations.getAllProviders().contains(provider) && locations.isProviderEnabled(provider)) {
                            locations.requestLocationUpdates(provider, 5_000L, 0f, this, workerThread.getLooper());
                            enabled++;
                        }
                    }
                    if (enabled == 0) throw new IllegalStateException("当前设备没有可用的 GPS/network 定位提供者");
                    store.setError(store.pendingCount() >= NativeStore.MAX_VISITS ? NativeStore.FULL_ERROR : "");
                    worker.removeCallbacks(permissionWatch);
                    worker.postDelayed(permissionWatch, 10_000L);
                    publishStatus();
                    reply(receiver, true);
                } catch (RuntimeException failure) {
                    safeError("后台定位启动失败：" + failure.getMessage());
                    reply(receiver, false);
                    shutdown(null);
                }
            });
        } catch (RuntimeException failure) {
            safeError("前台定位服务启动失败：" + failure.getMessage());
            reply(receiver, false);
            shutdown(null);
        }
        return START_NOT_STICKY;
    }

    private void reloadConfiguration() {
        engine.configure(store.points(), store.dwellMs(), store.dedup());
    }

    private final Runnable permissionWatch = new Runnable() {
        @Override public void run() {
            if (stopping) return;
            if (!NativeStore.hasFine(LocationService.this) || !NativeStore.hasBackground(LocationService.this) ||
                    !NativeStore.hasNotifications(LocationService.this)) {
                failAndStop("精确定位、始终允许定位或通知权限已被收回，后台记录已停止；请在前台手动重开");
                return;
            }
            if (locations == null || !locations.isLocationEnabled()) {
                failAndStop("系统定位已关闭，后台记录已停止；请在前台手动重开");
                return;
            }
            worker.postDelayed(this, 10_000L);
        }
    };

    @Override public void onLocationChanged(Location location) {
        if (stopping || !running) return;
        try {
            boolean mock = Build.VERSION.SDK_INT >= 31 ? location.isMock() : location.isFromMockProvider();
            GeofenceEngine.Fix fix = new GeofenceEngine.Fix(location.getLatitude(), location.getLongitude(),
                    location.hasAccuracy() ? location.getAccuracy() : Double.NaN, location.getTime(),
                    location.getElapsedRealtimeNanos() / 1_000_000L, mock);
            GeofenceEngine.Evaluation evaluated = engine.evaluate(fix, System.currentTimeMillis(), SystemClock.elapsedRealtime());
            if (!evaluated.accepted) return;
            store.updateLocation(fix);
            for (GeofenceEngine.Visit visit : evaluated.visits) {
                // Shutdown and durable recording share this monitor: a completed stop cannot create another visit.
                synchronized (this) {
                    if (stopping) return;
                    NativeStore.RecordResult recorded = store.record(visit);
                    if (recorded == NativeStore.RecordResult.STORED) engine.confirmPersisted(visit.point.id, visit.fix.ts);
                    else if (recorded == NativeStore.RecordResult.DUPLICATE) {
                        Long previous = store.dedup().get(visit.point.id);
                        if (previous != null) engine.confirmPersisted(visit.point.id, previous);
                    }
                }
            }
            if (stopping) return;
            NativeEvents.emit(NativeStore.json("type", "location", "location", NativeStore.json(
                    "lat", fix.lat, "lng", fix.lng, "accuracy", fix.accuracy, "ts", fix.ts)));
            publishStatus();
        } catch (RuntimeException failure) {
            failAndStop("定位记录保存失败，后台记录已停止：" + failure.getMessage());
        }
    }

    @Override public void onProviderEnabled(String provider) { if (!stopping) publishStatus(); }
    @Override public void onProviderDisabled(String provider) {
        if (!stopping && locations != null && !locations.isLocationEnabled()) failAndStop("系统定位已关闭，请在前台手动重开");
    }
    @Override public void onStatusChanged(String provider, int status, Bundle extras) { }

    private Notification notification() {
        PendingIntent open = PendingIntent.getActivity(this, 1, new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop = PendingIntent.getService(this, 2, new Intent(this, LocationService.class).setAction(ACTION_STOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        int count = store.pendingCount();
        String detail = count >= NativeStore.MAX_VISITS ? "待同步已满 500 条，请打开又见同步后继续" :
                "GPS/network 定位中 · " + count + " 条待同步到访 · 点击打开";
        return new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_pin)
                .setContentTitle("又见 · 后台到访记录运行中").setContentText(detail)
                .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_SERVICE).setVisibility(Notification.VISIBILITY_PRIVATE)
                .addAction(new Notification.Action.Builder(null, "停止后台记录", stop).build()).build();
    }

    private void publishStatus() {
        NativeEvents.emit(NativeStore.json("type", "status", "status", store.status(this)));
        main.post(() -> {
            if (!running || stopping) return;
            NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (manager != null) manager.notify(NOTIFICATION_ID, notification());
        });
    }

    private void reply(ResultReceiver receiver, boolean ok) {
        if (receiver == null) return;
        Bundle result = new Bundle();
        result.putString("message", store.status(this).optString("lastError", "后台记录启动失败"));
        receiver.send(ok ? 0 : 1, result);
    }

    private void safeError(String error) {
        try { store.setError(error); } catch (RuntimeException ignored) { /* volatile error is retained for status */ }
    }

    private void failAndStop(String error) { safeError(error); shutdown(null); }

    /** Safe from location worker or UI thread. No location callbacks, foreground state, or scheduled polls remain. */
    private synchronized void shutdown(String error) {
        if (stopping) return;
        stopping = true;
        running = false;
        if (worker != null) worker.removeCallbacksAndMessages(null);
        if (locations != null) {
            try { locations.removeUpdates(this); } catch (RuntimeException ignored) { }
        }
        engine.resetContinuity();
        if (error != null) safeError(store.pendingCount() >= NativeStore.MAX_VISITS ? NativeStore.FULL_ERROR : error);
        try { store.flushLocation(); } catch (RuntimeException ignored) { }
        NativeEvents.emit(NativeStore.json("type", "status", "status", store.status(this)));
        main.post(() -> { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); });
    }

    @Override public void onDestroy() {
        shutdown(null);
        if (active == this) active = null;
        if (workerThread != null) workerThread.quitSafely();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
