# Web 后端接口与验收

[操作样例](web-v3.md) · [角色和工具边界](architecture.md#模型能调用哪些工具) · [数据库](database.md) · [本地交互式 OpenAPI](http://127.0.0.1:8000/docs)

以下路径均相对于 `/api`。开发时浏览器经 Vite 同源代理访问。服务端固定本机身份，没有公网登录。除上传外，写入使用 JSON。请求同步返回当前结果，无后台任务轮询。字段类型和上限以 [Start、Action、Edit](../backend/app/harness.py) 与运行中的 [OpenAPI](http://127.0.0.1:8000/openapi.json) 为准。

## 1. 建立一场面试

上传资料时先向 `POST /documents` 提交 multipart 表单，字段名为 `file`。支持文字型 PDF、DOCX、MD 和 TXT，单文件最多 8 MiB，PDF 最多 100 页。返回的 `text` 用于填充对应文本字段。`receipt` 可放入创建请求的 `receipts` 数组，关联解析步骤。凭据仅保存在进程内，服务重启后失效。

`POST /sessions` 接收一次创建请求。例如在本地 API 文档中提交以下合成数据，无需外部密钥。

```json
{
  "request_id": "36b399ea-04f7-49ac-a686-c5cc330f929d",
  "title": "示例团队 · 后端一面",
  "kind": "review",
  "text": "1. 如何处理重复消费？\n答：用业务唯一键去重。\n2. 如何处理缓存删除失败？\n答：记录失败操作并异步重试。",
  "ai": false,
  "online": false
}
```

响应中的 `id` 即请求 UUID。相同编号和内容再次提交返回已有场次。同编号不同内容会冲突。另开一场应生成新 UUID。Web 会依据配置预选模型和搜索，直接请求 API 时这两个布尔值默认均为 false。

| kind | 额外必填 | 准备完成后 |
| --- | --- | --- |
| review | text，最多 80000 字 | 待校对，逐题检查识别的问答 |
| mock | role、jd、resume | 待组卷，核对项目与来源。count 可选 1 至 20，默认 10。by_role 开启后搜索省略公司 |
| practice | items，至少一道，必须有 prompt | 待练习，可从个人题库直接组卷 |

## 2. 推进场次

`POST /sessions/{sid}/actions` 每次携带最新 `revision` 和一个 `op`。成功后使用响应中的新版本。下表中的 `index` 从 0 起算，Trace 里的题号从 1 起算。

| op | 使用条件与参数 |
| --- | --- |
| extract、correct | 真实复盘重新抽取，或在待校对时以完整 items 和 result 保存修改 |
| search、generate | 待组卷时重新搜索会清空旧选择。组卷提交 projects、selected 公开来源下标、bank_ids、memory_ids、auto_memory、mcp_ids 及 ai |
| reorder、start | 待练习时按 question_id 提交保留的题目顺序，或开始作答 |
| reveal、mark | 传 index。交卷前查看答案留下 seen 标记。mark 切换 flag 指定的 starred 或 weak |
| draft、follow | 先以完整 items 保存主答，再用 index 追问。按返回的每个追问 ID 填写 items 中的 replies，下一次草稿或交卷一起提交 |
| report | 待校对或作答中提交完整 items，按需指定 ai。真实复盘可附带 result。读取 status、summary、report_version 与各题反馈 |
| retry、retry_failed | 完成或部分失败后按 index 重评，真实面试可在 items 中附一条修订。部分失败时也可批量重试失败项 |
| resume | 仅恢复停留在准备中的场次。已保存的作答直接读取详情继续 |

前端提交时按 Edit 的字段构造 items，保留 question_id、题面、原答及补答。不要把包含评分信息的完整响应对象直接传回。每题最多 25 次追问，补答按 ID 匹配，避免题目调整后错位。手动指定记忆使用 `id@revision`。组卷最多选择 8 道个人面经题、5 条记忆和 3 个 MCP 工具。

- `GET /sessions` 返回工作台摘要、题目状态和关联 Trace ID。`GET /sessions/{sid}` 返回完整场次。
- `GET /sessions/{sid}/messages` 按序返回消息及修订。`GET /sessions/{sid}/reports/{version}` 返回历史快照。
- `GET /sessions/{sid}/trace` 按 seq 返回步骤。按 run_id 分组，按 parent_seq 挂接子步骤，detail 包含上下文和计量信息。
- `DELETE /sessions/{sid}` 连同消息、报告、步骤和来源记忆一起删除。新建练习使用独立副本。

## 3. 管理接口

| 资源 | 请求及约束 |
| --- | --- |
| 公司面经 | POST /experiences/preview 传 title、original。POST /experiences 追加 company、role 和校对后的 rows，单份 1 至 300 题。GET /experiences 查看目录。GET 或 DELETE /experiences/{eid} 读取原文或删除 |
| 简历 | GET /resumes 列表。POST /resumes 传 title、body 与可选 role，另存版本时带 id 和 version。GET /resumes/{rid}/{version} 读取指定版本。DELETE /resumes/{rid}?version=最新版本 删除整份简历 |
| 记忆 | GET /memories 查看记录。POST /memories 传 kind、body、status，更新时携带 id 和 revision。status 可为 active 或 paused。DELETE /memories/{key}?revision=当前版本 执行遗忘。模型提取后自动保存，无需确认请求 |
| 角色 | GET /profiles 读取两份配置。POST /profiles/{role} 按 revision 保存 interviewer 或 coach 的完整设置。预算 3000 至 64000，默认 16000。模型留空沿用服务端默认值 |
| 工具 | GET /capabilities 读取内置工具和扩展。POST /capabilities/builtin/{name} 传 enabled。POST /capabilities/discover 传 url 发现 MCP 工具。POST /capabilities 保存 Skill 或 MCP，编辑时带 id 和 revision。DELETE /capabilities/{key}?revision=当前版本 删除 |
| 兼容与诊断 | GET /health 检查配置。GET、POST /reviews 和 DELETE /reviews/{record_id} 保留旧单题操作。POST /topics/search 为内置题语义检索 |

## 4. 出错后如何处理

先查看 HTTP 状态和业务状态。404 表示资源不存在或不可访问。409 时重读场次或配置，比较版本再决定是否重提。422 时检查字段与类型。即便请求成功，模型不可用仍可能产生本地检查、降级或部分失败。结合 warning、题目反馈和 Trace 判断。网络超时先重读场次，服务商可能已计费，避免盲目重发。

[场次与角色测试](../backend/tests/test_sessions.py) · [MCP 测试](../backend/tests/test_mcp.py) · [浏览器全流程](../frontend/e2e/harness.spec.ts)
