(function (root, factory) {
  const model = factory();
  if (typeof module === "object" && module.exports) module.exports = model;
  else root.DryingModel = model;
})(globalThis, function () {
  "use strict";
  const HOUR = 3600000;
  const POLICY = Object.freeze({
    vpdScale: 1,
    minimumVpd: 0.6,
    goodVpd: 1.2,
    rainProbability: 40,
    precipitation: 0.1,
    wind: 30,
    gust: 40,
    windBoostMax: 0.35,
    windCapKmh: 25,
    uncertaintyBand: 0.2,
    minFactor: 0.55,
    maxFactor: 1.8
  });

  const GARMENTS = Object.freeze({
    light: Object.freeze({ id: "light", label: "薄衣 · T恤", shortLabel: "薄衣", budget: 3.4 }),
    regular: Object.freeze({ id: "regular", label: "日常 · 卫衣牛仔", shortLabel: "日常", budget: 5.8 }),
    heavy: Object.freeze({ id: "heavy", label: "厚件 · 床单毛巾", shortLabel: "厚件", budget: 9.0 })
  });

  const finite = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const dayKey = (date, offsetSec = 8 * 3600) => new Date(date.getTime() + offsetSec * 1000).toISOString().slice(0, 10);
  const localHour = (date, offsetSec = 8 * 3600) => new Date(date.getTime() + offsetSec * 1000).getUTCHours();

  function airDeficit(temp, rh) {
    if (!finite(temp, -60, 60) || !finite(rh, 0, 100)) return null;
    return 0.6108 * Math.exp(17.27 * temp / (temp + 237.3)) * (1 - rh / 100);
  }

  function potentialScore(vpd) {
    return Number.isFinite(vpd) && vpd >= 0 ? 100 * vpd / (vpd + POLICY.vpdScale) : null;
  }

  function windFactor(wind) {
    if (!finite(wind, 0, 300)) return 1;
    return 1 + POLICY.windBoostMax * Math.min(wind, POLICY.windCapKmh) / POLICY.windCapKmh;
  }

  function clampFactor(k) {
    if (!Number.isFinite(k)) return 1;
    return Math.min(POLICY.maxFactor, Math.max(POLICY.minFactor, k));
  }

  function assessHour(hour) {
    const vpd = airDeficit(hour.temperature, hour.humidity);
    const rawScore = potentialScore(vpd);
    const missing = [];
    if (!finite(hour.temperature, -60, 60)) missing.push("温度");
    if (!finite(hour.humidity, 0, 100)) missing.push("湿度");
    if (!finite(hour.wind, 0, 300)) missing.push("风速");
    if (!finite(hour.gust, 0, 400)) missing.push("阵风");
    if (!finite(hour.precipitation, 0, 500)) missing.push("降水量");
    if (!finite(hour.rainProbability, 0, 100)) missing.push("降雨概率");
    if (![0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 97, 99].includes(hour.weatherCode)) missing.push("天气状况");
    const blockers = [];
    const wet = hour.precipitation >= POLICY.precipitation || hour.weatherCode >= 51;
    const rainWatch = wet || hour.rainProbability >= POLICY.rainProbability;
    if (hour.weatherCode >= 95) blockers.push("雷暴");
    else if ([56, 57, 66, 67, 71, 73, 75, 77, 85, 86].includes(hour.weatherCode)) blockers.push("冻雨或降雪");
    if (hour.wind >= POLICY.wind || hour.gust >= POLICY.gust) blockers.push("大风");
    if (Number.isFinite(hour.temperature) && hour.temperature <= 0) blockers.push("低温结冰");
    const suitable = !missing.length && !blockers.length && vpd >= POLICY.minimumVpd;
    const dryingRate = !missing.length && !blockers.length && Number.isFinite(vpd)
      ? Math.max(0, vpd * windFactor(hour.wind))
      : 0;
    return {
      ...hour,
      score: rawScore === null ? null : Math.round(rawScore),
      rawScore,
      vpd,
      dryingRate,
      missing,
      blockers,
      rainWatch,
      suitable
    };
  }

  function hourlyEvaporation(hour, k = 1) {
    if (!hour || hour.missing?.length || hour.blockers?.length || !Number.isFinite(hour.vpd)) return 0;
    return Math.max(0, clampFactor(k) * hour.vpd * windFactor(hour.wind));
  }

  function advice(hour) {
    if (!hour) return { text: "暂无天气数据", className: "okay" };
    if (hour.blockers.length) return { text: `${hour.blockers[0]}天气，暂不适合晾晒`, className: "bad" };
    if (hour.missing.length) return { text: "数据不完整", className: "okay" };
    if (hour.suitable && hour.rainWatch) return { text: "可挂内侧晾晒，留意飘雨", className: "okay" };
    if (hour.vpd >= POLICY.goodVpd) return { text: "空气干爽，很适合晾晒", className: "good" };
    if (hour.suitable) return { text: "可以晾晒，速度适中", className: "okay" };
    return { text: "空气偏潮，自然晾干较慢", className: "okay" };
  }

  function estimateDryTime(hours, options = {}) {
    const garment = GARMENTS[options.garment] || GARMENTS.regular;
    const k = clampFactor(options.k ?? 1);
    const band = Number.isFinite(options.band) ? options.band : POLICY.uncertaintyBand;
    const maxWindowHours = options.maxWindowHours ?? 24;
    const sorted = [...hours].sort((a, b) => a.date - b.date);
    const startMs = Number.isFinite(options.startMs)
      ? options.startMs
      : (sorted[0]?.date.getTime() ?? Date.now());
    const cutoffMs = startMs + maxWindowHours * HOUR;

    const targetMid = garment.budget;
    const targetFast = targetMid / (1 + band);
    const targetSlow = targetMid / Math.max(0.25, 1 - band);

    let acc = 0;
    let fastEnd = null;
    let expectedEnd = null;
    let slowEnd = null;
    let rainWatch = false;
    let maxRainProb = 0;
    let firstHour = null;
    let blocker = null;

    for (const hour of sorted) {
      const hStart = hour.date.getTime();
      const hEnd = hour.end.getTime();
      if (hEnd <= startMs) continue;
      if (hStart >= cutoffMs) break;
      const segStart = Math.max(hStart, startMs);
      const segEnd = Math.min(hEnd, cutoffMs);
      const dt = (segEnd - segStart) / HOUR;
      if (dt <= 0) continue;

      if (!firstHour) firstHour = hour;
      if (!blocker && hour.blockers.length) blocker = hour.blockers[0];

      const rate = hourlyEvaporation(hour, k);
      const gain = rate * dt;

      if (expectedEnd === null) {
        if (hour.rainWatch) rainWatch = true;
        if (Number.isFinite(hour.rainProbability)) maxRainProb = Math.max(maxRainProb, hour.rainProbability);
      }

      if (gain > 0) {
        if (fastEnd === null && acc + gain >= targetFast) {
          fastEnd = segStart + ((targetFast - acc) / rate) * HOUR;
        }
        if (expectedEnd === null && acc + gain >= targetMid) {
          expectedEnd = segStart + ((targetMid - acc) / rate) * HOUR;
        }
        if (slowEnd === null && acc + gain >= targetSlow) {
          slowEnd = segStart + ((targetSlow - acc) / rate) * HOUR;
        }
      }
      acc += gain;
      if (slowEnd !== null) break;
    }

    const blockedNow = Boolean(firstHour?.blockers.length);
    const progress = Math.min(100, Math.round((acc / targetMid) * 100));
    const expectedHours = expectedEnd !== null ? (expectedEnd - startMs) / HOUR : null;
    const minHours = fastEnd !== null ? (fastEnd - startMs) / HOUR : null;
    const maxHours = slowEnd !== null
      ? (slowEnd - startMs) / HOUR
      : (expectedHours !== null ? expectedHours * (1 + band * 1.15) : null);

    const offsetSec = Number.isFinite(options.utcOffsetSeconds) ? options.utcOffsetSeconds : 8 * 3600;
    const sameDay = expectedEnd !== null && dayKey(new Date(startMs), offsetSec) === dayKey(new Date(expectedEnd), offsetSec);
    let status = "dryer";
    let className = "bad";
    if (blockedNow) {
      status = "blocked";
      className = "bad";
    } else if (expectedHours !== null && expectedHours <= 5.5) {
      status = "fast";
      className = "good";
    } else if (expectedHours !== null && expectedHours <= 10 && sameDay) {
      status = "normal";
      className = "good";
    } else if (expectedHours !== null && expectedHours <= 16) {
      status = "slow";
      className = "okay";
    } else {
      status = "dryer";
      className = "bad";
    }

    return {
      garment,
      k,
      start: new Date(startMs),
      expectedEnd: expectedEnd !== null ? new Date(expectedEnd) : null,
      expectedHours,
      minHours,
      maxHours,
      progress,
      sameDay,
      rainWatch,
      maxRainProb,
      blockedNow,
      blocker,
      status,
      className
    };
  }

  function findBestStart(hours, options = {}) {
    const sorted = [...hours].sort((a, b) => a.date - b.date);
    const now = Number.isFinite(options.now) ? options.now : Date.now();
    const offsetSec = Number.isFinite(options.utcOffsetSeconds) ? options.utcOffsetSeconds : 8 * 3600;
    const horizonMs = now + (options.horizonHours ?? 48) * HOUR;
    const nowEstimate = estimateDryTime(sorted, { ...options, startMs: now });

    const candidates = [nowEstimate];
    for (const hour of sorted) {
      const t = hour.date.getTime();
      if (t <= now || t >= horizonMs) continue;
      const h = localHour(hour.date, offsetSec);
      if (h < 7 || h > 19) continue;
      candidates.push(estimateDryTime(sorted, { ...options, startMs: t }));
    }

    const dryable = candidates.filter((c) => !c.blockedNow && c.expectedHours !== null);
    const best = dryable.sort((a, b) => {
      const scoreA = a.expectedHours + (a.rainWatch ? 1.2 : 0);
      const scoreB = b.expectedHours + (b.rainWatch ? 1.2 : 0);
      return scoreA - scoreB || a.start - b.start;
    })[0] || nowEstimate;

    const isNowBest = best.start.getTime() === nowEstimate.start.getTime() ||
      (nowEstimate.expectedHours !== null && best.expectedHours !== null &&
        nowEstimate.expectedHours - best.expectedHours < 0.8 && !nowEstimate.blockedNow);

    return { nowEstimate, best, isNowBest };
  }

  function summarizeDays(hours, options = {}) {
    const now = Number.isFinite(options.now) ? options.now : Date.now();
    const offsetSec = Number.isFinite(options.utcOffsetSeconds) ? options.utcOffsetSeconds : 8 * 3600;
    const days = [...groupByDay(hours, offsetSec).values()].slice(0, 7);
    const summaries = days.map((dayHours) => {
      const validTemps = dayHours.map((h) => h.temperature).filter((v) => finite(v, -60, 60));
      const validHumidity = dayHours.map((h) => h.humidity).filter((v) => finite(v, 0, 100));
      const rainMax = Math.max(0, ...dayHours.map((h) => finite(h.rainProbability, 0, 100) ? h.rainProbability : 0));

      const startCandidates = dayHours
        .map((h) => Math.max(h.date.getTime(), now))
        .filter((t) => {
          const hr = localHour(new Date(t), offsetSec);
          return hr >= 7 && hr <= 16;
        });
      if (!startCandidates.length && dayHours.length) {
        startCandidates.push(Math.max(dayHours[0].date.getTime(), now));
      }

      const estimates = startCandidates.map((t) =>
        estimateDryTime(hours, { ...options, startMs: t, maxWindowHours: 24 })
      );
      const best = estimates.sort((a, b) => {
        const va = a.expectedHours ?? (100 - a.progress);
        const vb = b.expectedHours ?? (100 - b.progress);
        return va - vb || a.start - b.start;
      })[0];

      return {
        date: dayHours[0].date,
        dayKey: dayKey(dayHours[0].date, offsetSec),
        tempMin: validTemps.length ? Math.min(...validTemps) : null,
        tempMax: validTemps.length ? Math.max(...validTemps) : null,
        humidityAvg: validHumidity.length ? Math.round(mean(validHumidity)) : null,
        rainMax,
        best,
        isBestOfWeek: false
      };
    });

    const ranked = [...summaries]
      .filter((d) => d.best && !d.best.blockedNow && d.best.expectedHours !== null)
      .sort((a, b) => {
        const sa = a.best.expectedHours + (a.best.rainWatch ? 1 : 0);
        const sb = b.best.expectedHours + (b.best.rainWatch ? 1 : 0);
        return sa - sb;
      });
    if (ranked[0]) ranked[0].isBestOfWeek = true;
    return summaries;
  }

  function calibrateFactor(currentK, predictedHours, actualHours) {
    if (!Number.isFinite(predictedHours) || !Number.isFinite(actualHours) || predictedHours <= 0 || actualHours <= 0) {
      return clampFactor(currentK);
    }
    const implied = clampFactor(currentK) * (predictedHours / actualHours);
    return Number(clampFactor(0.65 * clampFactor(currentK) + 0.35 * implied).toFixed(2));
  }

  function makePeriod(hours, now) {
    const start = new Date(Math.max(hours[0].date.getTime(), now));
    const end = hours[hours.length - 1].end;
    const weights = hours.map((hour) => (hour.end - Math.max(hour.date.getTime(), now)) / HOUR);
    const durationHours = weights.reduce((sum, value) => sum + value, 0);
    return {
      start, end, durationHours, hours,
      average: Math.round(hours.reduce((sum, hour, i) => sum + hour.rawScore * weights[i], 0) / durationHours),
      deficitHours: hours.reduce((sum, hour, i) => sum + hour.vpd * weights[i], 0),
      rainWatch: hours.some((hour) => hour.rainWatch),
      humidityAvg: Math.round(mean(hours.map((hour) => hour.humidity))),
      rainMax: Math.max(...hours.map((hour) => hour.rainProbability))
    };
  }

  function findPeriods(hours, limit = 3, now = Date.now()) {
    const periods = [];
    let group = [];
    const flush = () => { if (group.length) periods.push(makePeriod(group, now)); group = []; };
    const sorted = [...hours].sort((a, b) => a.date - b.date);
    for (const hour of sorted) {
      if (!(hour.date instanceof Date) || !(hour.end instanceof Date) ||
          hour.end - hour.date !== HOUR || hour.end.getTime() <= now) { flush(); continue; }
      const previous = group[group.length - 1];
      if (previous && (hour.date.getTime() !== previous.end.getTime() || dayKey(hour.date) !== dayKey(previous.date))) flush();
      if (hour.suitable) group.push(hour);
      else flush();
    }
    flush();
    return periods.slice(0, limit);
  }

  function groupByDay(hours, offsetSec = 8 * 3600) {
    const days = new Map();
    for (const hour of hours) {
      const key = dayKey(hour.date, offsetSec);
      if (!days.has(key)) days.set(key, []);
      days.get(key).push(hour);
    }
    return days;
  }

  return {
    HOUR, POLICY, GARMENTS, finite, dayKey, potentialScore, windFactor, clampFactor,
    hourlyEvaporation, assessHour, advice, estimateDryTime, findBestStart, summarizeDays,
    calibrateFactor, findPeriods, groupByDay
  };
});
