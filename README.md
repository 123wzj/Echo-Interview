# 回声 Echo · 面试复盘助手

[公司面经](http://127.0.0.1:5173/#bank/experiences) · [Agent 配置](http://127.0.0.1:5173/#agents) · [简历管理](http://127.0.0.1:5173/#resumes) · [记忆管理](http://127.0.0.1:5173/#memory) · [MCP 与 Skill](http://127.0.0.1:5173/#tools) · [模型调用范围](docs/architecture.md#模型能调用哪些工具)

[文档索引](docs/README.md) · [主应用操作指南](docs/web-v3.md) · [后端接口](docs/backend-v3.md) · [历史设计原型](http://127.0.0.1:5173/design/)

打开本机页面前请先[启动前后端](#本地启动)。历史原型使用演示数据，刷新后重置，独立于正式构建。

当前为本地整场复盘与岗位模拟预览版。使用 React、TypeScript、Vite、FastAPI、SQLite 和 OpenTelemetry。Python 3.12，Node.js 22，pnpm 10.11.0。开发约束见 [AGENTS.md](AGENTS.md)。

| 想了解的内容 | 入口 |
| --- | --- |
| 范围、阶段、隐私、验收 | [产品需求](docs/prd.md) |
| 桌面与手机页面、入口、状态 | [页面和交互](docs/pages.md) |
| 表、索引、约束、迁移、恢复 | [数据库设计](docs/database.md) |
| API、工作流、配置与追踪 | [技术架构](docs/architecture.md) |
| 如何纠错、记忆和改进策略 | [Agent 专项设计](docs/agent-design.md) |
| CI、分支保护、AI 审查及本地模型 | [质量检查与私有配置](docs/quality.md) |

![工作台预览](docs/previews/sessions.png)

[桌面题单](docs/previews/paper.png) · [手机题单](docs/previews/phone-paper.png)

## 本地启动

在项目根目录使用 PowerShell。本机已有 interview-agent 时直接检查和安装依赖。新机器先按 [环境文件](environment.yml) 执行一次 `conda env create -f environment.yml`。Windows 的开发快照锁定在 [requirements-win.lock](backend/requirements-win.lock)，其他平台需根据 [开发依赖](backend/dev.in) 重新解析和验证。

```powershell
conda run -n interview-agent python -m pip install -r backend/requirements-win.lock
conda run -n interview-agent python -m pip check
pnpm --dir frontend install --frozen-lockfile
```

两个终端分别运行以下命令。默认不需要 API Key，也不需要复制配置文件。

```powershell
conda run --no-capture-output -n interview-agent python -m uvicorn backend.app.main:create_app --factory --host 127.0.0.1 --port 8000 --no-access-log
```

```powershell
pnpm --dir frontend dev
```

访问 [本地工作台](http://127.0.0.1:5173) 或 [本地 API 文档](http://127.0.0.1:8000/docs)。可通过 [健康检查](http://127.0.0.1:5173/api/health) 确认代理连通。在对应终端按 Ctrl+C 退出。

## 第一次使用

1. 在工作台选择“导入整场面试”并填入示例，或上传带文字的 PDF、DOCX、MD、TXT。多个文件会合并为一场。校对后确认整场，查看逐题反馈。点击“修订原答”能重评本题，并与旧版报告对比。
2. 在“模拟面试”填入岗位、JD 和简历，确认想被追问的项目。联网可选公司同岗或同类岗位。Tavily 只接收预览中的公司、岗位、轮次和公共关键词。核对来源后勾选引用，再组卷。题目默认折叠参考答案，开始后可以整卷填写、继续追问或保存退出。
3. 在“题库”跨场次选择多道题建立专项练习。通过“查看链路”核对提取、搜索、组卷、作答、复盘和重试步骤。旧单题记录仍可在工作台查阅。
4. 在“简历管理”上传文件、粘贴或从历史模拟导入简历，核对项目并保存。修改会另存版本。选择“用此版本模拟”后，仍可校对本场副本。删除简历库条目不会删除历史模拟中的快照。
5. 在“题库 → 公司面经”一次上传最多 10 份文件或粘贴文本。用“技术一面、技术二面、综合面”等独立标题，题目用编号或问号分隔，回答和追问单独标注。可在入库前校对题面和轮次。重复题合并并保留各轮出处。可选择整轮练习，或从模拟组卷页引用面经。
6. 答题后点“继续追问”，每次追问有独立补答框。重新打开场次会恢复问答。较长对话自动生成带题号的摘录摘要。交卷后在报告中选择“查看本场记忆”，模型按原答和补答自动提取并保存项目事实、偏好与能力观察。可随时修改、暂停或遗忘。已有报告与原始场次保留，删除来源场次同时删除关联记忆。
7. 在“Agent 配置”分别设置面试官和复盘教练的模型、Prompt、预算、计费单价、函数和扩展。模型名称需要已配置的服务商支持。工具和纯文本 Skill 在“MCP 与 Skill”管理。Trace 按运行展示步骤、调用关系、用量、费用和上下文组成。
8. 组卷默认自动召回相关记忆，追问排除历史能力观察，复盘隔离旧记忆。默认使用本地关键词。面试官配置中可选用 Chroma、BGE-M3 与重排，此时会向硅基流动发送基础脱敏的记忆和查询。请先阅读[本地依赖风险](docs/quality.md)。可单场关闭自动召回。
9. 私有配置写入根目录下已被 Git 忽略的 `.env.local`，变量见 [.env.example](.env.example)。搜索使用 SEARCH_PROVIDER=tavily 和 SEARCH_API_KEY。新场次已配置的大模型与模拟面经搜索默认开启，提交前可分别关闭。记忆语义检索需要在面试官配置中单独开启。健康检查仅验证配置是否齐全。模型不可用时会标明本地检查或分析失败，可重试。使用真实材料前请自行核对隐私和服务授权。

**使用边界**　本地单用户，未接入真实鉴权，请仅在回环地址预览。默认存储为 data/app.sqlite3，启动时自动执行[版本化迁移](backend/migrations/004_harness.sql)。当前仅保存文档提取文本，扫描件需先 OCR。任务同步执行，暂未提供持久后台队列、语音转写、跨设备同步、私人知识库向量检索或自动策略发布。Chroma 可用于本地可选记忆索引，默认关闭。

## 检查与测试

```powershell
conda run -n interview-agent python -m ruff check backend tools
conda run -n interview-agent python -m ruff format --check backend tools
conda run -n interview-agent python -m pyright
conda run --no-capture-output -n interview-agent python -m pytest --cov=backend.app
pnpm --dir frontend lint
pnpm --dir frontend coverage
pnpm --dir frontend build
pnpm --dir frontend e2e
```

pytest 创建独立数据库和向量目录，Chroma 测试用合成向量，不下载模型。Playwright 需要本机 Chrome，测试前先构建前端。它在 127.0.0.1:18769 启动独立临时 API 和静态站点，执行桌面及手机视口测试，截图存入被忽略的 frontend/test-results。浏览器模拟无法替代手机麦克风、锁屏和系统音频测试。
