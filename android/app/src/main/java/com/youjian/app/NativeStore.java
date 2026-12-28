package com.youjian.app;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** One JSON envelope, one synchronous commit: queue + 24h dedup change atomically. */
final class NativeStore {
    static final int MAX_VISITS = 500;
    static final String FULL_ERROR = "待同步到访记录已满 500 条，请打开网页成功保存并确认同步后继续记录";
    private static final String KEY = "state.v1";
    private static NativeStore instance;
    private final SharedPreferences preferences;
    private JSONObject state;
    private JSONObject latestLocation;
    private String volatileError;
    private String storageFailure;

    enum RecordResult { STORED, DUPLICATE, FULL }

    static synchronized NativeStore get(Context context) {
        if (instance == null) instance = new NativeStore(context.getApplicationContext());
        return instance;
    }

    private NativeStore(Context context) {
        preferences = context.getSharedPreferences("youjian.native.v1", Context.MODE_PRIVATE);
        state = emptyState();
        try {
            String saved = preferences.getString(KEY, null);
            if (saved != null) {
                JSONObject parsed = new JSONObject(saved);
                if (parsed.getInt("version") != 1 || !(parsed.get("points") instanceof JSONArray) ||
                        !(parsed.get("visits") instanceof JSONArray) || !(parsed.get("lastByPoint") instanceof JSONObject) ||
                        parsed.getJSONArray("visits").length() > MAX_VISITS) {
                    throw new JSONException("原生存储格式不匹配");
                }
                parsePoints(parsed.getJSONArray("points"));
                parseDwell(parsed.opt("dwellMs"));
                state = parsed;
            }
        } catch (JSONException | RuntimeException failure) {
            // Never replace a corrupt queue with empty data. Mutations and drain are blocked.
            storageFailure = "原生定位存储读取失败，已停止写入；请先保留应用数据并排查：" + failure.getMessage();
        }
    }

    static JSONObject json(Object... values) {
        JSONObject result = new JSONObject();
        try {
            for (int i = 0; i < values.length; i += 2) result.put((String) values[i], values[i + 1]);
        } catch (JSONException failure) { throw new IllegalArgumentException(failure); }
        return result;
    }

    private static JSONObject emptyState() {
        return json("version", 1, "points", new JSONArray(), "dwellMs", GeofenceEngine.MIN_DWELL_MS,
                "visits", new JSONArray(), "lastByPoint", new JSONObject(), "lastLocation", JSONObject.NULL, "lastError", "");
    }

    private void requireStorage() {
        if (storageFailure != null) throw new IllegalStateException(storageFailure);
    }

    private JSONObject copyState() {
        requireStorage();
        try {
            JSONObject next = new JSONObject(state.toString());
            if (latestLocation != null) next.put("lastLocation", latestLocation);
            return next;
        } catch (JSONException failure) { throw new IllegalStateException(failure); }
    }

    private void commit(JSONObject next) {
        requireStorage();
        if (!preferences.edit().putString(KEY, next.toString()).commit()) {
            volatileError = "原生记录写入失败，未确认的到访不会从队列删除";
            throw new IllegalStateException(volatileError);
        }
        state = next;
    }

