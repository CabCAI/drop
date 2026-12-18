/**
 * settings.js —— 设置（localStorage 持久化）＋ 灵敏度映射
 */
(function () {
  'use strict';
  var App = window.App = window.App || {};
  var $ = function (id) { return document.getElementById(id); };

  var KEY = 'drop-sensor-new.settings.v1';

  App.DEFAULT_SMS = '【跌倒报警】检测到使用者可能跌倒，请立即联系确认。时间：{time}，状态：{state}。';

  // 敏感度 1..5 -> 报警阈值与连续命中帧数（在导出的 330 条数据上做过阈值扫描）
  App.SENSITIVITY = [
    null,
    { label: '低', thr: 0.65, need: 3 },
    { label: '较低', thr: 0.60, need: 3 },
    { label: '中', thr: 0.55, need: 3 },
    { label: '高', thr: 0.45, need: 2 },
    { label: '最高', thr: 0.35, need: 2 }
  ];

  function defaults() {
    return {
      phone: '',
      message: App.DEFAULT_SMS,
      duration: 15,
      sensitivity: 3,
      webhook: '',
      keepAwake: true
    };
  }

  function load() {
    var d = defaults();
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && typeof s === 'object') {
          Object.keys(d).forEach(function (k) {
            if (s[k] !== undefined && s[k] !== null) d[k] = s[k];
          });
        }
      }
    } catch (e) { /* 忽略损坏的本地设置 */ }
    App.settings = d;
    return d;
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(App.settings)); } catch (e) { /* 隐私模式等 */ }
  }

  function initUI() {
    var S = App.settings;
    var phone = $('phone'), msg = $('smsText'), dur = $('duration'),
        sens = $('sensitivity'), webhook = $('webhook'), wake = $('keepAwake');

    phone.value = S.phone || '';
    msg.value = S.message || App.DEFAULT_SMS;
    dur.value = S.duration;
    sens.value = S.sensitivity;
    webhook.value = S.webhook || '';
    wake.checked = !!S.keepAwake;
    updateLabels();

    function updateLabels() {
      $('durationVal').textContent = S.duration + ' 秒';
      var m = App.SENSITIVITY[S.sensitivity] || App.SENSITIVITY[3];
      $('sensitivityVal').textContent = m.label;
      var a = App.SENSITIVITY[1].thr, b = App.SENSITIVITY[5].thr;
      $('sensitivityHint').textContent = '当前阈值 ' + m.thr.toFixed(2) + '，需连续命中 ' +
        m.need + ' 帧。数值越小越容易报警。';
    }

    phone.addEventListener('input', function () { S.phone = this.value.trim(); save(); });
    msg.addEventListener('input', function () {
      S.message = this.value || App.DEFAULT_SMS;
      save();
    });
    dur.addEventListener('input', function () {
      S.duration = Math.max(5, Math.min(60, Number(this.value) || 15));
      updateLabels(); save();
    });
    sens.addEventListener('input', function () {
      S.sensitivity = Math.max(1, Math.min(5, Number(this.value) || 3));
      updateLabels(); save();
    });
    webhook.addEventListener('input', function () { S.webhook = this.value.trim(); save(); });
    wake.addEventListener('change', function () { S.keepAwake = this.checked; save(); });

    $('resetText').addEventListener('click', function () {
      S.message = App.DEFAULT_SMS;
      msg.value = S.message;
      save();
      App.toast('已恢复默认短信内容', 'ok');
    });

    $('testAlarm').addEventListener('click', function () {
      if (!App.model) { App.toast('模型未加载', 'err'); return; }
      App.alarm.warmup(); App.alarm.trigger({ test: true, state: '测试报警' });
    });

    $('testWebhook').addEventListener('click', function () {
      var url = (S.webhook || '').trim();
      if (!url) { App.toast('先填 Webhook 地址', 'err'); return; }
      App.toast('正在测试 Webhook…');
      App.Sms.sendWebhook(url, {
        to: S.phone || '',
        message: App.Sms.renderMessage(S.message, { state: '测试', time: new Date() }),
        state: '测试',
        event: 'test',
        time: new Date().toISOString()
      }).then(function (r) {
        if (r.ok) App.toast('Webhook 返回成功', 'ok');
        else App.toast('Webhook 失败：' + (r.error || ('HTTP ' + r.status)), 'err');
      });
    });
  }

  App.Settings = { load: load, save: save, initUI: initUI, defaults: defaults };
})();
