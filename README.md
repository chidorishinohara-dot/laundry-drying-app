# 晒衣助手 · Laundry Drying App

> 一个零构建依赖的移动端轻量 PWA，基于 Open-Meteo 逐小时天气预报与空气水汽压差（VPD），为有顶棚、通风的阳台筛选最适合的晾晒时段。

[![Zero Dependencies](https://img.shields.io/badge/dependencies-zero-2ea44f?style=flat-square)](#项目结构)
[![PWA Ready](https://img.shields.io/badge/PWA-installable-0969da?style=flat-square)](#快速开始)
[![Tests](https://img.shields.io/badge/tests-19%20passing-2ea44f?style=flat-square)](#测试)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

**在线预览**：https://chidorishinohara-dot.github.io/laundry-drying-app/

---

## 界面预览

<p align="center">
  <img src="./assets/preview-mobile.png" alt="晒衣助手移动端界面预览" width="320" />
</p>

## 核心特性

- **水汽压差（VPD）干燥力评估**：仅用空气温湿度计算连续单调的干燥潜力分数 `100 × VPD / (1 + VPD)`，避免昼夜突变或指标重复计分。
- **独立风险拦截**：针对有顶棚、通风的阳台场景，普通降水与高降雨概率仅提示防飘雨，雷暴、冻雨雪、冰点（≤ 0℃）和强风（≥ 30 km/h 或阵风 ≥ 40 km/h）直接暂停推荐。
- **逐小时与 7 天窗口规划**：按日历日自动合并连续可晾时段，展示未来 3 个优先窗口、24 小时趋势与 7 天对比。
- **两级离线/容错兜底**：实时请求 Open-Meteo 失败后，依次回退至同域快照 `weather-fallback.json`（可选通过 GitHub Actions 生成）与浏览器 `localStorage` 缓存，并标注数据来源与时效。
- **纯静态零依赖**：原生 HTML / CSS / JavaScript + Service Worker，适配 iPhone Safari 主屏幕安装，无需打包即可部署到 GitHub Pages。

## 模型原理简述

| 指标 / 规则 | 计算方式或阈值 | 说明 |
| --- | --- | --- |
| 空气水汽压差（VPD） | $e_s(T) \times (1 - RH/100)$ | 衡量空气吸湿潜力，单位 kPa |
| 显示分数（0–100） | $100 \times \text{VPD} / (1 + \text{VPD})$ | 相对比较刻度，非干透概率 |
| 推荐 / 较强分档 | `≥ 0.6 kPa` 推荐，`≥ 1.2 kPa` 较强 | 可在 `drying-model.js` 的 `POLICY` 中调整 |
| 风险拦截（Veto） | 雷暴 / 冻雨雪 / `T ≤ 0℃` / 风 `≥ 30` 或阵风 `≥ 40 km/h` | 与分数解耦，不破坏连续性 |

更多建模依据、边界条件与取舍详见 [`MODEL-RESEARCH.md`](./MODEL-RESEARCH.md)。

## 快速开始

### 本地预览

任意静态文件服务器均可直接运行（需要 HTTP 环境以启用 Service Worker）：

```bash
git clone https://github.com/chidorishinohara-dot/laundry-drying-app.git
cd laundry-drying-app

# 任选其一启动本地静态服务
npx serve .
# 或
python -m http.server 8080
```

浏览器访问 `http://localhost:8080` 即可预览。

### 自定义地点

默认使用示例坐标，打开 [`app.js`](./app.js) 修改顶部的 `LOCATION` 即可切换为你的目标位置：

```js
const LOCATION = Object.freeze({
  name: "示例位置",
  latitude: 31.2304,
  longitude: 121.4737
});
```

## 项目结构

```text
.
├── index.html             # 页面骨架与移动端 PWA 元信息
├── styles.css             # 暖色毛玻璃风格移动端样式
├── drying-model.js        # 纯函数干燥力模型与时段合并算法
├── app.js                 # Open-Meteo 数据层与两级缓存兜底
├── ui.js                  # 视图渲染与标签页交互
├── sw.js                  # Service Worker 离线壳缓存
├── manifest.webmanifest   # PWA 安装清单
├── tests/
│   └── drying.test.cjs    # Node 内置测试套件（19 项单测）
├── .github/
│   ├── scripts/           # 备用天气快照抓取脚本
│   └── workflows/         # 手动触发的备用快照刷新工作流
├── MODEL-RESEARCH.md      # 干燥模型文献调研与边界说明
└── LICENSE                # MIT 协议
```

## 测试

使用 Node.js 内置测试运行器（Node 20+）：

```bash
node --test tests/drying.test.cjs
```

测试覆盖分数单调连续性、风险独立拦截、缺测保护、跨日与残余小时切分、时间区间对齐以及备用快照过期校验。

## 数据来源与许可

- 天气数据来自 [Open-Meteo Forecast API](https://open-meteo.com/en/docs)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。
- 本项目代码基于 [MIT License](./LICENSE) 开源。
