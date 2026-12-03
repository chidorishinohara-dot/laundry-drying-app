<div align="center">
  <img src="./icon.svg" width="80" alt="晒衣助手图标" />
  <h1>晒衣助手 · Laundry Drying App</h1>
  <p>零构建依赖的移动端轻量 PWA，基于 Open-Meteo 最近天气网格与“干燥预算”模型，直接给出预计干透时间与最佳挂出窗口。</p>

  <p>
    <a href="https://github.com/chidorishinohara-dot/laundry-drying-app/actions/workflows/test.yml"><img src="https://github.com/chidorishinohara-dot/laundry-drying-app/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
    <a href="#项目结构"><img src="https://img.shields.io/badge/dependencies-zero-2ea44f?style=flat-square" alt="Zero Dependencies"></a>
    <a href="#快速上手"><img src="https://img.shields.io/badge/PWA-installable-0969da?style=flat-square" alt="PWA Ready"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="License: MIT"></a>
  </p>

  <p>
    <a href="https://chidorishinohara-dot.github.io/laundry-drying-app/"><strong>在线打开演示 →</strong></a>
    &nbsp;·&nbsp;
    <a href="https://chidorishinohara-dot.github.io/laundry-drying-app/?demo=1">模拟天气模式（?demo=1）</a>
  </p>
</div>

---

## 界面预览

<p align="center">
  <img src="./assets/preview-mobile.png" alt="首页：定位切换、干透时长与网格来源" width="290" />
  &nbsp;&nbsp;&nbsp;
  <img src="./assets/preview-7day.png" alt="未来 7 天晾晒对比与本周最佳" width="290" />
</p>

<p align="center"><sub>* 上方截图基于日间示例天气数据渲染（<code>13:30</code>），实际使用时自动拉取对应位置的 Open-Meteo 实时预报。</sub></p>

## 快速上手

1. **打开网页**：直接访问 [在线页面](https://chidorishinohara-dot.github.io/laundry-drying-app/)（iPhone Safari 可点击「分享 → 添加到主屏幕」像独立 App 一样使用）。
2. **选定位置**：点击顶部 `📍 上海（默认） ▾`，一键使用 **浏览器实时定位**、搜索任意城市，或选择常用城市。
3. **选择衣物厚度**：在 `薄衣 · T恤` / `日常 · 卫衣牛仔` / `厚件 · 床单毛巾` 之间切换，即可直接查看 **预计干透时间**、**近两天最快挂出时刻** 与 **未来 7 天最佳洗衣日**。

## 核心特性

- **实时定位与最近网格匹配**：支持浏览器实时 GPS 定位与 `Open-Meteo Geocoding` 城市搜索；按当地时区划分日界线。
- **数据来源透明，绝不编造假天气**：首页、实况页与校准页均明确展示目标坐标、Open-Meteo 返回的最近网格中心坐标及两者距离（km）。真实网络与缓存均不可用时直接提示错误，不会静默伪造模拟数据。
- **直观的干透时间估算**：摒弃抽象评分，直接输出耗时区间（如 `2.5–4h`）与预计干透时刻；潮湿冬季自动提示「建议烘干」。
- **可选一键阳台校准**：提供 `0.75×` / `1.0×` / `1.3×` 三档阳台通风系数，仅保存在本机。

## “干燥预算”模型原理

将湿衣物需要蒸发的水分视为一笔固定的干燥预算 $W$，从挂出时刻起逐小时累加等效蒸发量，直至累计达到 $W$：

$$\text{每小时等效蒸发} = k \times \text{VPD}(T, RH) \times f(\text{风速})$$

| 要素 | 规则 / 默认值 | 说明 |
| --- | --- | --- |
| 水汽压差（VPD） | $e_s(T) \times (1 - RH/100)$ | 衡量空气吸湿潜力（kPa），基于 FAO-56 定义 |
| 风速增益 $f(\text{风速})$ | $1 + 0.35 \times \min(v, 25) / 25$ | 有顶棚阳台按折减风速平滑增益（`1.0×`–`1.35×`） |
| 衣物预算 $W$ | 薄衣 `3.4` / 日常 `5.8` / 厚件 `9.0` | 以 ±20% 浮动给出预计干透区间 |
| 风险拦截（Veto） | 雷暴 / 冻雨雪 / `T ≤ 0℃` / 风 `≥ 30` 或阵风 `≥ 40 km/h` | 该小时蒸发计 0 并暂停推荐；普通降雨仅提示挂内侧 |

## 隐私与数据边界

- **仅直连官方气象接口**：网页仅向 `api.open-meteo.com`（天气预报）与 `geocoding-api.open-meteo.com`（城市搜索）发送坐标或城市关键词，没有任何自有后端、统计埋点或第三方追踪脚本。
- **仅存本机浏览器**：`localStorage` 仅保存你选定的位置、衣物厚度档位、阳台校准系数与最近一次天气缓存；清除浏览器站点数据即可全部抹除。
- **严格区分模拟演示**：模拟天气仅在访问 `?demo=1` 或在断网报错条中主动点击「先看模拟演示」时启用，并会在顶部显示醒目的黄色提示横幅。

## 本地运行与测试

页面为纯静态 HTML / CSS / JavaScript，无需打包工具即可启动或测试：

```bash
git clone https://github.com/chidorishinohara-dot/laundry-drying-app.git
cd laundry-drying-app

# 运行单元测试（Node.js 20+）
node --test tests/drying.test.cjs

# 启动本地静态服务预览（任选其一）
npx serve .
python -m http.server 8080
```

## 项目结构

```text
.
├── index.html             # 页面结构、位置抽屉与 PWA 元信息
├── styles.css             # 清爽晨空浅色高对比度样式
├── drying-model.js        # VPD + 干燥预算模型、最优时机与 7 天排序
├── app.js                 # Open-Meteo 天气/地理编码接口与严格缓存兜底
├── ui.js                  # 定位切换、网格来源展示、衣物档位与视图渲染
├── sw.js                  # Service Worker 离线壳缓存
├── manifest.webmanifest   # PWA 安装清单
├── assets/                # README 展示截图
├── tests/
│   └── drying.test.cjs    # Node 内置测试套件（30 项单测）
├── .github/
│   ├── scripts/           # 备用天气快照抓取脚本
│   └── workflows/         # CI 单元测试（test.yml）与手动快照工作流
└── LICENSE                # MIT 协议
```

## 数据来源与许可

- 天气预报与地理编码来自 [Open-Meteo Forecast & Geocoding API](https://open-meteo.com/en/docs)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。
- 本项目代码基于 [MIT License](./LICENSE) 开源。
