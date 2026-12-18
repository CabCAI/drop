/**
 * features.js —— 窗口特征提取 v2（训练与实时推理共用，保证完全一致）
 *
 * 输入：64 采样点 × 6 通道（ax ay az gx gy gz；m/s²、deg/s）
 * 输出：73 维特征
 *
 * v2 相比 v1 增加：三个加速度轴各自的频谱（主频/低中高频）、各轴过零率、
 * 自相关峰值与周期、模长分位数、三个陀螺轴各自的频谱。
 * 目的：把"手持步行/跑步"这种节奏差异明显、但幅值接近的类别分开。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Features = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var WIN = 64;
  var CH = 6;
  var FS = 50;
  var NFEAT = 73;
  var NBIN = 16;

  var COS = [], SIN = [], HANN = [];
  (function build() {
    for (var k = 0; k <= NBIN; k++) {
      COS[k] = new Float64Array(WIN);
      SIN[k] = new Float64Array(WIN);
      for (var n = 0; n < WIN; n++) {
        var ang = -2 * Math.PI * k * n / WIN;
        COS[k][n] = Math.cos(ang);
        SIN[k][n] = Math.sin(ang);
      }
    }
    for (var i = 0; i < WIN; i++) HANN[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1));
  })();

  function corr(a, b, ma, mb, sa, sb) {
    if (sa < 1e-9 || sb < 1e-9) return 0;
    var s = 0;
    for (var i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb);
    return s / (a.length * sa * sb);
  }

  /** 对一条序列做频谱分析：返回主频、低/中/高频能量（k<=3, 4..6, 7..16） */
  function spectrum(x, mean, binsOut) {
    var re = 0, im = 0, pLow = 0, pMid = 0, pHigh = 0, domK = 0, domP = -1, p;
    for (var k = 1; k <= NBIN; k++) {
      re = 0; im = 0;
      var ck = COS[k], sk = SIN[k];
      for (var t = 0; t < WIN; t++) {
        var xv = (x[t] - mean) * HANN[t];
        re += xv * ck[t];
        im += xv * sk[t];
      }
      p = (re * re + im * im) / WIN;
      if (k <= 3) pLow += p; else if (k <= 6) pMid += p; else pHigh += p;
      if (p > domP) { domP = p; domK = k; }
    }
    binsOut[0] = domK * FS / WIN;
    binsOut[1] = pLow;
    binsOut[2] = pMid;
    binsOut[3] = pHigh;
    return binsOut;
  }

  function zcr(x, mean) {
    var c = 0;
    for (var t = 1; t < WIN; t++) if ((x[t] - mean) * (x[t - 1] - mean) < 0) c++;
    return c * FS / (WIN - 1);
  }

  function percentile(arr, q) {
    var s = Array.prototype.slice.call(arr).sort(function (a, b) { return a - b; });
    var idx = Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * q)));
    return s[idx];
  }

  /**
   * @param {Float32Array|Float64Array} buf 长度 WIN*CH，行优先
   * @param {Float64Array} out 长度 73
   */
  function extract(buf, out) {
    out = out || new Float64Array(NFEAT);
    var N = WIN, CHs = CH, i, t, c;

    var mean = new Float64Array(CHs), sq = new Float64Array(CHs),
        vmin = new Float64Array(CHs), vmax = new Float64Array(CHs);
    for (c = 0; c < CHs; c++) { vmin[c] = Infinity; vmax[c] = -Infinity; }

    var ax = new Float64Array(N), ay = new Float64Array(N), az = new Float64Array(N);
    var gx = new Float64Array(N), gy = new Float64Array(N), gz = new Float64Array(N);
    var tmp = new Float64Array(CHs);

    for (t = 0; t < N; t++) {
      var o = t * CHs;
      var v0 = buf[o], v1 = buf[o + 1], v2 = buf[o + 2];
      var v3 = buf[o + 3], v4 = buf[o + 4], v5 = buf[o + 5];
      ax[t] = v0; ay[t] = v1; az[t] = v2; gx[t] = v3; gy[t] = v4; gz[t] = v5;
      tmp[0] = v0; tmp[1] = v1; tmp[2] = v2; tmp[3] = v3; tmp[4] = v4; tmp[5] = v5;
      for (c = 0; c < CHs; c++) {
        var v = tmp[c];
        mean[c] += v; sq[c] += v * v;
        if (v < vmin[c]) vmin[c] = v;
        if (v > vmax[c]) vmax[c] = v;
      }
    }
    var sd = new Float64Array(CHs);
    for (c = 0; c < CHs; c++) { mean[c] /= N; sd[c] = Math.sqrt(Math.max(0, sq[c] / N - mean[c] * mean[c])); }

    var mag = new Float64Array(N), gmag = new Float64Array(N);
    var meanMag = 0, sqMag = 0, maxMag = -Infinity, minMag = Infinity;
    var meanGmag = 0, sqGmag = 0, maxGmag = -Infinity;
    var sma = 0, freefall = 0, impact = 0;
    for (t = 0; t < N; t++) {
      var m = Math.sqrt(ax[t] * ax[t] + ay[t] * ay[t] + az[t] * az[t]);
      var gm = Math.sqrt(gx[t] * gx[t] + gy[t] * gy[t] + gz[t] * gz[t]);
      mag[t] = m; gmag[t] = gm;
      meanMag += m; sqMag += m * m;
      if (m > maxMag) maxMag = m;
      if (m < minMag) minMag = m;
      meanGmag += gm; sqGmag += gm * gm;
      if (gm > maxGmag) maxGmag = gm;
      sma += Math.abs(ax[t]) + Math.abs(ay[t]) + Math.abs(az[t]);
      if (m < 3.0) freefall++;
      if (m > 25.0) impact++;
    }
    meanMag /= N; meanGmag /= N;
    var sdMag = Math.sqrt(Math.max(0, sqMag / N - meanMag * meanMag));
    var sdGmag = Math.sqrt(Math.max(0, sqGmag / N - meanGmag * meanGmag));
    sma /= N;

    // jerk
    var maxJerk = 0, sumJerk = 0, sqJerk = 0;
    for (t = 1; t < N; t++) {
      var j = Math.abs(mag[t] - mag[t - 1]);
      if (j > maxJerk) maxJerk = j;
      sumJerk += j; sqJerk += j * j;
    }
    var meanJerk = sumJerk / (N - 1);
    var sdJerk = Math.sqrt(Math.max(0, sqJerk / (N - 1) - meanJerk * meanJerk));

    // 模长频谱
    var magSpec = [0, 0, 0, 0];
    spectrum(mag, meanMag, magSpec);
    var pLow = magSpec[1], pMid = magSpec[2], pHigh = magSpec[3],
        pTotal = pLow + pMid + pHigh, domFreq = magSpec[0];

    // 频谱熵（再算一次各 bin）
    var entropy = 0;
    if (pTotal > 1e-12) {
      for (var k = 1; k <= NBIN; k++) {
        var re = 0, im = 0, ck = COS[k], sk = SIN[k];
        for (t = 0; t < N; t++) {
          var xv = (mag[t] - meanMag) * HANN[t];
          re += xv * ck[t]; im += xv * sk[t];
        }
        var pk = ((re * re + im * im) / WIN) / pTotal;
        if (pk > 1e-12) entropy -= pk * Math.log(pk);
      }
      entropy /= Math.log(NBIN);
    }

    var zcrMag = zcr(mag, meanMag);

    // 重力方向
    var norm = Math.sqrt(mean[0] * mean[0] + mean[1] * mean[1] + mean[2] * mean[2]);
    var gx0 = 0, gy0 = 0, gz0 = 0, tilt = 0;
    if (norm > 1e-6) {
      gx0 = mean[0] / norm; gy0 = mean[1] / norm; gz0 = mean[2] / norm;
      tilt = Math.acos(Math.max(-1, Math.min(1, gz0))) * 180 / Math.PI;
    }

    // 自相关（模长，去均值），lag 8..40
    var bestAc = -1, bestLag = 8;
    if (sdMag > 1e-9) {
      for (var lag = 8; lag <= 40; lag++) {
        var s = 0;
        for (t = 0; t + lag < N; t++) s += (mag[t] - meanMag) * (mag[t + lag] - meanMag);
        var ac = s / ((N - lag) * sdMag * sdMag);
        if (ac > bestAc) { bestAc = ac; bestLag = lag; }
      }
    } else {
      bestAc = 0; bestLag = 0;
    }

    out[0] = mean[0]; out[1] = mean[1]; out[2] = mean[2];
    out[3] = sd[0]; out[4] = sd[1]; out[5] = sd[2];
    out[6] = vmax[0]; out[7] = vmax[1]; out[8] = vmax[2];
    out[9] = vmin[0]; out[10] = vmin[1]; out[11] = vmin[2];
    out[12] = meanMag; out[13] = sdMag; out[14] = maxMag; out[15] = minMag;
    out[16] = sma;
    out[17] = meanGmag; out[18] = sdGmag; out[19] = maxGmag;
    out[20] = Math.abs(mean[3]); out[21] = Math.abs(mean[4]); out[22] = Math.abs(mean[5]);
    out[23] = maxJerk; out[24] = meanJerk; out[25] = sdJerk;
    out[26] = domFreq;
    out[27] = pLow; out[28] = pMid; out[29] = pHigh; out[30] = pTotal;
    out[31] = entropy;
    out[32] = zcrMag;
    out[33] = gx0; out[34] = gy0; out[35] = gz0; out[36] = tilt;
    out[37] = corr(ax, ay, mean[0], mean[1], sd[0], sd[1]);
    out[38] = corr(ay, az, mean[1], mean[2], sd[1], sd[2]);
    out[39] = corr(ax, az, mean[0], mean[2], sd[0], sd[2]);
    out[40] = freefall / N;
    out[41] = impact / N;

    // ---- v2 新增：42..72 ----
    var spec = [0, 0, 0, 0];
    var axes = [ax, ay, az];
    for (i = 0; i < 3; i++) {
      spectrum(axes[i], mean[i], spec);
      out[42 + i] = spec[0];                 // 主频
      out[45 + i] = spec[1];                 // 低频能量
      out[48 + i] = spec[2];                 // 中频
      out[51 + i] = spec[3];                 // 高频
      out[54 + i] = zcr(axes[i], mean[i]);   // 过零率
    }
    out[57] = bestAc;
    out[58] = bestLag;
    out[59] = percentile(mag, 0.9);
    out[60] = percentile(mag, 0.1);

    var gaxes = [gx, gy, gz];
    for (i = 0; i < 3; i++) {
      spectrum(gaxes[i], mean[3 + i], spec);
      out[61 + i] = spec[0];                 // 陀螺主频
      out[64 + i] = spec[1];
      out[67 + i] = spec[2];
      out[70 + i] = spec[3];
    }
    return out;
  }

  var NAMES = [
    'meanAx', 'meanAy', 'meanAz', 'stdAx', 'stdAy', 'stdAz',
    'maxAx', 'maxAy', 'maxAz', 'minAx', 'minAy', 'minAz',
    'meanMag', 'stdMag', 'maxMag', 'minMag', 'sma',
    'meanGmag', 'stdGmag', 'maxGmag', 'meanGx', 'meanGy', 'meanGz',
    'maxJerk', 'meanJerk', 'stdJerk', 'domFreq', 'pLow', 'pMid', 'pHigh', 'pTotal',
    'specEntropy', 'zcr', 'gravX', 'gravY', 'gravZ', 'tilt',
    'corrXY', 'corrYZ', 'corrXZ', 'freefall', 'impact',
    'domFreqX', 'domFreqY', 'domFreqZ',
    'pLowX', 'pLowY', 'pLowZ', 'pMidX', 'pMidY', 'pMidZ', 'pHighX', 'pHighY', 'pHighZ',
    'zcrX', 'zcrY', 'zcrZ', 'acPeak', 'acLag', 'magP90', 'magP10',
    'domFreqGx', 'domFreqGy', 'domFreqGz',
    'pLowGx', 'pLowGy', 'pLowGz', 'pMidGx', 'pMidGy', 'pMidGz', 'pHighGx', 'pHighGy', 'pHighGz'
  ];

  return { WIN: WIN, CH: CH, FS: FS, NFEAT: NFEAT, extract: extract, NAMES: NAMES };
});
