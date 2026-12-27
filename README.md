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

## 技术架构

Web 和 Electron 桌面端共享一套 React 界面。后端采用模块化单体架构，在同一个 Node.js 进程中运行 API、业务服务和 Mastra 智能体与工作流。PostgreSQL 分库存储业务数据和观测记录。

![费曼学习搭档系统架构全景图](https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227190524656.svg)

阅读[项目架构设计](docs/tech/architecture.md)，了解技术选型、部署方式和核心业务流程，并查阅各专项技术文档。

## 许可证

本项目采用 [MIT 许可证](LICENSE)。
