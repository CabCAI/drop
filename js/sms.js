/**
 * sms.js —— 报警短信
 *
 * 纯静态网页无法"静默发送短信"（浏览器没有这个权限），所以这里两层：
 *   1) 配置了 Webhook：直接 POST 给服务端（可在 Cloudflare Worker / 自建服务器里调 Twilio、阿里云短信）—— 真正自动发送；
 *   2) 没配 Webhook：生成 sms: 链接打开短信 App 并预填内容，需要用户点一下"发送"（iOS/Android 都支持）。
 */
(function () {
  'use strict';
  var App = window.App = window.App || {};

  function pad(n) { return String(n).padStart(2, '0'); }

  function formatTime(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function renderMessage(tpl, info) {
    info = info || {};
    var t = (tpl && String(tpl).trim()) ? String(tpl) : App.DEFAULT_SMS;
    var timeStr = info.time
      ? (info.time instanceof Date ? formatTime(info.time) : String(info.time))
      : formatTime();
    return t.replace(/\{time\}/g, timeStr)
            .replace(/\{state\}/g, info.state || '未知');
  }

  /** 生成 sms: 链接；iOS 用 &body=，Android 用 ?body= */
  function buildUri(phone, message) {
    var p = String(phone || '').replace(/[^\d+]/g, '');
    var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
                (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return 'sms:' + p + (isIOS ? '&' : '?') + 'body=' + encodeURIComponent(message);
  }

  function sendWebhook(url, payload) {
    if (!url) return Promise.resolve({ ok: false, error: '未配置 Webhook' });
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return { ok: res.ok, status: res.status };
    }).catch(function (err) {
      return { ok: false, error: String(err && err.message || err) };
    });
  }

  /** 打开短信 App（测试里可以替换它） */
  function openUri(uri) {
    try {
      var a = document.createElement('a');
      a.href = uri;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { a.remove(); }, 1000);
    } catch (e) {
      try { window.location.href = uri; } catch (e2) {}
    }
  }

  App.Sms = {
    formatTime: formatTime,
    renderMessage: renderMessage,
    buildUri: buildUri,
    sendWebhook: sendWebhook,
    openUri: openUri
  };
})();
