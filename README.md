# 回声 Echo · 面试复盘助手

这是可在本地运行的 M0 工程。使用 React、TypeScript、Vite、FastAPI、SQLite 和 OpenTelemetry。Python 3.12，Node.js 22，pnpm 10.11.0。开发约束见 [AGENTS.md](AGENTS.md)。

| 想了解的内容 | 入口 |
| --- | --- |
| 范围、阶段、隐私、验收 | [产品需求](docs/prd.md) |
| 桌面与手机页面、入口、状态 | [页面和交互](docs/pages.md) |
| 表、索引、约束、迁移、恢复 | [数据库设计](docs/database.md) |
| API、工作流、配置与追踪 | [技术架构](docs/architecture.md) |
| 如何纠错、记忆和改进策略 | [Agent 专项设计](docs/agent-design.md) |

![工作台预览](docs/previews/desktop.png)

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

1. 选择“新建复盘”，输入一道问题和当时的回答。也可从题库直接开始。首次看到的三条示例不会写入数据库。
2. 保存后查看回答、原文节选与规则提示。展开“追踪信息”，复制 Trace ID，在本地日志中搜索。示例命令如下。

```powershell
Get-Content .\logs\events.jsonl -Tail 10
```

3. 点击“重新练习”，重新回答并保存。回到“面试复盘”，可以搜索、查看或确认删除记录。重启后记录仍在本机。
4. 如需覆盖路径和日志级别，在项目根创建被忽略的 `.env.local`，变量见 [.env.example](.env.example)。相对路径从项目根解析，环境变量优先。默认数据为 `data/app.sqlite3`，启动时顺序执行 [SQL 迁移](backend/migrations/001_workspace.sql)。不要把开发库指向生产文件。

**使用边界**　本地单用户，未接入真实鉴权。请只用合成样本，勿绑定公网。M0 的“模拟”是内置问题和表达词规则，不能判断专业正确性。Chroma 只在隔离测试中验证，未接入个人数据。录音转写、云模型、联网面经、向量召回、跨设备同步和策略自动优化均为规划能力。当前页面没有远程模型调用。

## 检查与测试

```powershell
conda run -n interview-agent python -m ruff check backend
conda run -n interview-agent python -m ruff format --check backend
conda run --no-capture-output -n interview-agent python -m pytest
pnpm --dir frontend test
pnpm --dir frontend build
pnpm --dir frontend e2e
```

pytest 创建独立数据库和向量目录，Chroma 测试用合成向量，不下载模型。Playwright 需要本机 Chrome，测试前先构建前端。它在 127.0.0.1:18769 启动独立临时 API 和静态站点，执行桌面及手机视口测试，截图存入被忽略的 frontend/test-results。浏览器模拟无法替代手机麦克风、锁屏和系统音频测试。
