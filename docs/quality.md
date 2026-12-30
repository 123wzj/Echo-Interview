# 质量检查与私有配置

## GitHub 自动检查

[CI 工作流](../.github/workflows/ci.yml) 在 main 推送、目标为 main 的 PR 和手动触发时运行。外部 PR 使用 pull_request、只读 contents 权限和临时托管运行器。不得使用生产凭据、带密钥的自托管节点或会执行外部 PR 代码的 pull_request_target。所有 Action 用提交 SHA 固定。

| 检查 | 通过条件 |
| --- | --- |
| Backend | Python 3.12，pip check、Ruff、Pyright、pytest。语句与分支综合覆盖率至少 80% |
| Frontend | Node 22，冻结 pnpm 锁文件，ESLint、Prettier、Vitest、TypeScript、静态构建和桌面/手机 Playwright。行和语句至少 75%，函数 65%，分支 60% |
| Gitleaks | 固定版本并验证下载包摘要，扫描当前提交历史。使用默认规则及模型密钥补充规则，输出脱敏 |
| Dependency review | 仅 PR 运行，新增高危及严重漏洞阻止合并 |

GitHub 仓库设置另外管理 CodeQL、Dependabot 安全更新、密钥扫描、推送保护和 main 分支保护。Dependabot 每周检查 Actions、前端和 Python 依赖。不要自动合并大版本升级。单人维护采用 PR、最新分支、四项检查及对话解决，无最低人工批准人数。没有自动部署任务。

开发依赖与运行时分开维护。ChromaDB 1.5.9 涉及 GHSA-36p7-vc44-83pf、GHSA-xph7-9rjv-w5fr、GHSA-2wm9-hf6c-p5cr 和 GHSA-f4j7-r4q5-qw2c。当前只在测试子进程中用隔离临时目录和合成数据验证嵌入式存储，不启用服务端，不加载外部索引或不可信配置。运行时从 backend/requirements.in 安装，不能使用开发环境或 Windows 测试快照作为服务器镜像。接入个人数据前重新核查修复版本和隔离机制。

## 本机 AI 代码审查

审查在本地 push 到 origin 时触发。为了让公开 PR 无法访问个人模型密钥，GitHub Actions 不接入该模型。审查只显示在安装钩子的本机终端，其他协作者或网页提交不会运行该钩子。审查提示不承担合并门禁。

- 本地钩子通过 Conda 的隔离 Python 执行装在 .git/hooks 中的受信副本，切分支不会修改该副本。只对分支执行，首次推送从 origin/main 的共同祖先比较，后续与远端旧提交比较。
- 先检查新增提交是否包含私有环境文件或本地密钥原值，发现时停止推送。日常仍需审阅 git diff，自动扫描不能覆盖一切敏感内容。
- 只有 backend/app 的 Python 及 frontend/src 的 TS、TSX 代码差异会提交给模型服务，最多 12000 字符。发现疑似凭据时跳过模型请求。结果截断、去控制字符，不执行模型输出。模型不可用、未配置或无代码差异时明确提示，不要求 AI 给出批准。
- 安装前先检查现在的 hooksPath 和已有钩子，不覆盖自定义钩子。安装意味着同意在推送时向本机配置的模型服务发送上述代码差异，可能产生费用。仅在确认可信后复制脚本。更新脚本后需重新安装。其他平台另需授予 pre-push 执行权限。

```powershell
git config --get core.hooksPath
Get-ChildItem .git/hooks
Copy-Item tools/aicr.py .git/hooks/echo-aicr.py
Copy-Item tools/pre-push .git/hooks/pre-push
```

## 模型配置

从 [.env.example](../.env.example) 创建根目录的 .env.local。已有文件时只编辑所需项，不覆盖。禁止提交本地文件、把真实值填到示例、将密钥注入前端或上传至 GitHub Secrets。配置更改后重启 API，钩子每次读取本地文件。

| 变量 | 含义 |
| --- | --- |
| LLM_PROVIDER、LLM_BASE_URL、LLM_API_KEY、LLM_MODEL | 选择 openai，使用兼容 Chat Completions 的 HTTPS API 根路径，包含版本目录。模型审查和单题复盘复用此服务 |
| SILICONFLOW_BASE_URL、SILICONFLOW_API_KEY | 硅基流动的 HTTPS API 根路径和本机私有密钥 |
| EMBEDDING_PROVIDER、EMBEDDING_MODEL、RERANKER_PROVIDER、RERANKER_MODEL | 两项服务均选择 siliconflow，各指定模型 ID |
| ASR_PROVIDER | 继续使用 mock |

单题默认只用离线表达规则。手动勾选 AI 后提交本次问题和回答，不发送标题、历史记录和简历。题库搜索默认在本地过滤；点击语义检索才提交搜索词和内置题目，余弦初筛前五后重排。失败保留输入或关键词结果。若健康检查显示配置齐全但调用失败，检查提供方的模型通道、分组和费用。不要把包含认证信息的调试输出贴到工单。
