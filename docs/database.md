# SQLite 与 Chroma 数据设计

[业务要求](prd.md) · [工作流](architecture.md) · [迁移目录](../backend/migrations/) · [接口与验收](backend-v3.md)

## 1. 边界与约束

主应用使用 SQLite schema 4。后端启动时按序应用迁移，保留 [M0 单题数据](../backend/migrations/001_workspace.sql)。业务数据以 SQLite 为准。上传文档目前保存提取文本，原始文件和音频存储属于后续规划。场次步骤保存在业务库，技术日志单独轮转。

服务端固定本机用户，通过 owner 或 owner_id 限定根记录，子记录按所属场次查询。请求正文不能指定身份。记录使用 UTC 时间，Trace 根据实际分项用量和配置单价估算人民币费用。正式多用户鉴权尚未接入。

## 2. 预览版数据字典

[第二次迁移](../backend/migrations/002_sessions.sql)保留旧单题表，以 interviews 为归属根。新场次的创建请求 UUID 同时作为场次 ID。服务器核验归属和请求内容摘要，更新时校验 revision。应用目前使用单进程锁，不能横向扩容。

| 新表 | 数据和生命周期 |
| --- | --- |
| sessions | 每场一行，保存最新 JSON 状态、修订号和更新时间。状态含原始文本、岗位、已选项目、面经片段、题目 ID、回答和反馈。模拟与专项练习在 interviews 中均为 practice，在状态内分别为 mock、practice |
| steps | 每个步骤一行，按场次和序号读取。记录运行、Trace、Span、题号、时间、状态、用量和白名单摘要 |
| session_reports | 按场次和版本保存报告快照。重评只替换当前题和汇总，旧版保留作对比。删除场次级联删除上述三表数据 |

复练生成独立副本，来源场次删除后其链接失效。

[第三次迁移](../backend/migrations/003_management.sql)引入简历、记忆和扩展管理。

| 第三次迁移 | 数据和生命周期 |
| --- | --- |
| resumes | 按 owner、id、version 保存文本和岗位，每次编辑新增版本。删除全部版本前核验最新版。场次保存独立副本 |
| memories | 手动事实、偏好和观察可由本人启用或暂停。自动观察需引用原答且未看过答案、未标为不确定。自动记录按 (owner, source, question) 唯一。能力观察使用原题 ID，项目事实和偏好分别追加 `:fact` 和 `:preference`。重评时重新校验证据。遗忘清除正文、短引和题号，保留来源和题目标识以避免重建。删除来源场次级联清理，手动记忆遗忘时直接删除 |
| extensions | 记录 Skill 文本和阶段，或 MCP 地址、工具和签名，用户内同类名称唯一。编辑和停用核对 revision |
| disabled_tools | 按用户、内置函数名保存停用项 |

[第四次迁移](../backend/migrations/004_harness.sql)将原待确认记忆转为生效，沿用原更新时间作为历史保存时间，不改变暂停和遗忘状态。SQLite 为业务事实来源，Chroma 只保存向量、记录 ID、用户与修订号。

| 第四次迁移 | 用途 |
| --- | --- |
| experiences、bank_questions、occurrences | 面经原文与去重题面分离，按文档内序号记录各轮出处 |
| profiles | 按用户和角色保存配置、修订号及更新时间 |
| messages | 按场次、题目、轮次 ID、说话人、修订号追加变化，删除场次级联清理 |
| memories、vector_jobs | 增加保存时间、人工修改标记、证据摘要。触发器将增改删与索引任务一起提交，按 ID 幂等处理，启用向量检索时增量同步 |
| steps | 增加父步骤和脱敏上下文、计量信息 |

### 记忆与向量索引

[召回实现](../backend/app/recall.py)默认使用本地关键词。启用语义检索时，Chroma 的集合名由 `memory-v1-` 与嵌入模型名的 SHA-256 前 16 位十六进制摘要组成。使用本地 PersistentClient，禁用隐式嵌入函数。向量键为记忆 ID，元数据包含 owner 和 revision。

