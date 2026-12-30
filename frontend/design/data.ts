export type Topic = {
  title: string;
  answer?: string;
  follow?: string;
  tag?: string;
};
export type Round = { label: string; topics: Topic[] };
export type Story = {
  company: string;
  role: string;
  rounds: Round[];
  source: string;
};
export const example = `## 技术一面
1. 讲一下你负责的检索链路。
追问：如何验证召回质量？
2. 消息重复投递怎么处理？
## 技术二面
问：订单服务的容量怎么估算？
问：怎么做跨机房容灾？
## 综合面
1. 产品和技术意见不一致时你会怎么做？`;
export function parse(text: string) {
  const rounds: Round[] = [];
  let current: Round | undefined;
  for (const line of text.split(/\r?\n/)) {
    const s = line
      .replace(/^[\s#>•*-]+/, "")
      .replaceAll("**", "")
      .trim();
    if (!s || s.startsWith("【")) continue;
    const heading = s.match(
      /^(?:第?[一二三四五六七八九十0-9]+轮\s*[:：、.-]?\s*)?(?:(?:技术|业务|综合|HR|主管|总监|交叉)?第?[一二三四五六七八九十0-9]*面(?:试)?|终面|HR|初面|复试|初试)(?:$|[（(\s:：])/i,
    );
    if (heading && s.length < 35) {
      current = { label: s.replace(/[：:]$/, ""), topics: [] };
      rounds.push(current);
      continue;
    }
    if (!current) {
      current = { label: "待确认轮次", topics: [] };
      rounds.push(current);
    }
    const last = current.topics.at(-1);
    if (/^(追问|补充问题)[：:]/.test(s) && last) {
      last.follow = [last.follow, s.replace(/^[^：:]+[：:]/, "")]
        .filter(Boolean)
        .join(" / ");
      continue;
    }
    if (/^(答|回答|参考答案|A\d*)[：:]/i.test(s)) continue;
    current.topics.push({
      title: s.replace(/^(?:问|问题\d*|Q?\d+)\s*[：:、.)）]\s*/i, ""),
    });
  }
  return rounds;
}
export const bank: Story[] = [
  {
    company: "云杉科技",
    role: "后端研发工程师",
    source: "个人上传 · 云杉面经.md",
    rounds: [
      {
        label: "技术一面",
        topics: [
          {
            tag: "Redis",
            title: "更新数据库后删除缓存失败，如何保证最终一致性？",
            follow: "如果重试耗尽，怎样发现和修复长期不一致的数据？",
            answer:
              "我会把缓存失效事件和业务更新写进同一个数据库事务。比如订单状态从待支付变成已支付，事务提交后由后台任务读取事件、删除对应缓存，成功后才标记完成。删除失败就按退避策略重试，超过上限后告警并进入补偿队列。缓存过期时间可以降低漏删的影响，但不能保证立即一致。如果支付结果页要求读到最新状态，我会让这条查询直接读主库。",
          },
          {
            tag: "项目深挖",
            title: "结合你的检索项目，怎么证明混合召回优于单路召回？",
            answer:
              "我会用同一批带相关性标注的查询，分别运行关键词检索、向量检索和混合召回。固定检索条数和重排策略，先比较 Recall@K，再检查重排后前几条结果的相关性。比如产品型号通常适合关键词匹配，语义改写更依赖向量，所以还要按查询类型分组。最后用端到端回答准确率、延迟和成本判断新增一路召回是否值得。",
          },
          {
            tag: "消息队列",
            title: "消费成功后进程崩溃，消息重复投递会发生什么？",
            answer:
              "如果进程在业务提交后、消息确认前崩溃，消息可能被再次投递。我会用业务事件 ID 做唯一键，在同一个本地事务中写消费记录和订单变更，事务提交后再确认消息。重投时若查到这条事件已经完成，就直接确认而不再扣款。涉及第三方支付时还需要对方支持幂等键，同时用对账任务处理结果未知的订单。",
          },
          {
            tag: "数据库",
            title: "联合索引的字段顺序如何影响查询性能？",
            answer:
              "联合索引按字段顺序逐级排序。我会先看高频查询的过滤和排序条件，比如按租户、状态筛选，再按创建时间取最近的订单，就可以考虑把两个等值条件排在前面、时间放在后面。若经常跳过状态只查时间，这个索引就未必合适。我会用真实数据分布和执行计划核对扫描行数、回表成本和排序开销。",
          },
        ],
      },
      {
        label: "技术二面",
        topics: [
          {
            title: "如何做跨机房订单服务的容灾演练？",
            tag: "系统设计",
            answer:
              "我会先约定可接受的恢复时间和数据丢失范围，再选择一小部分可回滚的流量做切换。切换前确认复制进度和备用机房容量，切换时隔离旧写入端，避免双写。恢复后用订单流水对账，检查遗漏和重复写入，再逐步恢复流量，记录真实恢复时间。",
          },
          {
            title: "如何判断检索服务的瓶颈在网络还是计算？",
            tag: "性能分析",
            answer:
              "我会用同一请求的链路追踪拆开排队、网络往返和服务内部耗时，再结合 CPU、连接池和重传率检查。如果客户端耗时上升而服务端处理时间稳定，我会优先排查建连和网络。如果计算阶段变长，就用采样分析定位热点，并在固定流量下验证优化。",
          },
        ],
      },
      {
        label: "综合面",
        topics: [
          {
            title: "上线前发现方案风险，你如何与产品经理协调？",
            tag: "协作",
            answer:
              "我会先把风险换成用户能感知的影响，再给出两种可执行的选择。例如支付回调出现重复处理时，可以先关闭受影响的入口，或者把发布范围缩到内部用户。随后和产品经理明确可以接受的影响范围、停止条件和负责人。修复后我会用重放测试证明重复请求不会重复扣款，再决定是否扩大流量。",
          },
        ],
      },
    ],
  },
  {
    company: "海岸智能",
    role: "AI 应用工程师",
    source: "个人上传 · 海岸一二面.txt",
    rounds: parse(
      "技术一面\n如何评估 RAG 的召回效果？\n向量索引如何增量更新？\n技术二面\n模型调用超时如何恢复？",
    ),
  },
  {
    company: "星野网络",
    role: "平台开发工程师",
    source: "个人上传 · 星野.md",
    rounds: parse(
      "技术一面\n怎么排查连接池耗尽？\n综合面\n如何和其他团队确定服务边界？",
    ),
  },
];
export const sampleMemory = [
  {
    kind: "项目事实",
    scope: "智能问答平台",
    text: "只负责检索和重排模块，未参与模型训练。",
    evidence: "简历 v3 · 项目经历第 2 段",
    quote: "负责检索与重排服务，模型训练由算法组负责。",
    pending: false,
  },
  {
    kind: "能力观察",
    scope: "缓存一致性",
    text: "回答提到了 TTL，尚未说明删除失败后的补偿。",
    evidence: "云杉科技 · 技术一面 · 第 1 题",
    quote: "我会先设置过期时间，避免缓存一直不更新。",
    pending: true,
  },
  {
    kind: "面试偏好",
    scope: "全部模拟",
    text: "先独立作答，结束后统一看反馈。",
    evidence: "个人设置 · 手动添加",
    quote: "答题过程中先不要给提示。",
    pending: false,
  },
];
export type Memory = (typeof sampleMemory)[number];
export const stages = [
  ["准备题单", "现场追问", "交卷交接"],
  ["整理问答", "逐题复盘", "整场报告"],
];
export type Tool = {
  kind: "MCP" | "Skill";
  name: string;
  detail: string;
  spec: string;
  paths: string[];
};
export const tools: Tool[] = [
  {
    kind: "MCP",
    name: "公开资料检索",
    detail: "web.search · 只读",
    spec: "示例接口，仅允许公开关键词",
    paths: ["准备题单", "逐题复盘"],
  },
  {
    kind: "MCP",
    name: "技术文档查询",
    detail: "docs.lookup · 只读",
    spec: "示例接口，仅查询公开技术文档",
    paths: ["逐题复盘"],
  },
  {
    kind: "Skill",
    name: "简历项目深挖",
    detail: "project-interview · v2",
    spec: "只根据已确认的项目片段，围绕职责、机制和验证方式追问。",
    paths: ["准备题单", "现场追问"],
  },
  {
    kind: "Skill",
    name: "按证据纠错",
    detail: "grounded-review · v1",
    spec: "定位候选人原答并给出反例，将建议与原话分开。",
    paths: ["逐题复盘"],
  },
  {
    kind: "Skill",
    name: "综合面访谈",
    detail: "behavioral · v1",
    spec: "围绕情境、目标、具体行动和结果提问。",
    paths: [],
  },
];
