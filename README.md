# 费曼学习搭档

> **体验地址：https://feynman.timegogo.top/home/**

## 功能简介

费曼学习搭档是一款支持 Web 和桌面端的 AI 学习助手。你可以通过对话理解一个概念，把讨论整理成知识文档，再用自己的话讲一遍，检验是否真正掌握知识。

| 对话学习     | <img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227105235707.png" alt="image-20261227105235080" style="zoom: 33%;" /> |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 自动整理笔记 | <img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227105749152.png" alt="image-20261227105748563" style="zoom: 25%;" /> |
| 内置知识库   | <img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227110600203.png" alt="image-20261227110600147" style="zoom: 25%;" /> |
| 语音复述     |                                                                                                                                                       |

## 快速开始

| 文档                                                    | 主要内容 |
| ------------------------------------------------------- | -------- |
| [快速开始](docs/operation/quick-start.md)               |          |
| [公共 ai 服务配置](docs/operation/public-ai-service.md) |          |
| [遥测配置](docs/operation/telemetry.md)                 |          |

## 了解更多

| 文档                                                | 主要内容                                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------------------- |
| [项目架构设计](docs/tech/architecture.md)           | Web、桌面端与后端如何协作，如何处理对话、生成知识文档和评估费曼复述。            |
| [前后端 API 与界面一致性](docs/tech/consistency.md) | 前端如何从后端路由推导接口类型，如何通过主题变量和通用组件统一配色、字号与交互。 |
| [Web 性能优化](docs/tech/web-performance.md)        | 如何加快首屏加载和页面切换，优化长对话与图表渲染，并验证优化效果。               |
| [环境隔离](docs/tech/environment-isolation.md)      | 本地开发、本地自托管和云端部署如何隔离数据、配置与登录状态。                     |
| [监控系统的实现与配置](docs/tech/monitoring.md)     | Mastra 观测与阿里云监控各自采集哪些数据，如何按需启用、验证和排查问题。          |

## 许可证

本项目采用 [MIT 许可证](LICENSE)。
