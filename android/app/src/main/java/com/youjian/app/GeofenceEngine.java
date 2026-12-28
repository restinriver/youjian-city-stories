package com.youjian.app;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Pure Java: WGS-84 only; no Android, browser timers, rewards, or disk side effects. */
public final class GeofenceEngine {
    public static final long MIN_DWELL_MS = 20_000L;
    public static final long DEDUP_MS = 24 * 60 * 60 * 1000L;
    public static final long MAX_FIX_AGE_MS = 30_000L;
    public static final long MAX_CONTINUITY_GAP_MS = 15_000L;
    public static final double MAX_ACCURACY_METERS = 80.0;
    public static final int MAX_POINTS = 5_000;

    public static final class Point {
        public final String id, name;
        public final double lat, lng, radius;
        public Point(String id, String name, double lat, double lng, double radius) {
            if (id == null || id.trim().isEmpty() || id.length() > 128 ||
                    name == null || name.trim().isEmpty() || name.length() > 160 ||
                    !validCoordinate(lat, lng) || !Double.isFinite(radius) || radius < 1 || radius > 5_000) {
                throw new IllegalArgumentException("地点必须有唯一 ID、名称、有效坐标和 1～5000 米半径");
            }
            this.id = id; this.name = name; this.lat = lat; this.lng = lng; this.radius = radius;
        }
    }

    public static final class Fix {
        public final double lat, lng, accuracy;
        public final long ts, elapsedMs;
        public final boolean mock;
        public Fix(double lat, double lng, double accuracy, long ts, long elapsedMs, boolean mock) {
            this.lat = lat; this.lng = lng; this.accuracy = accuracy;
            this.ts = ts; this.elapsedMs = elapsedMs; this.mock = mock;
        }
    }

    public static final class Visit {
        public final Point point;
        public final Fix fix;
        public final long dwellMs;
        private Visit(Point point, Fix fix, long dwellMs) {
            this.point = point; this.fix = fix; this.dwellMs = dwellMs;
        }
    }

    public static final class Evaluation {
        public final boolean accepted;
        public final String reason;
        public final List<Visit> visits;
        private Evaluation(boolean accepted, String reason, List<Visit> visits) {
            this.accepted = accepted; this.reason = reason; this.visits = visits;
        }
    }

    private static final class Stay {
        final long enteredElapsedMs;
        long lastElapsedMs;
        int count;
        Stay(long elapsedMs) { enteredElapsedMs = elapsedMs; lastElapsedMs = elapsedMs; count = 1; }
    }

    private final Map<String, Point> points = new LinkedHashMap<>();
    private final Map<String, Stay> stays = new HashMap<>();
    private final Map<String, Long> lastVisits = new HashMap<>();
    private long dwellMs = MIN_DWELL_MS;
    private long lastAcceptedElapsedMs = -1;
    private long lastAcceptedWallMs = -1;

    public synchronized void configure(Collection<Point> next, long nextDwellMs, Map<String, Long> dedup) {
        if (next == null || next.size() > MAX_POINTS || nextDwellMs < MIN_DWELL_MS || nextDwellMs > 3_600_000L) {
            throw new IllegalArgumentException("地点最多 5000 个，停留时间须为 20000～3600000 毫秒");
        }
        Set<String> ids = new HashSet<>();
        for (Point point : next) if (point == null || !ids.add(point.id)) {
            throw new IllegalArgumentException("地点 ID 重复或地点为空");
        }
        points.clear();
        for (Point point : next) points.put(point.id, point);
        lastVisits.clear();
        if (dedup != null) lastVisits.putAll(dedup);
        dwellMs = nextDwellMs;
        resetContinuity();
    }

    /** Dedup is updated ONLY after the queue and dedup map were durably committed together. */
    public synchronized void confirmPersisted(String pointId, long ts) {
        lastVisits.put(pointId, ts);
        stays.remove(pointId);
    }

    public synchronized void resetContinuity() {
        stays.clear();
        lastAcceptedElapsedMs = -1;
        lastAcceptedWallMs = -1;
    }

    public synchronized Evaluation evaluate(Fix fix, long nowMs, long nowElapsedMs) {
        String reason = rejection(fix, nowMs, nowElapsedMs);
        if (reason != null) {
            // Out-of-order fixes are ignored, rather than rolling the monotonic watermark back.
            if (!"out_of_order".equals(reason)) stays.clear();
            return new Evaluation(false, reason, new ArrayList<>());
        }
        if (lastAcceptedElapsedMs >= 0 && fix.elapsedMs - lastAcceptedElapsedMs > MAX_CONTINUITY_GAP_MS) {
            stays.clear();
        }
        lastAcceptedElapsedMs = fix.elapsedMs;
        lastAcceptedWallMs = fix.ts;
        List<Visit> visits = new ArrayList<>();
        for (Point point : points.values()) {
            // Entire accuracy circle must fit. A coarse or boundary-straddling fix cannot earn a visit.
            boolean inside = distanceMeters(point.lat, point.lng, fix.lat, fix.lng) + fix.accuracy <= point.radius;
            Long previous = lastVisits.get(point.id);
            boolean deduped = previous != null && (fix.ts < previous || fix.ts - previous < DEDUP_MS);
            if (!inside || deduped) { stays.remove(point.id); continue; }
            Stay stay = stays.get(point.id);
            if (stay == null || fix.elapsedMs - stay.lastElapsedMs > MAX_CONTINUITY_GAP_MS) {
                stays.put(point.id, new Stay(fix.elapsedMs));
                continue;
            }
            stay.lastElapsedMs = fix.elapsedMs;
            stay.count++;
            long duration = fix.elapsedMs - stay.enteredElapsedMs;
            if (duration >= dwellMs && stay.count >= 2) visits.add(new Visit(point, fix, duration));
        }
        return new Evaluation(true, "", visits);
    }

    private String rejection(Fix fix, long nowMs, long nowElapsedMs) {
        if (fix == null || !validCoordinate(fix.lat, fix.lng) || !Double.isFinite(fix.accuracy) ||
                fix.accuracy <= 0 || fix.ts <= 0 || fix.elapsedMs < 0) return "invalid";
        if (fix.mock) return "mock";
        if (fix.accuracy > MAX_ACCURACY_METERS) return "poor_accuracy";
        if (nowMs - fix.ts > MAX_FIX_AGE_MS || fix.ts - nowMs > 10_000L ||
                nowElapsedMs - fix.elapsedMs > MAX_FIX_AGE_MS || fix.elapsedMs - nowElapsedMs > 2_000L) return "stale";
        if (fix.elapsedMs <= lastAcceptedElapsedMs || fix.ts <= lastAcceptedWallMs) return "out_of_order";
        return null;
    }

    public static boolean validCoordinate(double lat, double lng) {
        return Double.isFinite(lat) && Double.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    }

    public static double distanceMeters(double lat1, double lng1, double lat2, double lng2) {
        double dLat = Math.toRadians(lat2 - lat1), dLng = Math.toRadians(lng2 - lng1);
        double h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(Math.toRadians(lat1)) *
                Math.cos(Math.toRadians(lat2)) * Math.pow(Math.sin(dLng / 2), 2);
        return 12_742_017.6 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
    }
}
