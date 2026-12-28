# Android 后台到访（锁屏打卡）

又见是网页应用，浏览器/PWA **无法保证锁屏后还能持续收 GPS**（iOS 与 Android 锁屏均会挂起 JS/定时器）。要真正在锁屏状态记录到访，必须装一个常驻的原生定位服务。本仓库已附带一个独立的 Android 壳，仅打包现有网页，不依赖后端、不接入 GMS。

## 能力边界（请先读）

| 平台/形态 | 锁屏持续定位 | 说明 |
|---|---|---|
| Android APK（本工程） | ✅ 前台服务 + 持续通知 | 通知必须可见、用户可随时停止；不抢占推送 |
| Android PWA / 添加到主屏幕 | ❌ | Chrome/Chrome for Android 锁屏冻结；不提供后台定位 |
| iPhone / iOS Safari | ❌ | iOS 只对原生 App 提供后台定位；Safari PWA 做不到 |
| 电脑 Chrome/Edge | ❌ | 无 GPS，锁屏更不可用 |

**后台到访 ≠ 奖励打卡**：后台服务只判定“你在地点内停留 ≥20 秒”，写入一条「到访记录」（地点/时间/单次位置/停留时长），**不发放金币与经验、不解锁纪念章、不写照片**。照片打卡（Rewards 逻辑）仍要用户到现场上传照片，金币、经验与藏品始终由网页逻辑发放。开关与「最近后台到访」在**首页地图 → ⚙ 功能选项 → 🔒 锁屏到访打卡**里。

## 工作流程

```
网页「开启后台定位」
  └→ Android 壳：精确位置 → 通知权限 → 后台位置（“始终允许”）
        ↓ 依次弹窗，任一拒绝则不启动服务
  └→ LocationService 前台服务：PARTIAL_WAKE_LOCK 不使用；持续 GPS/Network Provider
  └→ GeofenceEngine：纯 Java 引擎，WGS-84，双样本 + 20s 停留 + 半径+精度判定
  └→ NativeStore：到访持久化（queue + 去重映射，原子提交，上限 500 条）
  └→ WebView 恢复可见时，网页 bridge 调用 drainVisits 拉取记录并落地 localStorage；
      全部成功后 ackVisits 删除已消费队列；失败不 ack，下次继续尝试
```

## 构建与安装

本项目**未附带** gradle-wrapper.jar（二进制不进仓库），需自行安装 Gradle 8.9＋Android SDK 35 或 Android Studio。命令行：

```bash
# 同步网页资产（每次改动网页后重新执行）
node tools/sync_android.mjs

# 需要系统已安装 JDK 17 + Android SDK，并设置 ANDROID_SDK_ROOT/ANDROID_HOME
cd android
gradle :app:assembleDebug          # 或 Android Studio 直接打开 android/ 目录构建
```

产出 `android/app/build/outputs/apk/debug/app-debug.apk`，侧载安装到真机。

### 本机已踩过的构建坑（照做即可）

- 仓库路径含中文 → `android/gradle.properties` 必须保留 `android.overridePathCheck=true`（否则 AGP 直接报 non-ASCII 路径）。
- `MainActivity` 用 `BuildConfig.DEBUG` → `android/app/build.gradle` 需要 `buildFeatures { buildConfig true }`。
- `ANDROID_HOME` 未设时在 `android/local.properties` 写 `sdk.dir=<Android SDK 绝对路径>`（已 gitignore）。
- 新增 `js/*.js` / `css/*.css` 必须加进 `tools/sync_android.mjs` 的 ASSETS 白名单，否则 APK 里缺文件 → 白屏。`node tools/check_refs.cjs` 现在会拦（android sync assets 检查）。
- 真机连不上：`adb devices -l` 显示 `offline` / 无序列号先解锁平板并允许「USB 调试」，再 `adb kill-server && adb start-server`；`ADB_LIBUSB=1 adb devices -l` 有时能显示序列号但仍 offline，不算连上。
- 装/启：`adb -s <serial> install -r android/app/build/outputs/apk/debug/app-debug.apk` → `adb -s <serial> shell am start -n com.youjian.app/.MainActivity`。

## 课堂验收清单（提审前逐项打钩）

