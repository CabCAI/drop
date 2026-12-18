/**
 * app.js —— 骨架：两个页面（监测 / 设置）、Tab、启动
 */
(function () {
  'use strict';
  var App = window.App = window.App || {};
  var $ = function (id) { return document.getElementById(id); };

  var COLORS = ['#7c8ca3', '#34d399', '#fbbf24', '#ff4d4f',
                '#7c8ca3', '#34d399', '#fbbf24', '#ff4d4f'];
  var ICONS = { static: '🧍', walk: '🚶', run: '🏃', fall: '🤕' };

  var toastTimer = null;
  App.toast = function (msg, type) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'toast show' + (type ? ' ' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast' + (type ? ' ' + type : ''); }, 3200);
  };
  App.log = function (msg) { try { console.log('[drop-sensor]', msg); } catch (e) {} };

  function kindOf(label) {
    if (/跌倒/.test(label)) return 'fall';
    if (/跑步/.test(label)) return 'run';
    if (/步行|走/.test(label)) return 'walk';
    return 'static';
  }

  function buildBars() {
    var box = $('bars');
    box.innerHTML = '';
    App.model.classes.forEach(function (name, i) {
      var row = document.createElement('div');
      row.className = 'bar-row';
      row.innerHTML = '<span class="lb"></span>' +
        '<span class="bar-track"><span class="bar-fill" style="background:' + COLORS[i] + '"></span></span>' +
        '<span class="vl">0%</span>';
      row.querySelector('.lb').textContent = name;
      box.appendChild(row);
    });
  }

  function updateBars(probs) {
    var rows = $('bars').children;
    for (var i = 0; i < rows.length; i++) {
      var v = Math.max(0, Math.min(1, probs[i] || 0));
      rows[i].querySelector('.bar-fill').style.width = (v * 100).toFixed(1) + '%';
      rows[i].querySelector('.vl').textContent = (v * 100).toFixed(0) + '%';
    }
  }

  App.onDecision = function (probs, best, pFall) {
    var label = App.model.classes[best];
    var k = kindOf(label);
    $('stateBox').dataset.k = k;
    $('stateIcon').textContent = ICONS[k] || '❔';
    $('stateName').textContent = label;
    $('stateHint').textContent = '置信度 ' + (probs[best] * 100).toFixed(0) + '%  ·  跌倒概率 ' +
      (pFall * 100).toFixed(0) + '%';
    updateBars(probs);
  };

  /* ---------------- 屏幕常亮 ---------------- */
  var wakeLock = null;
  function applyWakeLock(on) {
    if (!('wakeLock' in navigator)) return;
    if (on && App.settings.keepAwake) {
      if (wakeLock) return;
      navigator.wakeLock.request('screen').then(function (w) {
        wakeLock = w;
        w.addEventListener('release', function () { wakeLock = null; });
      }).catch(function () {});
    } else if (wakeLock) {
      try { wakeLock.release(); } catch (e) {}
      wakeLock = null;
    }
  }

  var rateTimer = null;

  App.onMonitorState = function (on) {
    $('monBtn').textContent = on ? '停止监测' : '开始监测';
    $('monBtn').classList.toggle('danger', !!on);
    if (App.alarm && !on && !App.alarm.isTest()) App.alarm.cancel();
    applyWakeLock(on);

    clearInterval(rateTimer);
    if (on) {
      $('stateBox').dataset.k = 'none';
      $('stateIcon').textContent = '⏳';
      $('stateName').textContent = '正在读取…';
      $('stateHint').textContent = '保持手机稳定，约 1.3 秒后开始识别';
      rateTimer = setInterval(function () {
        $('tagRate').textContent = '采样：' + Sensor.effectiveRate().toFixed(1) + ' Hz';
      }, 1000);
    } else {
      $('stateBox').dataset.k = 'none';
      $('stateIcon').textContent = '⏸';
      $('stateName').textContent = '未开始';
      $('stateHint').textContent = '点击“开始监测”';
      $('tagRate').textContent = '采样：—';
    }
  };

  function initTabs() {
    $('tabbar').addEventListener('click', function (e) {
      var b = e.target.closest('.tab');
      if (!b) return;
      var name = b.dataset.tab;
      Array.prototype.forEach.call(this.querySelectorAll('.tab'), function (t) {
        t.classList.toggle('active', t === b);
      });
      Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) {
        v.classList.toggle('active', v.id === 'view-' + name);
      });
      $('main').scrollTop = 0;
    });
  }

  function renderModelInfo() {
    var m = App.model.meta || {};
    var counts = (m.counts || []).join(' / ');
    $('modelInfo').innerHTML =
      '<div class="mi-row"><span>模型</span><b>随机森林 · ' + App.model.nTrees + ' 棵树 · ' +
        App.model.F + ' 维特征</b></div>' +
      '<div class="mi-row"><span>测试准确率</span><b>' + (m.acc * 100).toFixed(1) + '%</b></div>' +
      '<div class="mi-row"><span>训练/测试窗口</span><b>' + m.nTrain + ' / ' + m.nTest + '</b></div>' +
      '<div class="mi-row"><span>训练数据</span><b>330 条录制（' + counts + '）</b></div>' +
      '<div class="mi-row"><span>训练时间</span><b>' +
        (m.trainedAt ? new Date(m.trainedAt).toLocaleString('zh-CN', { hour12: false }) : '—') + '</b></div>';
  }

  function boot() {
    if (!window.__DROP_MODEL__) {
      $('statusLine').textContent = '模型文件缺失（js/model.js）';
      return;
    }
    App.model = window.__DROP_MODEL__;
    App.Settings.load();
    App.Settings.initUI();
    App.alarm.init();
    buildBars();
    renderModelInfo();
    initTabs();

    $('pillModelText').textContent = '模型 ' + (App.model.meta.acc * 100).toFixed(0) + '%';
    $('statusLine').textContent = '模型就绪 · ' + App.model.classes.length + ' 类';

    $('monBtn').addEventListener('click', function () {
      if (App.monitor.isRunning()) App.monitor.stop();
      else { App.alarm.warmup(); App.monitor.start(); }
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) applyWakeLock(App.monitor.isRunning());
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
