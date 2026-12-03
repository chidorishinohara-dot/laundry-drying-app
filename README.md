# 晒衣助手 · Laundry Drying App

> 一个零构建依赖的移动端轻量 PWA，基于 Open-Meteo 逐小时天气预报与“干燥预算”模型，直接估算有顶棚、通风阳台的**预计干透时间**与**最佳挂出窗口**。

[![Zero Dependencies](https://img.shields.io/badge/dependencies-zero-2ea44f?style=flat-square)](#项目结构)
[![PWA Ready](https://img.shields.io/badge/PWA-installable-0969da?style=flat-square)](#快速开始)
[![Tests](https://img.shields.io/badge/tests-25%20passing-2ea44f?style=flat-square)](#测试)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](./LICENSE)

**在线预览**：https://chidorishinohara-dot.github.io/laundry-drying-app/ （离线或接口不可达时自动展示内置示例天气，也支持访问 `?demo=1` 直接预览）

---

## 界面预览

<p align="center">
  <img src="./assets/preview-mobile.png" alt="首页：干透时长与最佳挂出时段" width="290" />
  &nbsp;&nbsp;&nbsp;
  <img src="./assets/preview-7day.png" alt="未来 7 天晾晒对比与本周最佳" width="290" />
</p>

## 核心特性

- **直接估算干透时间**：按衣物厚度提供三档切换（`薄衣 · T恤` / `日常 · 卫衣牛仔` / `厚件 · 床单毛巾`），直接给出预计耗时区间与预计干透时刻。
- **洗衣时机对比**：自动对比「现在挂」「近两天最快」「本周最推荐」，阴冷高湿天气直接提示改期或使用烘干机。
- **24 小时速度条 + 7 天排期**：逐小时以进度条直观呈现干燥速率，7 天视图自动标出「本周最佳」洗衣日。
- **可选一键阳台校准**：内置三档阳台通风系数（`0.75×` / `1.0×` / `1.3×`），仅保存于本地浏览器，不强迫手动记录。
- **永不白屏的容错兜底**：依次尝试 Open-Meteo 实时预报 → 同域快照 → 本地缓存 → 内置 7 天示例天气，保证任何网络环境下都能正常打开演示。

## “干燥预算”模型原理

将湿衣物需要蒸发的水分视为一笔固定的干燥预算 $W$（随衣物厚度变化），从挂出时刻起逐小时累加天气带来的等效蒸发量，直至累计达到 $W$：

$$\text{每小时等效蒸发} = k \times \text{VPD}(T, RH) \times f(\text{风速})$$

| 要素 | 规则 / 默认值 | 说明 |
| --- | --- | --- |
| 水汽压差（VPD） | $e_s(T) \times (1 - RH/100)$ | 衡量空气吸湿潜力（kPa） |
| 风速增益 $f(\text{风速})$ | $1 + 0.35 \times \min(v, 25) / 25$ | 有顶棚阳台按折减风速平滑增益（`1.0×`–`1.35×`） |
| 衣物预算 $W$ | 薄衣 `3.4` / 日常 `5.8` / 厚件 `9.0` | 以 ±20% 浮动给出干透耗时区间 |
| 风险拦截（Veto） | 雷暴 / 冻雨雪 / `T ≤ 0℃` / 风 `≥ 30` 或阵风 `≥ 40 km/h` | 该小时蒸发计 0 并暂停推荐；普通降雨仅提示挂内侧 |

更多历史模型调研与演进记录见 [`MODEL-RESEARCH.md`](./MODEL-RESEARCH.md)。

## 快速开始

### 本地预览

任意静态文件服务器均可直接运行：

```bash
git clone https://github.com/chidorishinohara-dot/laundry-drying-app.git
cd laundry-drying-app

# 任选其一启动本地静态服务
npx serve .
# 或
python -m http.server 8080
```

浏览器打开 `http://localhost:8080`（或 `http://localhost:8080/?demo=1` 查看内置示例数据）。

### 自定义地点

打开 [`app.js`](./app.js) 修改顶部的 `LOCATION` 即可切换为目标城市的经纬度：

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
├── index.html             # 页面结构与移动端 PWA 元信息
├── styles.css             # 清爽晨空浅色高对比度样式
├── drying-model.js        # VPD + 干燥预算模型、最优时机与 7 天排序
├── app.js                 # Open-Meteo 数据层、缓存与内置示例天气兜底
├── ui.js                  # 衣物档位切换、视图渲染与本地校准
├── sw.js                  # Service Worker 离线壳缓存
├── manifest.webmanifest   # PWA 安装清单
├── tests/
│   └── drying.test.cjs    # Node 内置测试套件（25 项单测）
├── .github/
│   ├── scripts/           # 备用天气快照抓取脚本
│   └── workflows/         # 手动触发的备用快照刷新工作流
├── MODEL-RESEARCH.md      # 模型演进与文献调研笔记
└── LICENSE                # MIT 协议
```

## 测试

使用 Node.js 内置测试运行器（Node 20+）：

```bash
node --test tests/drying.test.cjs
```

## 数据来源与许可

- 天气数据来自 [Open-Meteo Forecast API](https://open-meteo.com/en/docs)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。
- 本项目代码基于 [MIT License](./LICENSE) 开源。