### 权限与启动
- [ ] 首次点「开启后台定位」依次弹出：精确位置 → 通知 → 始终允许
- [ ] 任一项拒绝：按钮保持「开启后台定位」可用态，toast 明确提示“需在设置中允许”
- [ ] 允许后：状态条显示“后台服务运行中”；通知栏出现「又见 · 后台到访记录」常驻通知
- [ ] 从通知操作/应用内「停止定位服务」可立即停止，定位标签消失、记录不再增长
- [ ] 强制停止应用（设置→应用→强制停止）后不会自启；重新打开应用需再次手动开启

### 锁屏到访
- [ ] 在任一入党地点附近步行，锁屏 ≥1 分钟，解锁后网页「最近后台到访」出现记录（含停留秒数）
- [ ] 记录显示的到访时间与实际一致；同一地点 24h 内不重复记；队列上限 500 条
- [ ] 关闭定位后再开，或反复进出地点，不重复计数

### 可靠性
- [ ] 拒绝通知权限 → 服务不起动，网页 shows “通知：未允许”
- [ ] 拒绝始终允许 → 服务不起动，网页 shows “后台位置：未允许”
- [ ] 关闭屏幕旋转/杀后台后，重新打开 App，原有队列位置不变（队列仍在）
- [ ] 无网环境下到访仍记录到本地队列；联网后恢复自动 sync
- [ ] 模拟定位模式下**不会**触发后台到访（防作弊）

### 诚实边界
- 后台服务**不记录步数、不采集后台轨迹点**，只在进入/离开地点围栏时留一条到访。
- 设备启动不自动恢复服务（未声明 BOOT_COMPLETED、Reveiver 或 REQUEST_IGNORE_BATTERY_OPTIMIZATIONS）：用户强杀后服务停止，需重新开启。
- 无法保证国产 ROM 的强杀行为；厂商省电策略可能导致服务被杀，请在「最近任务」锁住应用。

## 桥接协议（js/background.js ↔ Native）

请求由 `window.YoujianNative.postMessage(JSON.stringify({id, type, payload}))` 发出；原生异步回推：

- 状态：`{type:'status', status:{...platform,
  running, permission, backgroundPermission, notificationPermission, pendingCount, lastError}}`
- 单发定位：`{type:'location', location:{lat,lng,accuracy,ts}}`
- 响应：`{id, ok:true, result:{...}}` 或 `{id, ok:false, error:{code,message}}`

方法：`status | start({points,dwellMs}) | stop | syncPoints{points} | drainVisits | ackVisits{ids} | openSettings`

- `drainVisits` **只读不删**；网页把记录合并进 localStorage 后调 `ackVisits`，原生才删除；localStorage 写满导致合并失败不会 ack，到访不丢。
- 桥仅向 `https://appassets.androidplatform.net` 主 frame 注入；远程页面拿不到 `window.YoujianNative`。

## 已知限制

- 未附 gradle-wrapper.jar；需本机 Gradle ≥ 8.9 或 Android Studio 打开。
- 未在真实设备验证（本仓库开发机无 Android SDK/adb）：**APK 安装、锁屏到访、通知停止** 均为关键验收项，请以真机清单逐项确认。
- 引擎按精度 ≤80m 且「到点距离 + 精度 ≤ 围栏半径」判定进入；半径太小（< 60m）的地点可能连续采不到满足条件，UI 中半径 <60m 的点建议先放大半径。
- 围栏内 ≥2 次有效修正、间隔 ≤15s、累计停留 ≥20s，才算一次到访；24 小时去重。
- 只消费系统定位。未获得 LOCATION_ACCURACY_LOCATION（Android 12+）时仍可用，但精度低于要求时不产生到访。

## 高德地图（V1.4.0）

- `MainActivity` 的 CSP `script-src` 加 `https://webapi.amap.com`（高德 JS API 2.0 脚本域名），否则 WebView 白屏。
- `tools/sync_android.mjs` ASSETS 白名单含 `js/map-amap.js`；`sw.js` 缓存清单与 `tools/check_refs.cjs` 已同步。
- 高德地图需要联网与 `securityJsCode` / `serviceHost`（BYOK 在「我的 → 高德地图密钥」填写）；加载失败回退旧 Leaflet 免 key 地图。
