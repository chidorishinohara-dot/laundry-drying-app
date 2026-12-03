"use strict";
const M = DryingModel;
const FACTOR_KEY = "laundry-drying-factor-v1";
const GARMENT_KEY = "laundry-drying-garment-v1";

function loadSaved(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function saveValue(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch { /* ignore storage limits */ }
}

const savedGarment = loadSaved(GARMENT_KEY, "regular");
const savedFactor = Number(loadSaved(FACTOR_KEY, "1"));

const state = {
  weather: null,
  lastLoadedAt: null,
  loading: false,
  forceDemo: false,
  location: WeatherProvider.loadLocation(),
  garment: M.GARMENTS[savedGarment] ? savedGarment : "regular",
  factor: M.clampFactor(Number.isFinite(savedFactor) && savedFactor > 0 ? savedFactor : 1)
};

const els = Object.fromEntries([
  "refreshButton", "sourcePill", "locationButton", "locationDrawer", "gpsButton",
  "citySearchForm", "citySearchInput", "cityResults", "demoBanner", "exitDemoButton",
  "errorBanner", "errorMessage", "retryLiveButton", "tryDemoButton",
  "durationRing", "durationValue", "durationUnit", "statusTag", "mainAdvice",
  "summaryText", "conditions", "windowList", "dailyList", "dailyGarmentHint",
  "hourlyList", "currentText", "sourceText", "locationLabel", "updatedAt",
  "humidityMetric", "windMetric", "rainMetric", "tempMetric", "factorBadge"
].map((id) => [id, document.getElementById(id)]));

const num = (value, digits = 0) => Number.isFinite(value) ? value.toFixed(digits) : "--";

function activeTimezone() {
  return state.weather?.timezone || "Asia/Shanghai";
}

function activeOffsetSeconds() {
  return Number.isFinite(state.weather?.utcOffsetSeconds) ? state.weather.utcOffsetSeconds : 8 * 3600;
}

function fmt(date, options) {
  try {
    return new Intl.DateTimeFormat("zh-CN", { timeZone: activeTimezone(), ...options }).format(date);
  } catch {
    return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", ...options }).format(date);
  }
}

const fmtHour = (date) => fmt(date, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const fmtDay = (date) => fmt(date, { weekday: "short", month: "numeric", day: "numeric" });
const fmtDateTime = (date) => fmt(date, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function distanceKm(from, to) {
  if (![from?.latitude, from?.longitude, to?.latitude, to?.longitude].every(Number.isFinite)) return null;
  const rad = (v) => v * Math.PI / 180;
  const a = Math.sin(rad(to.latitude - from.latitude) / 2) ** 2 +
    Math.cos(rad(from.latitude)) * Math.cos(rad(to.latitude)) *
    Math.sin(rad(to.longitude - from.longitude) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

function formatLocationLabel(loc) {
  if (!loc) return "📍 选择位置 ▾";
  if (loc.source === "gps") {
    return `📍 当前定位 (${loc.latitude.toFixed(2)}°, ${loc.longitude.toFixed(2)}°) ▾`;
  }
  return `📍 ${loc.name} ▾`;
}

function roundHalf(h) {
  return Math.max(0.5, Math.round(h * 2) / 2);
}

function formatRange(est) {
  if (!est || est.blockedNow) return "暂不建议";
  if (est.expectedHours === null) return "建议烘干";
  const lo = roundHalf(est.minHours);
  const hi = Math.max(lo + 0.5, roundHalf(est.maxHours));
  return `${lo}–${hi}h`;
}

function formatRangeText(est) {
  if (!est || est.blockedNow) return `${est?.blocker || "恶劣"}天气`;
  if (est.expectedHours === null) return `24h 仅干约 ${est.progress}%`;
  const lo = roundHalf(est.minHours);
  const hi = Math.max(lo + 0.5, roundHalf(est.maxHours));
  return `约 ${lo}–${hi} 小时`;
}

function formatFinishLabel(est, now) {
  if (!est || !est.expectedEnd) return "";
  const offset = activeOffsetSeconds();
  const sameDay = M.dayKey(est.expectedEnd, offset) === M.dayKey(new Date(now), offset);
  return `${sameDay ? "今天 " : "次日 "}${fmtHour(est.expectedEnd)}`;
}

function formatStartLabel(date, now) {
  const offset = activeOffsetSeconds();
  const diffDays = Math.round((Date.parse(M.dayKey(date, offset) + "T00:00:00Z") -
    Date.parse(M.dayKey(new Date(now), offset) + "T00:00:00Z")) / (24 * M.HOUR));
  const prefix = diffDays === 0 ? "今天" : diffDays === 1 ? "明天" : fmtDay(date);
  return `${prefix} ${fmtHour(date)}`;
}

function currentAssessment(hour, current, now) {
  if (!hour || !current || Math.abs(now - current.date.getTime()) > 90 * 60000) return hour;
  const maximum = (a, b) => Number.isFinite(a) && Number.isFinite(b) ? Math.max(a, b) : null;
  return M.assessHour({
    ...hour,
    temperature: current.temperature,
    humidity: current.humidity,
    wind: maximum(hour.wind, current.wind),
    gust: maximum(hour.gust, current.gust),
    precipitation: maximum(hour.precipitation, current.precipitation),
    weatherCode: maximum(hour.weatherCode, current.weatherCode)
  });
}

function statusMeta(est) {
  if (est.blockedNow) return { tag: "暂缓晾晒", cls: "bad", ringColor: "var(--red)", pct: 18 };
  if (est.status === "fast") return { tag: "很适合晒", cls: "good", ringColor: "var(--green)", pct: 92 };
  if (est.status === "normal") return { tag: "今天能干", cls: "good", ringColor: "var(--green)", pct: 76 };
  if (est.status === "slow") return { tag: "晾干偏慢", cls: "okay", ringColor: "var(--amber)", pct: 50 };
  return { tag: "建议烘干", cls: "bad", ringColor: "var(--red)", pct: Math.max(15, est.progress) };
}

function renderHero(nowEst, bestResult, current, now, gridLine) {
  const meta = statusMeta(nowEst);
  els.statusTag.textContent = meta.tag;
  els.statusTag.className = `status-tag ${meta.cls}`;
  els.durationRing.style.background = `conic-gradient(${meta.ringColor} ${meta.pct * 3.6}deg, #e2e8f0 0deg)`;

  if (nowEst.blockedNow) {
    els.durationValue.textContent = "暂缓";
    els.durationUnit.textContent = nowEst.blocker || "风险天气";
    els.mainAdvice.textContent = `${nowEst.blocker}天气，先别挂阳台`;
    els.summaryText.textContent = "等天气转稳再晾，或者直接用烘干机更省心。";
  } else if (nowEst.expectedEnd) {
    els.durationValue.textContent = formatRange(nowEst);
    els.durationUnit.textContent = nowEst.garment.shortLabel + "干透";
    const finish = formatFinishLabel(nowEst, now);
    els.mainAdvice.textContent = nowEst.status === "slow"
      ? `现在挂预计 ${finish} 才干`
      : `现在挂，预计 ${finish} 干透`;
    if (nowEst.rainWatch) {
      els.summaryText.textContent = "途中可能有飘雨，挂在阳台靠内侧即可。";
    } else if (nowEst.status === "fast") {
      els.summaryText.textContent = "空气干爽通风好，衣服挂开些很快就能收。";
    } else if (nowEst.status === "normal") {
      els.summaryText.textContent = "干燥速度平稳，今天就能收进衣柜。";
    } else {
      els.summaryText.textContent = "傍晚后湿度上升会拖慢进度，赶时间建议烘干。";
    }
  } else {
    els.durationValue.textContent = "烘干";
    els.durationUnit.textContent = `24h 干 ${nowEst.progress}%`;
    els.mainAdvice.textContent = "空气太潮，自然晾很难干透";
    els.summaryText.textContent = "这类天气直接扔烘干机或配合除湿最省事，不必反复折腾。";
  }

  const bestText = bestResult.isNowBest && !nowEst.blockedNow && nowEst.expectedEnd
    ? "现在就是近两天最快"
    : bestResult.best.expectedEnd
      ? `${formatStartLabel(bestResult.best.start, now)}（${formatRange(bestResult.best)}）`
      : "近两天都偏潮，建议烘干";

  const weatherLine = current
    ? `${num(current.temperature, 1)}℃ · 湿度 ${num(current.humidity)}% · 风 ${num(current.wind)} km/h`
    : "等待实况更新";

  const rainLine = nowEst.blockedNow
    ? `${nowEst.blocker}提醒`
    : nowEst.rainWatch
      ? `注意飘雨（最高 ${nowEst.maxRainProb}% · 挂内侧）`
      : `低风险（最高 ${nowEst.maxRainProb}%）`;

  els.conditions.innerHTML = `
    <div class="fact-row"><span>最佳挂出</span><strong>${bestText}</strong></div>
    <div class="fact-row"><span>当前天气</span><strong>${weatherLine}</strong></div>
    <div class="fact-row"><span>降雨风险</span><strong>${rainLine}</strong></div>
    <div class="fact-row"><span>数据网格</span><strong>${gridLine}</strong></div>`;
}

function render() {
  if (!state.weather) return;
  const now = Date.now();
  const { current, source, grid, location: weatherLoc } = state.weather;
  const activeLoc = weatherLoc || state.location;
  const hours = state.weather.hours.filter((hour) => hour.end.getTime() > now).map(M.assessHour);
  if (!hours.length) return;

  const first = hours.find((hour) => hour.date.getTime() <= now && hour.end.getTime() > now);
  const freshCurrent = current && Math.abs(now - current.date.getTime()) <= 90 * 60000 ? current : null;
  const assessedFirst = currentAssessment(first, freshCurrent, now);
  if (first && assessedFirst) hours[hours.indexOf(first)] = assessedFirst;

  const offsetSec = activeOffsetSeconds();
  const opts = { garment: state.garment, k: state.factor, utcOffsetSeconds: offsetSec };
  const bestResult = M.findBestStart(hours, { ...opts, now });
  const days = M.summarizeDays(hours, { ...opts, now });
  const weekBest = days.find((d) => d.isBestOfWeek);

  const dist = distanceKm(activeLoc, grid);
  const distText = dist == null ? "" : `距目标 ${dist.toFixed(1)} km`;
  const isDemo = source?.kind === "demo";

  let gridLine = "内置模拟数据（非实时预报）";
  if (source?.kind === "live") {
    gridLine = `Open-Meteo 实时网格（${distText ? `${distText} · ` : ""}${fmtHour(new Date(state.lastLoadedAt))}）`;
  } else if (source?.kind === "site-fallback" || source?.kind === "browser-cache") {
    gridLine = `Open-Meteo 缓存快照（${distText ? `${distText} · ` : ""}${fmtDateTime(new Date(source.generatedAt))}）`;
  }

  renderHero(bestResult.nowEstimate, bestResult, freshCurrent || assessedFirst, now, gridLine);

  els.locationButton.textContent = formatLocationLabel(activeLoc);
  els.demoBanner.hidden = !isDemo;

  els.sourcePill.className = isDemo ? "source-pill demo" : "source-pill";
  els.sourcePill.textContent = isDemo
    ? "模拟演示"
    : source?.kind === "live"
      ? "实时预报"
      : "缓存快照";

  // Timing comparison cards
  const cards = [];
  const nowEst = bestResult.nowEstimate;
  cards.push(`
    <div class="timing-card ${bestResult.isNowBest && nowEst.className === "good" ? "highlight" : ""}">
      <div>
        <strong>现在立刻挂出</strong>
        <p>${nowEst.expectedEnd ? `预计 ${formatFinishLabel(nowEst, now)} 干透${nowEst.rainWatch ? " · 注意飘雨" : ""}` : formatRangeText(nowEst)}</p>
      </div>
      <span class="timing-badge ${nowEst.className}">${formatRange(nowEst)}</span>
    </div>`);

  if (!bestResult.isNowBest && bestResult.best.expectedEnd) {
    const b = bestResult.best;
    cards.push(`
      <div class="timing-card highlight">
        <div>
          <strong>近两天最快：${formatStartLabel(b.start, now)}</strong>
          <p>预计 ${formatFinishLabel(b, now)} 干透${b.rainWatch ? " · 挂内侧" : ""}</p>
        </div>
        <span class="timing-badge ${b.className}">${formatRange(b)}</span>
      </div>`);
  }

  if (weekBest && weekBest.best?.expectedEnd) {
    cards.push(`
      <div class="timing-card">
        <div>
          <strong>本周最推荐：${fmtDay(weekBest.date)} ${fmtHour(weekBest.best.start)}</strong>
          <p>气温 ${num(weekBest.tempMin)}–${num(weekBest.tempMax)}℃ · 均湿 ${weekBest.humidityAvg}%</p>
        </div>
        <span class="timing-badge good">${formatRange(weekBest.best)}</span>
      </div>`);
  }
  els.windowList.innerHTML = cards.join("");
  els.locationLabel.textContent = `${M.GARMENTS[state.garment].shortLabel}衣物`;

  // Hourly drying speed bars (next 24h)
  const slice24 = hours.slice(0, 24);
  const maxRate = Math.max(1.5, ...slice24.map((h) => M.hourlyEvaporation(h, state.factor)));
  els.hourlyList.innerHTML = slice24.map((hour) => {
    const rate = M.hourlyEvaporation(hour, state.factor);
    const pct = hour.blockers.length ? 100 : Math.min(100, Math.round((rate / maxRate) * 100));
    const barClass = hour.blockers.length ? "blocked" : rate < 0.65 ? "slow" : "";
    const statusLabel = hour.blockers.length ? hour.blockers[0] : `${num(hour.humidity)}%`;
    return `<div class="hour">
      <time datetime="${hour.date.toISOString()}"><span>${fmt(hour.date, { month: "numeric", day: "numeric" })}</span>${fmtHour(hour.date)}</time>
      <span class="hour-temp">${num(hour.temperature)}℃</span>
      <div class="rate-bar ${barClass}" aria-label="干燥效率 ${pct}%"><span style="width:${Math.max(4, pct)}%"></span></div>
      <em>${statusLabel}</em>
    </div>`;
  }).join("");

  // 7-day comparison
  els.dailyGarmentHint.textContent = `按${M.GARMENTS[state.garment].label}估算`;
  els.dailyList.innerHTML = days.map((day) => {
    const est = day.best;
    const crown = day.isBestOfWeek ? '<span class="week-crown">本周最佳</span>' : "";
    const startHint = est?.expectedEnd ? `建议 ${fmtHour(est.start)} 挂出` : "湿度偏高，建议烘干";
    const rainHint = day.rainMax >= 40 ? ` · 降雨概率 ${day.rainMax}%` : "";
    return `<div class="day-card ${day.isBestOfWeek ? "best-week" : ""}">
      <div class="day-top">
        <div class="day-title"><strong>${fmtDay(day.date)}</strong>${crown}</div>
        <span class="day-duration ${est?.className || "okay"}">${formatRangeText(est)}</span>
      </div>
      <p class="day-meta">${startHint} · ${num(day.tempMin)}–${num(day.tempMax)}℃ · 湿度 ${day.humidityAvg ?? "--"}%${rainHint}</p>
    </div>`;
  }).join("");

  // Current metrics tab
  const reading = freshCurrent || assessedFirst;
  const targetCoord = `${activeLoc.latitude.toFixed(2)}°, ${activeLoc.longitude.toFixed(2)}°`;
  const gridCoord = [grid?.latitude, grid?.longitude].every(Number.isFinite)
    ? `${grid.latitude.toFixed(2)}°, ${grid.longitude.toFixed(2)}°`
    : "--";
  els.updatedAt.textContent = isDemo ? "模拟演示" : `更新于 ${fmtDateTime(new Date(state.lastLoadedAt))}`;
  els.tempMetric.textContent = `${num(reading?.temperature, 1)}℃`;
  els.humidityMetric.textContent = `${num(reading?.humidity)}%`;
  els.windMetric.textContent = `${num(reading?.wind, 1)} km/h`;
  els.rainMetric.textContent = `${num(reading?.precipitation, 2)} mm`;
  els.currentText.textContent = isDemo
    ? `当前为内置模拟数据（VPD ${num(assessedFirst?.vpd, 2)} kPa），仅用于界面演示，请点击上方「切换实时天气」获取真实预报。`
    : `当前 VPD ${num(assessedFirst?.vpd, 2)} kPa · 目标坐标 ${targetCoord} · Open-Meteo 最近网格中心 ${gridCoord}${dist == null ? "" : `（相距 ${dist.toFixed(1)} km）`}。`;

  // Calibration & source tab
  els.factorBadge.textContent = `系数 ${state.factor.toFixed(2)}×`;
  els.sourceText.textContent = isDemo
    ? `当前为模拟演示模式（目标位置：${activeLoc.name} ${targetCoord}）。`
    : `数据源：Open-Meteo Forecast API（${activeLoc.name} ${targetCoord} → 网格 ${gridCoord}${dist == null ? "" : `，距目标 ${dist.toFixed(1)} km`} · ${source?.kind === "live" ? "实时获取" : "本地缓存"}）。`;

  syncControls();
}

function renderEmptyError(error) {
  els.sourcePill.className = "source-pill";
  els.sourcePill.textContent = "连接失败";
  els.demoBanner.hidden = true;
  els.errorBanner.hidden = false;
  els.errorMessage.textContent = error.message || "无法获取实时天气";

  if (!state.weather) {
    els.statusTag.textContent = "暂未连上";
    els.statusTag.className = "status-tag bad";
    els.durationRing.style.background = "conic-gradient(var(--red) 36deg, #e2e8f0 0deg)";
    els.durationValue.textContent = "--";
    els.durationUnit.textContent = "等待天气";
    els.mainAdvice.textContent = "暂时无法获取实时天气";
    els.summaryText.textContent = "未编造假天气覆盖页面。请检查网络后重试，或点击上方「先看模拟演示」预览界面。";
    els.conditions.innerHTML = "";
    els.windowList.innerHTML = '<p class="muted">等待获取实时天气数据。</p>';
    els.dailyList.innerHTML = '<p class="muted">等待获取 7 天预报。</p>';
    els.hourlyList.innerHTML = "";
  }
}

function syncControls() {
  document.querySelectorAll(".garment-pill").forEach((btn) => {
    const active = btn.dataset.garment === state.garment;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll(".cal-btn").forEach((btn) => {
    const val = Number(btn.dataset.factor);
    btn.classList.toggle("active", Math.abs(val - state.factor) < 0.05);
  });
  document.querySelectorAll(".city-chip").forEach((btn) => {
    const active = state.location?.name?.startsWith(btn.dataset.city) && state.location.source !== "gps";
    btn.classList.toggle("active", Boolean(active));
  });
}

function setDrawerOpen(open) {
  els.locationDrawer.hidden = !open;
  els.locationButton.setAttribute("aria-expanded", String(open));
}

function selectLocation(loc) {
  state.location = WeatherProvider.saveLocation(loc);
  state.forceDemo = false;
  els.cityResults.innerHTML = "";
  setDrawerOpen(false);
  els.locationButton.textContent = formatLocationLabel(state.location);
  syncControls();
  load();
}

function showCityStatus(text, isError = false) {
  els.cityResults.innerHTML = "";
  const p = document.createElement("p");
  p.className = isError ? "city-status error" : "city-status";
  p.textContent = text;
  els.cityResults.appendChild(p);
}

async function load() {
  if (state.loading) return;
  state.loading = true;
  els.refreshButton.disabled = true;
  els.refreshButton.classList.add("spinning");
  els.locationButton.textContent = formatLocationLabel(state.location);
  syncControls();
  try {
    state.weather = await WeatherProvider.fetchWeather({
      location: state.location,
      forceDemo: state.forceDemo
    });
    state.lastLoadedAt = Date.now();
    els.errorBanner.hidden = true;
    render();
  } catch (error) {
    renderEmptyError(error);
  } finally {
    state.loading = false;
    els.refreshButton.disabled = false;
    els.refreshButton.classList.remove("spinning");
  }
}

els.refreshButton.addEventListener("click", load);

els.locationButton.addEventListener("click", () => {
  setDrawerOpen(els.locationDrawer.hidden);
});

els.gpsButton.addEventListener("click", async () => {
  els.gpsButton.disabled = true;
  showCityStatus("正在请求浏览器定位权限…");
  try {
    const loc = await WeatherProvider.requestCurrentPosition();
    selectLocation(loc);
  } catch (error) {
    showCityStatus(error.message, true);
  } finally {
    els.gpsButton.disabled = false;
  }
});

els.citySearchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = els.citySearchInput.value.trim();
  if (!query) return;
  showCityStatus("正在搜索城市…");
  try {
    const results = await WeatherProvider.searchCities(query);
    els.cityResults.innerHTML = "";
    if (!results.length) {
      showCityStatus("未找到匹配城市，请尝试输入完整城市名或拼音。", true);
      return;
    }
    for (const item of results) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "city-result-btn";
      const label = document.createElement("strong");
      label.textContent = item.name;
      const coords = document.createElement("span");
      coords.textContent = `${item.latitude.toFixed(2)}°, ${item.longitude.toFixed(2)}°`;
      btn.appendChild(label);
      btn.appendChild(coords);
      btn.addEventListener("click", () => selectLocation(item));
      els.cityResults.appendChild(btn);
    }
  } catch (error) {
    showCityStatus(error.message || "城市搜索失败，请稍后重试。", true);
  }
});

document.querySelectorAll(".city-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    const found = WeatherProvider.PRESET_CITIES.find((c) => c.name === btn.dataset.city);
    if (found) selectLocation(found);
  });
});

els.retryLiveButton.addEventListener("click", () => {
  state.forceDemo = false;
  load();
});

els.tryDemoButton.addEventListener("click", () => {
  state.forceDemo = true;
  load();
});

els.exitDemoButton.addEventListener("click", () => {
  state.forceDemo = false;
  if (typeof history?.replaceState === "function" && location.search.includes("demo=1")) {
    const url = new URL(location.href);
    url.searchParams.delete("demo");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  load();
});

document.querySelectorAll(".garment-pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.garment = btn.dataset.garment;
    saveValue(GARMENT_KEY, state.garment);
    render();
  });
});

document.querySelectorAll(".cal-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.factor = M.clampFactor(Number(btn.dataset.factor));
    saveValue(FACTOR_KEY, state.factor);
    render();
  });
});

document.querySelectorAll(".tab").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((tab) => {
      tab.classList.toggle("active", tab === button);
      tab.setAttribute("aria-selected", String(tab === button));
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.hidden = panel.dataset.panel !== button.dataset.view;
      panel.classList.toggle("active", !panel.hidden);
    });
  });
});

load();
setInterval(() => { if (document.visibilityState === "visible") load(); }, M.HOUR);
setInterval(() => { if (!state.loading && state.weather && document.visibilityState === "visible") render(); }, 60000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (!state.lastLoadedAt || Date.now() - state.lastLoadedAt > 30 * 60000) load();
  else if (state.weather) render();
});
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js?v=21").catch(() => {});
  });
}
