# 费曼学习搭档

> **体验地址：https://feynman.timegogo.top/home/**

## 功能简介

费曼学习搭档是一款支持 Web 和桌面端的 AI 学习助手。你可以通过对话理解一个概念，把讨论整理成知识文档，再用自己的话讲一遍，检验是否真正掌握知识。

| 对话学习     | <img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227105235707.png" alt="image-20261227105235080" style="zoom: 33%;" /> |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 自动整理笔记 | <img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227105749152.png" alt="image-20261227105748563" style="zoom: 25%;" /> |
| 内置知识库   | <img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227110600203.png" alt="image-20261227110600147" style="zoom: 25%;" /> |
| 语音复述     | <img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227172425019.png" alt="image-20261227172424930" style="zoom:25%;" />  |

## 快速开始

| 文档                                                        | 主要内容                                                     |
| ----------------------------------------------------------- | ------------------------------------------------------------ |
| [快速开始](docs/operation/quick-start.md)                   | 选择本地 Docker 部署、源码运行或云端部署，按步骤启动应用。   |
| [游客公共 AI 服务配置](docs/operation/public-ai-service.md) | 为游客配置模型、联网搜索和语音识别，设置每日限额并验证服务。 |
| [可观测性配置](docs/operation/observability.md)             | 启用 Mastra 观测库或阿里云监控，调整采样率并排查上报问题。   |

## 了解更多

| 文档                                                          | 主要内容                                                             |
| ------------------------------------------------------------- | -------------------------------------------------------------------- |
| [项目架构设计](docs/tech/architecture.md)                     | 了解各模块的职责，以及对话、知识文档生成和复述评估的完整流程。       |
| [后端架构](docs/tech/backend-architecture.md)                 | 了解后端如何验证身份、选择模型、调用工具和管理对话记忆。             |
| [数据库设计](docs/tech/database-design.md)                    | 了解业务库与观测库的分工、核心数据模型，以及如何保证数据一致性。     |
| [Web 前端架构](docs/tech/web-architecture.md)                 | 了解应用启动、路由切换、工作区生命周期和页面状态管理。               |
| [一码双端](docs/tech/cross-platform.md)                       | 了解 Web 与 Electron 如何共享前端代码、适配原生权限并分别构建发布。  |
| [Web 性能优化](docs/tech/web-performance.md)                  | 了解如何加快首屏加载和切页、优化长对话与图表渲染，并验证效果。       |
| [前后端 API 与界面一致性](docs/tech/consistency.md)           | 了解前端如何从后端路由推导接口类型，并用主题变量和组件统一界面风格。 |
| [环境和数据隔离](docs/tech/isolation.md)                      | 对照开发、自托管和云端环境的配置、数据库与登录状态隔离方式。         |
| [可观测性设计](docs/tech/observability-design.md)             | 了解 Mastra 和云监控各自采集哪些数据，以及如何关联请求、分析延迟。   |
| [游客公共 AI 服务设计](docs/tech/public-ai-service-design.md) | 了解游客与个人凭据如何隔离，以及并发请求如何预占和结算额度。         |

## 许可证

本项目采用 [MIT 许可证](LICENSE)。