记忆变更通过 SQLite 触发器在同一事务写入 vector_jobs。清理失败会留下待办。下次语义查询先清理失效向量，再按每批 16 条补建缺失或过期的索引。以用户限定检索，最多取 14 条候选，按版本过滤和重排，最终最多使用 5 条。暂停和遗忘在 SQLite 立即生效，检索不依赖旧向量是否已物理清除。

### M0 兼容表

| 表 | 字段与关系 | 完整性与查询 |
| --- | --- | --- |
| users | id、created_at | 本地原型使用固定用户，首次保存创建。没有密码或正式会话 |
| interviews | id、owner_id、kind、title、request_id、created_at | kind 取 review 或 practice。按用户和时间倒序索引，同一用户的请求编号唯一 |
| questions | id、interview_id、position、prompt、answer、revision | 场次和顺序唯一。M0 每场只写第一题，修订从 1 开始 |
| observations | id、question_id、revision、policy_version、finding、suggestion、evidence、trace_id | 题目、原文版本、规则版本唯一。原文节选限前 100 个字符，32 位十六进制 Trace ID 指向首次生成 |

当前删除从 interviews 级联到问题和观察。M0 仅有一个生效规则版本。引入多个评分版本时必须增加 active_observation_id 或生效视图，升级列表查询后才能并行存储多套输出。M0 重练是新记录，不推断两场的能力变化。

## 3. 后续逻辑模型

下图含规划表，不能当作已执行的迁移。关系中的所有权校验贯穿索引、异步写入和恢复。

```mermaid
erDiagram
    users ||--o{ applications : owns
    users ||--o{ documents : owns
    documents ||--|{ document_versions : versions
    document_versions ||--o{ applications : resume
    document_versions ||--o{ chunks : contains
    users ||--o{ interviews : owns
    applications o|--o{ interviews : groups
    interviews ||--o{ transcript_versions : revises
    transcript_versions ||--o{ segments : contains
    interviews ||--o{ questions : asks
    questions ||--o{ observations : assesses
    observations ||--o{ evidence_links : cites
    segments ||--o{ evidence_links : backs
    observations ||--o{ skill_events : supports
    skill_events ||--o{ review_tasks : schedules
    policy_versions ||--o{ runs : configures
    runs ||--o{ jobs : dispatches
    runs ||--o{ feedback : receives
    chunks ||--o{ index_outbox : syncs
```

| 阶段与表 | 核心字段 | 关键约束和索引 |
| --- | --- | --- |
| M1 sessions | user_id、token_digest、expires_at、revoked_at | 仅存会话摘要，过期或撤销即失效。用户 ID 与用户表绑定 |
| M1 applications | owner_id、company、position、team、jd_version_id、resume_version_id、stage、scheduled_at | 简历与 JD 指向具体 document_versions，按 owner、stage、时间查待面试 |
| M1 documents / document_versions | owner_id、kind、current_revision、visibility / document_id、revision、body、object_key、mime、size、source_url、published_at、deleted_at | 原文修订只增。种类包括音频、简历、JD、笔记、面经，文档与修订唯一 |
| M1 transcript_versions / segments | interview_id、revision、audio_version_id、status / version_id、seq、role、start_ms、end_ms、body、edited | 每版 seq 唯一，开始不晚于结束。无音频可为空，角色未知不可评分 |
| M1 questions 扩展 / evidence_links | parent_id、retry_of、assistance、source_type、active_observation_id / observation_id、segment_id、role、offsets | 主问和补答可关联多个片段，引用必须同一用户和场次，重复链接唯一 |
| M1 runs / jobs | owner_id、interview_id、trace_id、policy_version、status、usage / run_id、step、input_version、dedup_key、attempt、lease_until、available_at、traceparent | 任务去重键唯一，按状态和下次运行时间索引。过期租约可回收，提交须校验租约持有人和输入版本 |
| M1 feedback | run_id、observation_id、category、revision_id、created_at | 反馈关联原始推断和纠正版本，敏感文本不进遥测 |
| M2 chunks / index_outbox | version_id、ordinal、scope、text、state / chunk_id、operation、index_version、sequence、state、retry_at | 每修订和片序唯一。删除保留最小任务键至索引清理成功，旧序号不得覆盖新版 |
| M2 checkpoints | owner_id、thread_id、revision、stage、state、expires_at | 用户与线程内递增修订，存 ID 和最少恢复状态。恢复前重新授权 |
| M2 facts | owner_id、subject、value、source_version_id、confirmed_at、invalidated_at | 仅确认过且有效的事实可用于履历。模型建议不可入表 |
| M3 skill_events / review_tasks | observation_id、skill_key、assistance、outcome、valid / event_id、due_at、status、attempt_id | 同一次作答按技能仅一个生效事件。按所有者与到期时间查计划，统计可重算 |
| M3 policy_versions / experiments | version、bundle_digest、status、parent_version / dataset_version、baseline、candidate、metrics、approval、released_at | 策略内容不可原地改写，审批与发布可审计，影子观察不进入正式能力表 |

