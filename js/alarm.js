/**
 * alarm.js —— 跌倒报警：全屏红屏 + 蜂鸣 + 震动 + 倒计时；超时自动通知紧急联系人
 */
(function () {
  'use strict';
  var App = window.App = window.App || {};
  var $ = function (id) { return document.getElementById(id); };

  var st = {
    active: false,
    test: false,
    timer: null,
    remaining: 0,
    stateLabel: '',
    message: '',
    smsUri: '',
    notified: false
  };

  var audio = null, beepTimer = null;

  function beep(on) {
    if (!on) {
      if (beepTimer) { clearInterval(beepTimer); beepTimer = null; }
      return;
    }
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var play = function () {
        var o = audio.createOscillator(), g = audio.createGain();
        o.type = 'square'; o.frequency.value = 880; g.gain.value = 0.08;
        o.connect(g); g.connect(audio.destination);
        o.start(); o.stop(audio.currentTime + 0.18);
      };
      play();
      beepTimer = setInterval(play, 700);
    } catch (e) { /* 无音频设备时忽略 */ }
  }

  function vibrate(p) {
    if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) {} }
  }

  function setCount(n) { $('alarmCount').textContent = Math.max(0, n); }
  function setStatus(text) { $('alarmStatus').textContent = text; }

  function trigger(info) {
    if (st.active) return;
    info = info || {};
    st.active = true;
    st.test = !!info.test;
    st.remaining = Math.max(5, Math.min(60, Number(App.settings.duration) || 15));
    st.stateLabel = info.state || '未识别';
    st.message = '';
    st.smsUri = '';
    st.notified = false;

    $('alarmTitle').textContent = st.test ? '测试报警' : '检测到跌倒';
    $('alarmSub').textContent = st.test
      ? '这是测试；倒计时结束后会按当前设置通知紧急联系人'
      : '如确认无事请立即取消；倒计时结束后将通知紧急联系人';
    $('alarmStatus').textContent = '';
    $('btnReopenSms').style.display = 'none';
    $('overlay').classList.add('show');
    setCount(st.remaining);

    beep(true);
    vibrate([300, 120, 300, 120, 600]);
    if (App.log) App.log('alarm start' + (st.test ? ' (test)' : ''));

    clearInterval(st.timer);
    st.timer = setInterval(tick, 1000);
  }

  function tick() {
    st.remaining--;
    setCount(st.remaining);
    if (st.remaining <= 0) {
      clearInterval(st.timer);
      st.timer = null;
      onTimeout();
    }
  }

  function onTimeout() {
    st.notified = true;
    st.message = App.Sms.renderMessage(App.settings.message, {
      state: st.stateLabel,
      time: new Date()
    });
    var webhook = (App.settings.webhook || '').trim();

    if (webhook) {
      setStatus('正在通过 Webhook 发送报警…');
      App.Sms.sendWebhook(webhook, {
        to: (App.settings.phone || '').trim(),
        message: st.message,
        state: st.stateLabel,
        event: 'fall',
        test: st.test,
        time: new Date().toISOString()
      }).then(function (r) {
        if (r.ok) {
          setStatus('已通过 Webhook 通知紧急联系人');
          if (App.toast) App.toast('报警已发送', 'ok');
        } else {
          setStatus('Webhook 发送失败，改用短信 App 预填');
          fallbackSms();
        }
      });
    } else {
      fallbackSms();
    }
  }

  function fallbackSms() {
    var phone = (App.settings.phone || '').trim();
    if (!phone) {
      setStatus('未设置紧急联系人手机号：无法发送短信（请在设置页填写）');
      return;
    }
    st.smsUri = App.Sms.buildUri(phone, st.message);
    $('btnReopenSms').style.display = '';
    setStatus('正在打开短信 App 并预填报警内容，请点击“发送”');
    App.Sms.openUri(st.smsUri);
    setTimeout(function () {
      if (st.active && st.smsUri) {
        setStatus('若短信 App 没有自动弹出，请点下方“打开短信 App”并发送');
      }
    }, 1600);
  }

  function cancel() {
    if (!st.active) return;
    clearInterval(st.timer);
    st.timer = null;
    beep(false);
    if (navigator.vibrate) { try { navigator.vibrate(0); } catch (e) {} }
    $('overlay').classList.remove('show');
    st.active = false;
    if (App.monitor && App.monitor.onAlarmClosed) App.monitor.onAlarmClosed();
    if (App.log) App.log('alarm canceled');
  }

  function init() {
    $('btnImOk').addEventListener('click', cancel);
    $('btnReopenSms').addEventListener('click', function () {
      if (st.smsUri) App.Sms.openUri(st.smsUri);
    });
  }

  App.alarm = {
    init: init,
    warmup: function () {
      // 在用户手势里先创建/恢复音频上下文，报警时才能可靠发声
      try {
        if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
        if (audio.state === 'suspended') audio.resume();
      } catch (e) {}
    },
    trigger: trigger,
    cancel: cancel,
    isActive: function () { return st.active; },
    isTest: function () { return st.test; },
    state: function () { return st; }
  };
})();
