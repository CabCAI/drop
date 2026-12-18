/**
 * monitor.js —— 实时推理：50Hz 采样 → 64 点滑窗（每 8 点一次）→ 73 维特征 → 随机森林
 * 跌倒概率 = 手持跌倒 + 口袋跌倒；由敏感度决定阈值/连续命中帧数。
 */
(function () {
  'use strict';
  var App = window.App = window.App || {};
  var $ = function (id) { return document.getElementById(id); };

  var N = 64, HOP = 8;
  var ALPHA = 0.4;
  var FALL_IDX = [3, 7];

  var st = {
    running: false,
    samples: [],
    ema: null,
    hits: 0,
    armed: true,
    n: 0,
    last: null
  };

  function onSample(s) {
    if (!st.running) return;
    st.samples.push(s);
    if (st.samples.length > N) st.samples.shift();
    st.n++;
    if (st.samples.length === N && st.n % HOP === 0) infer();
  }

  function infer() {
    var win = new Float32Array(N * 6);
    for (var i = 0; i < N; i++) {
      var s = st.samples[i];
      var o = i * 6;
      win[o] = s[0]; win[o + 1] = s[1]; win[o + 2] = s[2];
      win[o + 3] = s[3]; win[o + 4] = s[4]; win[o + 5] = s[5];
    }
    var f = new Float64Array(Features.NFEAT);
    Features.extract(win, f);
    var raw = RF.predictProba(App.model, f);

    if (!st.ema) st.ema = Float64Array.from(raw);
    else for (i = 0; i < raw.length; i++) st.ema[i] = ALPHA * raw[i] + (1 - ALPHA) * st.ema[i];

    var best = 0;
    for (i = 1; i < st.ema.length; i++) if (st.ema[i] > st.ema[best]) best = i;
    var pFall = 0;
    for (i = 0; i < FALL_IDX.length; i++) pFall += st.ema[FALL_IDX[i]];

    handleFall(pFall, best);
    st.last = { probs: st.ema, best: best, pFall: pFall };
    if (App.onDecision) App.onDecision(st.ema, best, pFall);
  }

  function handleFall(pFall, best) {
    var s = App.settings;
    var level = Math.max(1, Math.min(5, Number(s.sensitivity) || 3));
    var m = App.SENSITIVITY[level];

    if (App.alarm && App.alarm.isActive()) { st.hits = 0; return; }

    if (!st.armed) {
      // 报警结束 / 取消后，必须回到明显的"非跌倒"状态才重新允许报警，避免躺着反复触发
      if (pFall < m.thr * 0.6) { st.armed = true; st.hits = 0; }
      return;
    }

    if (pFall >= m.thr) {
      st.hits++;
      if (st.hits >= m.need) {
        st.armed = false;
        st.hits = 0;
        // 报警文案用"哪一个跌倒类"，而不是当前概率最高的类（触发时最高类可能还是静止）
        var fallClass = (st.ema[3] >= st.ema[7]) ? 3 : 7;
        App.alarm.trigger({ state: App.model.classes[fallClass], pFall: pFall });
      }
    } else {
      st.hits = Math.max(0, st.hits - 1);
    }
  }

  function start() {
    if (st.running) return Promise.resolve();
    if (!App.model) { App.toast('模型未加载', 'err'); return Promise.resolve(); }
    return Sensor.start().then(function () {
      st.running = true;
      st.samples = [];
      st.ema = null;
      st.hits = 0;
      st.armed = true;
      st.n = 0;
      st.last = null;
      Sensor.onSample = onSample;
      if (App.onMonitorState) App.onMonitorState(true);
    }).catch(function (e) {
      App.toast(e && e.message ? e.message : '无法读取传感器', 'err');
      if (App.onMonitorState) App.onMonitorState(false);
    });
  }

  function stop() {
    if (!st.running) return;
    st.running = false;
    Sensor.onSample = null;
    Sensor.stop();
    if (App.alarm && App.alarm.isActive() && !App.alarm.isTest()) App.alarm.cancel();
    if (App.onMonitorState) App.onMonitorState(false);
  }

  App.monitor = {
    start: start,
    stop: stop,
    isRunning: function () { return st.running; },
    onSample: onSample,              // 供自检页模拟传感器
    onAlarmClosed: function () { st.hits = 0; st.armed = false; },
    last: function () { return st.last; }
  };
})();