## 4. 写入和检索的一致性

1. M0 在单进程锁内检查请求编号和内容，命中则重放，冲突返回 409。未命中时在写事务外执行本地规则或用户选择的模型，再以 BEGIN IMMEDIATE 原子写入。网络超时或调用后进程崩溃仍可能重复扣费。多进程与正式付费任务上线前需要持久化请求、租约与上游状态。
2. 当前场次以请求 UUID 和内容摘要去重，动作校验 revision。业务快照与消息修订在短事务中保存。外部调用不会因本地事务回滚而撤销费用。

### 后续音频、知识文档与队列的一致性目标

1. 后续录音修订、旧观察失效、复习任务撤销与索引待办在同一短事务提交。消费者按租约取一批，事务外生成向量，回写前重查有效版本，失败保留待办。重复 upsert 不增加条目。删除先撤销可见性，异步清理失败可重试。
2. Chroma 按 embedding 版本、维度、预处理版本分集合，同一进程使用 PersistentClient，禁用隐式模型。向量键由文档修订 ID 和块序号组成，元数据限 owner_id、scope、revision 和 chunk_id。先按所有者和作用域筛选，再回查 SQLite 权限、版本和可见性。任何一步无法确认即排除。
3. 关键词和语义召回各取有限候选，按排名融合并按来源段去重。中文短词优先精确匹配。无向量、超时和重建期间保留关键词路径。换模型时并建新集合，校验覆盖后切换，旧集合按保留期清理。
4. 每次模型生成均保存可复现的版本清单和证据引用。删除用户资料后旧检查点不能恢复内容，历史评测中涉及该用户的副本纳入清理队列。

## 5. 迁移、容量与恢复

- 启动前向执行连续编号 SQL，以 SQLite user_version 标记版本，单脚本原子提交，拒绝比应用更新的库。已发布脚本不可修改。迁移前用 SQLite backup API 快照，演练恢复后再升级。初版回退使用匹配版本的快照和构建。
- WAL 与外键启用，连接忙等待 5 秒。事务内不做网络和音频操作。单机单写者，重任务并发为 1。后续计划将当前全量列表改成只返回摘要的游标分页，时间与 ID 构成稳定游标，详情单查。
- 恢复时停写、核对快照和私有对象清单，在隔离目录执行 integrity_check、foreign_key_check，重放删除标记后重建索引。抽查音频、证据、跨用户隔离与查询结果后切换。保留原目录直到验证完成。
- 备份需加密、限制读取并置于独立故障域。上线前确认频率与保留期，监测系统盘、WAL、临时上传和索引增长，低空间时暂停新上传，不能自动删用户资料。
