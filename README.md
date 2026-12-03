# 晒衣助手（Laundry Drying App）

> **状态：已归档（Archived · 2026-12-03）**  
> 本项目已停止维护并封存于 `v19`（已完成脱敏归档）。

## 项目简介

一个无构建依赖的纯静态移动端 PWA，面向有顶棚、通风的阳台晾晒场景：

- 数据源：[Open-Meteo Forecast API](https://open-meteo.com/en/docs)（默认使用示例坐标，可在 `app.js` 的 `LOCATION` 中自行修改经纬度；v19 新增同域 `weather-fallback.json` 与 `localStorage` 两级兜底）。
- 评估模型：基于温湿度计算空气水汽压差（VPD），结合强风、雷暴、冻雨雪、冰点等风险门槛筛选可晾时段。
- 模型说明与调研记录见 [`MODEL-RESEARCH.md`](./MODEL-RESEARCH.md)。

## 归档说明

- 已停用 `.github/workflows/refresh-weather-fallback.yml` 中的定时抓取任务（仅保留 `workflow_dispatch` 手动触发）。
- 已移除所有个人/地点定制信息，改为通用示例配置。

## 本地运行与测试

```bash
# 运行单元测试（Node.js 22+）
node --test tests/drying.test.cjs
```

页面为纯静态 HTML/CSS/JS，可使用任意本地静态服务器打开 `index.html` 预览。
