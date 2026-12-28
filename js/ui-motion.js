/* ========== ui-motion.js · shadcn 风格动效层（无依赖；任一步失败都不影响主逻辑） ==========
 *  1) 启动 loader —— 12×8 像素格 + 「loading 又见」+ 10 块进度格
 *  2) 滚动/切页显形 —— IntersectionObserver → .sh-reveal.sh-in（台阶步进 + 阶梯延迟）
 *  3) 数字滚动 —— MutationObserver 监听数值变化，用 rAF 台阶 tween
 *  全部尊重 prefers-reduced-motion。
 * ========================================================================== */
(function (global) {
  'use strict';
  var doc = global.document;
  if (!doc) return;
  var reduce = false;
  try { reduce = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) {}
  var now = function () { return (global.performance && global.performance.now) ? global.performance.now() : Date.now(); };

  /* ---------- 1. 启动 loader ---------- */
  function setupLoader() {
    var el = doc.getElementById('sh-loader');
    if (!el) return;
    var grid = el.querySelector('.sh-loader__grid');
    if (grid && !grid.childElementCount) {
      var frag = doc.createDocumentFragment();
      for (var i = 0; i < 96; i++) frag.appendChild(doc.createElement('i'));
      grid.appendChild(frag);
    }
    var cells = el.querySelectorAll('.sh-loader__cells > i');
    var idx = 0, timer = 0, finished = false;

    function done() {
      if (finished) return;
      finished = true;
      if (timer) clearInterval(timer);
      for (var k = 0; k < cells.length; k++) cells[k].classList.add('is-on');
      el.classList.add('is-done');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 700);
    }

    if (reduce) { done(); return; }

    /* 调试口：?loaderhold=1（秒）时把加载屏多留一会儿（便于截图/录屏验证） */
    var hm = /[?&]loaderhold(?:=(\d+))?\b/.exec(String(global.location && global.location.search || ''));
    var holdMs = hm ? Math.min(30000, (Number(hm[1]) || 3) * 1000) : 0;
    if (holdMs) el.style.animation = 'none';   /* 调试保持时别让 CSS 4s failsafe 先藏掉 */

    var gridCells = grid ? grid.children : null;
    if (gridCells) {
      for (var j = 0; j < gridCells.length; j++) gridCells[j].style.setProperty('--i', String(j % 12 + Math.floor(j / 12)));
    }

    timer = setInterval(function () { if (idx < cells.length) cells[idx++].classList.add('is-on'); }, 70);

    var started = now();
    function onLoad() {
      setTimeout(done, Math.max(0, 560 - (now() - started)));
    }
    if (!holdMs) {
      if (doc.readyState === 'complete') onLoad();
      else global.addEventListener('load', onLoad, { once: true });
    }
    setTimeout(done, holdMs || 2200);   /* 兜底：无论如何 2.2s 内收起 */
  }

  /* ---------- 2. 滚动 / 切页显形 ---------- */
  var REVEAL = [
    '.view h2', '.view .page-kicker', '.view .list-head', '.view .card', '.view .point-card',
    '.view .feed-card', '.view .souvenir', '.view .challenge-card',
    '.view .compose-card', '.view .filter-row', '.view .generator-toolbar', '.view .search-box',
    '.view .network-note', '.view .rule-banner', '.view .stats-row'
  ].join(',');

  function setupReveal() {
    if (reduce || typeof global.IntersectionObserver !== 'function') return;
    var io = new global.IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        var en = entries[i];
        if (!en.isIntersecting) continue;
        var el = en.target;
        try { el.style.transitionDelay = Math.min(i, 5) * 45 + 'ms'; } catch (_) {}
        el.classList.add('sh-in');
        io.unobserve(el);
      }
    }, { threshold: 0.04, rootMargin: '0px 0px -4% 0px' });

    function mark(root) {
      var list = root.querySelectorAll(REVEAL);
      for (var i = 0; i < list.length; i++) {
        var el = list[i];
        if (el.classList.contains('sh-reveal')) continue;
        el.classList.add('sh-reveal');
        io.observe(el);
      }
    }

    mark(doc);
    var mo = new global.MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var added = muts[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var n = added[j];
          if (n.nodeType !== 1) continue;
          if (n.matches && n.matches(REVEAL) && !n.classList.contains('sh-reveal')) {
            n.classList.add('sh-reveal');
            io.observe(n);
          }
          if (n.querySelectorAll) mark(n);
        }
      }
    });
    if (doc.body) mo.observe(doc.body, { childList: true, subtree: true });

    /* 兜底：2.4s 后把当前页签还没显形的元素全部显形，绝不让内容留白 */
    setTimeout(function () {
      var rest = doc.querySelectorAll('.view.active .sh-reveal:not(.sh-in)');
      for (var i = 0; i < rest.length; i++) rest[i].classList.add('sh-in');
    }, 2400);
  }

  /* ---------- 3. 数字滚动 ---------- */
  var COUNTERS = '#points-value,#hero-points,#stat-checkins,#stat-places,#stat-streak,#prog-cur,#me-points,#me-souvenirs,#me-places';

  function setupCounters() {
    var els = doc.querySelectorAll(COUNTERS);
    if (!els.length) return;

    function parse(text) {
      var t = String(text == null ? '' : text).trim().replace(/,/g, '');
      return /^\d+$/.test(t) ? parseInt(t, 10) : null;
    }
    function tween(el, from, to) {
      el.__shCounting = true;
      var t0 = now(), ms = 420;
      (function step(t) {
        var p = Math.min(1, (t - t0) / ms);
        el.textContent = String(Math.round(from + (to - from) * p));
        if (p < 1) global.requestAnimationFrame(step);
        else { el.textContent = String(to); el.__shCounting = false; }
      })(t0);
    }
    function sync(el) {
      if (el.__shCounting) return;
      var v = parse(el.textContent);
      if (v === null) { el.__shCount = null; return; }
      var prev = el.__shCount;
      el.__shCount = v;
      if (typeof prev === 'number' && prev !== v) tween(el, prev, v);
    }

    for (var i = 0; i < els.length; i++) els[i].__shCount = parse(els[i].textContent);
    var mo = new global.MutationObserver(function () {
      for (var i = 0; i < els.length; i++) sync(els[i]);
    });
    for (var j = 0; j < els.length; j++) mo.observe(els[j], { childList: true, characterData: true, subtree: true });
  }

  function boot() {
    try { setupLoader(); } catch (_) {}
    try { setupReveal(); } catch (_) {}
    try { setupCounters(); } catch (_) {}
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();

  global.UIMotion = { version: 1 };
})(typeof window !== 'undefined' ? window : globalThis);
