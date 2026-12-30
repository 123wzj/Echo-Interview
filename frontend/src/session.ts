import { traceparent } from "./api";

export type Question = {
  question_id?: string;
  turns?: {
    id: string;
    prompt: string;
    answer: string;
    at?: string;
    answered_at?: string;
  }[];
  generator?: string;
  prompt: string;
  answer?: string;
  follow?: string;
  line?: number;
  note?: string;
  uncertain?: boolean;
  source?: string;
  reason?: string;
  reference?: string;
  probe?: string;
  url?: string;
  grade?: string;
  finding?: string;
  suggestion?: string;
  method?: string;
  quote?: string;
  seen?: boolean;
  starred?: boolean;
  weak?: boolean;
  skipped?: boolean;
  answered?: boolean;
  origin?: string;
};
export type Session = {
  id: string;
  revision: number;
  trace_ids: string[];
  errors: number;
  duration: number;
  follow_count: number;
  created_at: string;
  title: string;
  kind: "review" | "mock" | "practice";
  company: string;
  role: string;
  round: string;
  status: string;
  result: string;
  items: Question[];
  text: string;
  resume: string;
  jd: string;
  projects: string[];
  count: number;
  difficulty: string;
  focus: string;
  query: string;
  search_error?: string;
  selected: number[];
  sources: {
    id?: string;
    url: string;
    title: string;
    text: string;
    date: string;
  }[];
  warning: string;
  summary?: string;
  ai: boolean;
  report_version?: number;
  generation?: string;
  auto_memory?: boolean;
  context?: {
    revision: number;
    recent: number;
    rounds: number;
    summary: { no: number; question: string; answer: string }[];
  };
};
export type Step = {
  parent_seq?: number;
  detail?: {
    policy?: string;
    stage?: string;
    model?: string;
    role?: string;
    version?: number;
    budget?: number;
    context?: Record<string, number>;
    skills?: string[];
    tools?: string[];
    calls?: {
      model: string;
      input: number | null;
      output: number | null;
      total: number | null;
      cost: number | null;
      estimated_input: number;
    }[];
  };
  seq: number;
  run_id: string;
  trace_id: string;
  span_id: string;
  name: string;
  question_no: number | null;
  started: string;
  duration_ms: number | null;
  status: string;
  tool: string;
  summary: string;
  tokens: number | null;
};
export type Cap = {
  chat_configured: boolean;
  tavily_configured: boolean;
  search_configured: boolean;
};
export type Create = (data: Record<string, unknown>) => Promise<void>;
export type Action = (
  op: string,
  params?: Record<string, unknown>,
) => Promise<Session | undefined>;
export type Screen = {
  cap: Cap;
  create: Create;
  busy: boolean;
  list: Session[];
};
export function go(hash: string) {
  window.location.hash = hash;
}
export const done = (s: Session) => ["已完成", "部分失败"].includes(s.status);
export const typeName = (s: Session) =>
  ({ review: "真实面试", mock: "岗位模拟", practice: "专项练习" })[s.kind];
export const edit = (q: Question) => ({
  question_id: q.question_id,
  prompt: q.prompt,
  answer: q.answer ?? "",
  follow: q.turns?.length ? "" : (q.follow ?? ""),
  replies: Object.fromEntries((q.turns || []).map((t) => [t.id, t.answer])),
  seen: q.seen,
  source: q.source,
  uncertain: q.uncertain,
  skipped: q.skipped,
  line: q.line,
  note: q.note,
});
export const copyQ = (q: Question, origin: string) => ({
  prompt: q.prompt,
  source: q.source,
  answer: "",
  skipped: false,
  uncertain: false,
  reference:
    q.reference ||
    q.suggestion ||
    "从问题背景、关键原理与适用边界组织回答，并给出验证方法。",
  probe: q.probe,
  origin,
});
export async function request<T>(
  path: string,
  body?: unknown,
  method?: string,
): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch("/api/" + path, {
    method: method ?? (body ? "POST" : "GET"),
    headers: {
      traceparent: traceparent(),
      ...(form ? {} : { "Content-Type": "application/json" }),
    },
    body: form ? body : body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(
      typeof error.detail === "string"
        ? error.detail
        : "请求失败，请检查本地服务。",
    );
  }
  return res.json();
}
export function download(
  s: Pick<Session, "title" | "items" | "summary">,
  answers: boolean,
) {
  const text = [
    "# " + s.title,
    s.summary || "",
    ...s.items.map((q, i) =>
      [
        "## " + (i + 1) + ". " + q.prompt,
        (!answers || !q.turns?.length) && q.follow && "追问：" + q.follow,
        ...(answers
          ? [
              "我的回答：" + (q.answer || "未记录"),
              ...(q.turns || []).map(
                (t) =>
                  "追问：" + t.prompt + "\n补答：" + (t.answer || "未记录"),
              ),
              q.finding,
              q.suggestion,
              "参考回答：" + (q.reference || "暂无"),
            ]
          : []),
      ]
        .filter(Boolean)
        .join("\n\n"),
    ),
  ].join("\n\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: "text/markdown;charset=utf-8" }),
  );
  a.download = s.title + ".md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const demoText = `面试官：你的项目里如何保证缓存和数据库一致？
我：设置缓存过期时间就能保证用户立刻读到新值。
追问：缓存删除失败怎么发现？
补答：服务记录了失败日志。
面试官：如何验证接口性能优化有效？
我：在相同并发下，我对比了改造前后的平均延迟，下降了 20%。
面试官：你在检索服务里负责哪一块？
我：我负责检索 API 和线上监控。
面试官：如何处理异步任务的重复投递？
面试结果：待定`;
export const demoResume = `## 项目经历
### 智能问答平台
负责 RAG 检索服务，用向量检索与关键词召回结合，优化了首包延迟。
### 订单履约系统
使用 Redis 缓存订单，设计消息队列的幂等消费与失败重试。`;
export const demoJD =
  "负责 Python 后端服务开发与性能优化\n熟悉缓存一致性和异步任务调度\n有智能问答应用落地经验";
