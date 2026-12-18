/**
 * Cloudflare Worker：把 Drop Sensor 的报警 Webhook 转成短信（Twilio 示例）
 *
 * 部署：
 *   1) 注册 Cloudflare → Workers → Create Worker，粘贴本文件内容
 *   2) Settings → Variables and Secrets 添加：
 *        TWILIO_ACCOUNT_SID  (必填)
 *        TWILIO_AUTH_TOKEN   (必填)
 *        TWILIO_FROM         (必填，Twilio 购买的号码，如 +15551234567)
 *        DEFAULT_TO          (选填，默认收件人)
 *        SHARED_KEY          (选填，简单口令；填了之后网页 Webhook URL 要带 ?key=口令)
 *   3) 发布后得到 https://xxx.workers.dev/sms，填进网页设置页的“Webhook 地址”
 *
 * 收到 POST JSON: { to, message, state, event, test, time }
 * 返回: { ok: true, sid, status }
 *
 * 说明：中国大陆手机号必须使用 E.164（+86...）；Twilio 向中国大陆发短信需要
 * 完成号码/实名等合规配置，且是付费服务。也可以把 fetch 那段换成阿里云短信 / 其他服务商 API。
 */

export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    };
    const json = (obj, status) => new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);

    const url = new URL(request.url);
    if (env.SHARED_KEY && url.searchParams.get('key') !== env.SHARED_KEY) {
      return json({ ok: false, error: 'forbidden' }, 403);
    }

    let data;
    try { data = await request.json(); } catch (e) { return json({ ok: false, error: 'bad json' }, 400); }

    let to = String(data.to || env.DEFAULT_TO || '').replace(/[^\d+]/g, '');
    if (/^1\d{10}$/.test(to)) to = '+86' + to;         // 中国大陆 11 位手机号补 +86
    const body = String(data.message || 'Fall detected');
    if (!to) return json({ ok: false, error: 'missing phone' }, 400);

    const sid = env.TWILIO_ACCOUNT_SID;
    const token = env.TWILIO_AUTH_TOKEN;
    const from = env.TWILIO_FROM;
    if (!sid || !token || !from) return json({ ok: false, error: 'twilio env missing' }, 500);

    const form = new URLSearchParams({ To: to, From: from, Body: body });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + btoa(sid + ':' + token),
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: form.toString()
    });

    const text = await res.text();
    let parsed;
    try { parsed = JSON.parse(text); } catch (e) { parsed = { raw: text }; }

    if (!res.ok) return json({ ok: false, error: 'twilio', detail: parsed }, 502);
    return json({ ok: true, sid: parsed.sid, status: parsed.status });
  }
};
