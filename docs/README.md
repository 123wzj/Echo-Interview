# 回声 Echo 文档

[项目与启动方式](../README.md) · [产品需求](prd.md) · [页面与操作](pages.md) · [系统架构](architecture.md) · [数据设计](database.md)

主应用以一场面试为单位。上传自己的问答走「面试复盘」，整理他人的面经走「题库 → 公司面经」。后者只提供题源，练习时填写的回答才会进入个人复盘。

![工作台](previews/sessions.png)

## 按任务查阅

| 要做的事 | 文档 | 对应实现 |
| --- | --- | --- |
| 从三轮面经选择一道题开练 | [Web 操作与样例](web-v3.md) | [题库](../frontend/src/experience.tsx) |
| 选择简历版本，结合 JD 和指定材料出题 | [页面与交互](pages.md) | [模拟准备](../frontend/src/setup.tsx) |
| 设置两个角色、工具范围和输入预算 | [运行规则](architecture.md#模型能调用哪些工具) | [角色配置](../backend/app/profiles.py) · [执行权限](../backend/app/runtime.py) |
| 确认记忆从哪里来、如何修改和遗忘 | [记忆与 Trace](agent-design.md) | [记忆写入](../backend/app/management.py) · [召回](../backend/app/recall.py) |
| 对接接口、排查版本冲突 | [后端接口](backend-v3.md) | [场次执行](../backend/app/harness.py) |
| 迁移或恢复本地数据 | [SQLite 与 Chroma](database.md) | [迁移脚本](../backend/migrations/) |
| 配置模型、运行回归、检查数据外发 | [质量与私有配置](quality.md) | [后端测试](../backend/tests/) · [浏览器测试](../frontend/e2e/) |

## 当前版本边界

- 主应用使用 SQLite schema 4 与 `session-v4` 场次策略。旧版单题记录继续保留。文档文件名中的 v3 指最初设计轮次。
- 启动后通过 [本机工作台](http://127.0.0.1:5173/) 体验真实数据流程。[/design/](http://127.0.0.1:5173/design/) 是另一个使用演示数据的历史原型。公开仓库中的本机链接需要先启动服务。
- 本地单用户，无正式登录、跨设备同步、录音转写、持久后台队列或自进化策略发布。当前使用原文摘录压缩多轮历史。向量索引默认关闭。
- 截图和样例取自隔离测试数据。文档中的目标流程、示意数据和验收目标不代表线上服务承诺。