    static List<GeofenceEngine.Point> parsePoints(Object value) throws JSONException {
        if (!(value instanceof JSONArray)) throw new JSONException("points 必须是数组");
        JSONArray list = (JSONArray) value;
        if (list.length() > GeofenceEngine.MAX_POINTS) throw new JSONException("地点最多 5000 个");
        List<GeofenceEngine.Point> result = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject point = list.getJSONObject(i);
            Object id = point.get("id"), name = point.get("name");
            if (!(id instanceof String) || !(name instanceof String)) throw new JSONException("地点 id/name 必须为字符串");
            GeofenceEngine.Point parsed = new GeofenceEngine.Point((String) id, (String) name,
                    number(point, "lat"), number(point, "lng"), number(point, "radius"));
            if (!ids.add(parsed.id)) throw new JSONException("地点 ID 重复：" + parsed.id);
            result.add(parsed);
        }
        return result;
    }

    private static double number(JSONObject point, String key) throws JSONException {
        Object value = point.get(key);
        if (!(value instanceof Number)) throw new JSONException(key + " 必须为数字");
        double numeric = ((Number) value).doubleValue();
        if (!Double.isFinite(numeric)) throw new JSONException(key + " 必须为有限数字");
        return numeric;
    }

    static long parseDwell(Object value) throws JSONException {
        if (value == null) return GeofenceEngine.MIN_DWELL_MS;
        if (!(value instanceof Number)) throw new JSONException("dwellMs 必须为数字");
        double number = ((Number) value).doubleValue();
        if (!Double.isFinite(number) || number != Math.rint(number) || number < 20_000 || number > 3_600_000) {
            throw new JSONException("dwellMs 必须为 20000～3600000 毫秒整数");
        }
        return (long) number;
    }

    synchronized void saveConfiguration(List<GeofenceEngine.Point> points, long dwellMs) {
        JSONArray list = new JSONArray();
        for (GeofenceEngine.Point point : points) list.put(json("id", point.id, "name", point.name,
                "lat", point.lat, "lng", point.lng, "radius", point.radius));
        JSONObject next = copyState();
        try { next.put("points", list); next.put("dwellMs", dwellMs); }
        catch (JSONException failure) { throw new IllegalStateException(failure); }
        commit(next);
    }

    synchronized List<GeofenceEngine.Point> points() {
        requireStorage();
        try { return parsePoints(state.getJSONArray("points")); }
        catch (JSONException failure) { throw new IllegalStateException(failure); }
    }

    synchronized long dwellMs() { requireStorage(); return state.optLong("dwellMs", 20_000L); }

    synchronized Map<String, Long> dedup() {
        requireStorage();
        JSONObject map = state.optJSONObject("lastByPoint");
        Map<String, Long> result = new HashMap<>();
        for (Iterator<String> it = map.keys(); it.hasNext();) {
            String id = it.next(); result.put(id, map.optLong(id));
        }
        return result;
    }

    synchronized void updateLocation(GeofenceEngine.Fix fix) {
        latestLocation = json("lat", fix.lat, "lng", fix.lng, "accuracy", fix.accuracy, "ts", fix.ts);
    }

    synchronized RecordResult record(GeofenceEngine.Visit visit) {
        requireStorage();
        JSONObject previousMap = state.optJSONObject("lastByPoint");
        long previous = previousMap.optLong(visit.point.id, 0);
        if (previous > 0 && (visit.fix.ts < previous || visit.fix.ts - previous < GeofenceEngine.DEDUP_MS)) {
            return RecordResult.DUPLICATE;
        }
        if (pendingCount() >= MAX_VISITS) { setError(FULL_ERROR); return RecordResult.FULL; }
        JSONObject next = copyState();
        try {
            JSONArray queue = next.getJSONArray("visits");
            queue.put(json("id", "av-" + UUID.randomUUID(), "pointId", visit.point.id, "name", visit.point.name,
                    "lat", visit.fix.lat, "lng", visit.fix.lng, "accuracy", visit.fix.accuracy,
                    "ts", visit.fix.ts, "source", "android-background", "dwellMs", visit.dwellMs));
            JSONObject map = next.getJSONObject("lastByPoint");
            List<String> expired = new ArrayList<>();
            for (Iterator<String> it = map.keys(); it.hasNext();) {
                String key = it.next();
                if (visit.fix.ts - map.optLong(key) >= GeofenceEngine.DEDUP_MS) expired.add(key);
            }
            for (String key : expired) map.remove(key);
            map.put(visit.point.id, visit.fix.ts);
            next.put("lastError", queue.length() >= MAX_VISITS ? FULL_ERROR : "");
            commit(next);
            volatileError = null;
            return RecordResult.STORED;
        } catch (JSONException failure) { throw new IllegalStateException(failure); }
    }

    synchronized JSONArray drainVisits() {
        requireStorage();
        try { return new JSONArray(state.getJSONArray("visits").toString()); }
        catch (JSONException failure) { throw new IllegalStateException(failure); }
    }

    synchronized void acknowledge(Object idsValue) throws JSONException {
        requireStorage();
        if (!(idsValue instanceof JSONArray)) throw new JSONException("ids 必须是数组");
        JSONArray ids = (JSONArray) idsValue;
        if (ids.length() > MAX_VISITS) throw new JSONException("每次最多确认 500 条");
        Set<String> acknowledged = new HashSet<>();
        for (int i = 0; i < ids.length(); i++) {
            Object id = ids.get(i);
            if (!(id instanceof String) || ((String) id).isEmpty() || ((String) id).length() > 128) {
                throw new JSONException("ids 必须是非空记录 ID 字符串");
            }
            acknowledged.add((String) id);
        }
        JSONObject next = copyState();
        JSONArray kept = new JSONArray(), queue = next.getJSONArray("visits");
        for (int i = 0; i < queue.length(); i++) {
            JSONObject visit = queue.getJSONObject(i);
            if (!acknowledged.contains(visit.getString("id"))) kept.put(visit);
        }
        next.put("visits", kept);
        if (FULL_ERROR.equals(next.optString("lastError")) && kept.length() < MAX_VISITS) next.put("lastError", "");
        // Dedup deliberately survives acknowledgement.
        commit(next);
        volatileError = null;
    }

    synchronized void setError(String error) {
        volatileError = error;
        JSONObject next = copyState();
        try { next.put("lastError", error); }
        catch (JSONException failure) { throw new IllegalStateException(failure); }
        commit(next);
    }

    synchronized void flushLocation() { commit(copyState()); }
    synchronized int pendingCount() { return state.optJSONArray("visits").length(); }

    synchronized JSONObject status(Context context) {
        String error = storageFailure != null ? storageFailure : volatileError != null ? volatileError : state.optString("lastError", "");
        if (pendingCount() >= MAX_VISITS) error = FULL_ERROR;
        return json("platform", "android", "supported", true, "running", LocationService.isRunning(),
                "permission", hasFine(context) ? "granted" : "denied",
                "backgroundPermission", hasBackground(context) ? "granted" : "denied",
                "notificationPermission", hasNotifications(context) ? "granted" : "denied",
                "lastLocation", latestLocation != null ? latestLocation : state.opt("lastLocation"),
                "pendingCount", pendingCount(), "lastError", error);
    }

    static boolean hasFine(Context context) {
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }
    static boolean hasBackground(Context context) {
        return Build.VERSION.SDK_INT < 29 || context.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }
    static boolean hasNotifications(Context context) {
        android.app.NotificationManager manager = (android.app.NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        return manager != null && manager.areNotificationsEnabled() && (Build.VERSION.SDK_INT < 33 ||
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED);
    }
}
