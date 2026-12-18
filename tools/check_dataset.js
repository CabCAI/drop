// 检查导出的 JSON 里是否混入了自检页的合成数据（synth(cls, 1000+cls*100+r)）
const fs = require('fs');
const path = require('path');

const p = process.argv[2] || 'C:\\Users\\17824\\Desktop\\Cab\\北理\\各种作业\\人工智能导论课\\drop-sensor-20261218-1539.json';
const d = JSON.parse(fs.readFileSync(p, 'utf8'));

function synth(cls, seed) {
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.2;
  const N = 750, place = cls < 4 ? 'hand' : 'pocket', kind = cls % 4;
  const gv = place === 'hand' ? [0.05, 0.15, 0.98] : [0.10, 0.97, 0.20];
  const buf = new Float32Array(N * 6);
  const f = kind === 1 ? 1.7 + rnd() * 0.5 : kind === 2 ? 2.7 + rnd() * 0.7 : 0;
  const amp = kind === 1 ? 2.5 + rnd() * 1.5 : kind === 2 ? 7 + rnd() * 3 : 0.15;
  const gamp = kind === 1 ? 28 + rnd() * 20 : kind === 2 ? 80 + rnd() * 60 : 2;
  const ph = rnd() * 6.28, fallAt = kind === 3 ? 300 + ((rnd() * 200) | 0) : -1;
  for (let t = 0; t < N; t++) {
    const tt = t / 50;
    let ax = gv[0] * 9.81 + gauss() * 0.25, ay = gv[1] * 9.81 + gauss() * 0.25, az = gv[2] * 9.81 + gauss() * 0.25;
    let gx = gauss() * 1.5, gy = gauss() * 1.5, gz = gauss() * 1.5;
    if (kind === 1 || kind === 2) {
      const w = 2 * Math.PI * f * tt + ph, s1 = Math.sin(w), s2 = Math.sin(2 * w + 0.7);
      ax += amp * s1 * 0.8; ay += amp * s2 * 0.6; az += amp * (0.9 * s1 + 0.35 * s2);
      gx += gamp * s1; gy += gamp * 0.6 * s2; gz += gamp * 0.4 * s1;
    }
    if (kind === 3 && t >= fallAt - 40) {
      const rel = t - fallAt;
      if (rel < -20) { const k = (rel + 40) / 20; ax *= 1 - 0.8 * k; ay *= 1 - 0.8 * k; az *= 1 - 0.8 * k; }
      else if (rel < 0) { ax *= 0.2; ay *= 0.2; az *= 0.2; gx += 120; gy -= 90; gz += 60; }
      else if (rel < 12) {
        const k2 = 1 - rel / 12;
        ax += 18 * k2 * (place === 'hand' ? 1 : -0.6); ay += -14 * k2; az += 26 * k2;
        gx += 260 * k2; gy -= 180 * k2; gz += 140 * k2;
      } else {
        ax = (place === 'hand' ? 1.2 : 8.5) + gauss() * 0.15;
        ay = (place === 'hand' ? -9.0 : 4.0) + gauss() * 0.15;
        az = (place === 'hand' ? 3.5 : 3.0) + gauss() * 0.15;
        gx = gauss() * 1.2; gy = gauss() * 1.2; gz = gauss() * 1.2;
      }
    }
    const o = t * 6;
    buf[o] = ax; buf[o + 1] = ay; buf[o + 2] = az;
    buf[o + 3] = gx; buf[o + 4] = gy; buf[o + 5] = gz;
  }
  return buf;
}

const synthCount = new Array(8).fill(0);
const realCount = new Array(8).fill(0);
const synthIds = new Set();
for (let c = 0; c < 8; c++) {
  for (let r = 0; r < 20; r++) {
    const g = synth(c, 1000 + c * 100 + r);
    // 与每条录制比对前 30 个浮点
    const found = d.recordings.find(rec =>
      rec.cls === c && rec.samples.length === g.length &&
      Math.abs(rec.samples[0] - g[0]) < 1e-6 && Math.abs(rec.samples[1] - g[1]) < 1e-6 &&
      Math.abs(rec.samples[4] - g[4]) < 1e-6);
    if (found) { synthCount[c]++; synthIds.add(found.id); }
  }
}
d.recordings.forEach(r => { if (!synthIds.has(r.id)) realCount[r.cls]++; });

console.log('总录制:', d.recordings.length);
console.log('合成匹配数（自检页 160 条）:', synthCount.reduce((a, b) => a + b, 0), synthCount);
console.log('其余（真实采集）:', realCount.reduce((a, b) => a + b, 0), realCount);
console.log('id 去重:', new Set(d.recordings.map(r => r.id)).size);
