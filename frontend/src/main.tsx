import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ClipboardList,
  CodeXml,
  Database,
  FileText,
  Headphones,
  LayoutDashboard,
  Layers3,
  MessageCircle,
  Mic,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  api,
  filterItems,
  randomId,
  traceparent,
  type Draft,
  type Review,
} from "./api";
import { topics, type Topic } from "./topics";
import "./style.css";

const nav = [
  ["工作台", LayoutDashboard],
  ["面试复盘", ClipboardList],
  ["模拟面试", Headphones],
  ["练习题库", BookOpen],
] as const;
const icons = [Layers3, CodeXml, MessageCircle, Database, Mic];
const empty: Draft = { kind: "review", title: "", prompt: "", answer: "" };
const examples = [
  {
    title: "后端开发 · 技术一面",
    prompt: topics[1].prompt,
    answer: "我一般会在更新数据库后直接删除缓存。",
    suggestion:
      "补充删除失败后的动作，例如记录失败事件、有限次重试，以及如何发现持续失败。",
  },
  {
    title: "AI 应用工程师 · 项目面",
    prompt: topics[0].prompt,
    answer: "我修改了检索策略，感觉效果好了很多。",
    suggestion: "解释你如何固定测试集和对比条件，再给出实际测量过的数据。",
  },
  {
    title: "产品经理 · 综合面",
    prompt: topics[2].prompt,
    answer: "我们开了会，然后大家同意了我的方案。",
    suggestion: "讲清争议点、各方顾虑，以及你做了什么帮助团队作出决定。",
  },
].map((r, i): Review => ({
  ...r,
  kind: "review",
  id: "sample" + i,
  evidence: r.answer,
  created_at: "",
  trace_id: "",
  policy_version: "",
  finding: "这段示例回答还有可以展开的地方。",
}));

export function App() {
  const [cap, setCap] = useState({
    chat_configured: false,
    search_configured: false,
  });
  const [ranking, setRanking] = useState<{
    query: string;
    items?: Topic[];
    failed?: boolean;
  }>();
  const request = useRef(0);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [detail, setDetail] = useState<Review>();
  const [draft, setDraft] = useState<Draft>(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useRef("");
  const topic = topics[index];
  const practices = rows.filter((r) => r.kind === "practice");
  const records = page === 2 ? practices : rows;
  const showSamples = page === 0 && !rows.length && !loading && !unavailable;
  const visible = filterItems(showSamples ? examples : records, query).slice(
    0,
    page === 0 ? 4 : undefined,
  );
  const result = ranking?.query === query && page === 3 ? ranking : undefined;
  const filteredTopics = result?.items ?? filterItems(topics, query);
  async function rank() {
    const id = ++request.current;
    setRanking({ query });
    try {
      const response = await fetch("/api/topics/search", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          traceparent: traceparent(),
        },
        body: JSON.stringify({ query, documents: topics.map((t) => t.prompt) }),
      });
      if (!response.ok) throw new Error();
      const indices: number[] = await response.json();
      if (id === request.current)
        setRanking({ query, items: indices.map((i) => topics[i]) });
    } catch {
      if (id === request.current) setRanking({ query, failed: true });
    }
  }
  async function load() {
    setLoading(true);
    try {
      setRows(await api());
      setUnavailable(false);
    } catch {
      setUnavailable(true);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    void fetch("/api/health")
      .then((r) => r.json())
      .then(setCap)
      .catch(() => {});
  }, []);
  function go(n: number) {
    request.current++;
    setRanking(undefined);
    setPage(n);
    setQuery("");
    window.scrollTo(0, 0);
  }
  function open(item?: Review, exercise?: Pick<Topic, "title" | "prompt">) {
    setError("");
    setConfirming(false);
    setDetail(item);
    setDraft(
      exercise
        ? {
            ...empty,
            kind: "practice",
            title: exercise.title,
            prompt: exercise.prompt,
          }
        : empty,
    );
    key.current = randomId();
    dialog.current?.showModal();
    dialog.current?.scrollTo(0, 0);
  }
  function change(field: keyof Draft, value: string | boolean) {
    key.current = randomId();
    setDraft({ ...draft, [field]: value });
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (![draft.title, draft.prompt, draft.answer].every((x) => x.trim())) {
      setError("请填写标题、问题和回答。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const row = await api("POST", {
        ...draft,
        request_id: key.current,
      });
      setRows((old) => [row, ...old.filter((x) => x.id !== row.id)]);
      setDetail(row);
      setQuery("");
      dialog.current?.scrollTo(0, 0);
      if (unavailable) void load();
    } catch (e) {
      setError(
        e instanceof Error && e.message.includes("追踪")
          ? e.message
          : "保存失败，请检查本地服务后重试。",
      );
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!detail || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("DELETE", undefined, detail.id);
      setRows((old) => old.filter((x) => x.id !== detail.id));
      dialog.current?.close();
    } catch {
      setError("删除失败，请刷新后重试。");
    } finally {
      setBusy(false);
    }
  }
  const isPractice = draft.kind === "practice";
  return (
    <>
      <aside>
        <div className="brand">
          <span>
            <AudioLines size={25} strokeWidth={2.5} />
          </span>
          回声<span className="eng">Echo</span>
        </div>
        <nav>
          {nav.map(([name, Icon], i) => (
            <button
              key={name}
              aria-current={page === i ? "page" : undefined}
              onClick={() => go(i)}
            >
              <Icon size={19} />
              {name}
            </button>
          ))}
        </nav>
        <div className="local">
          <ShieldCheck size={19} />
          <div>
            本地工作区<small>记录保存在本机</small>
          </div>
        </div>
      </aside>
      <main>
        <header>
          <h1>{nav[page][0]}</h1>
          <div className="actions">
            {page !== 0 && (
              <label className="search">
                <Search size={17} />
                <input
                  type="search"
                  aria-label="搜索"
                  placeholder="搜索标题或问题"
                  value={query}
                  maxLength={150}
                  onChange={(e) => {
                    request.current++;
                    setRanking(undefined);
                    setQuery(e.target.value);
                  }}
                />
              </label>
            )}
            <button className="primary" onClick={() => open()}>
              <Plus size={18} />
              新建复盘
            </button>
          </div>
        </header>
        {unavailable && (
          <div className="error" role="alert">
            <CircleAlert size={17} />
            无法读取记录，请启动本地 API。<button onClick={load}>重试</button>
          </div>
        )}
        {(page === 0 || page === 2) && (
          <section className="hero">
            <div className="tag">
              <Sparkles size={16} />
              {page === 0 ? "今日一练" : "单题模拟"}
              <span>·</span>
              {topic.title}
            </div>
            <h2>{topic.prompt}</h2>
            <p>{topic.hint}</p>
            <div className="heroActions">
              <button
                className="primary"
                onClick={() => open(undefined, topic)}
              >
                开始练习
                <ArrowRight size={17} />
              </button>
              <button
                className="swap"
                onClick={() => setIndex((index + 1) % topics.length)}
              >
                <RefreshCw size={15} />
                换一题
              </button>
            </div>
          </section>
        )}
        <div className={page === 0 ? "columns" : ""}>
          {page !== 3 && (
            <section className="panel">
              <div className="sectionHead">
                <h2>
                  {page === 0
                    ? "最近复盘"
                    : page === 1
                      ? "全部记录"
                      : "练习记录"}
                </h2>
                {page === 0 ? (
                  <button onClick={() => go(1)}>
                    查看全部
                    <ChevronRight size={15} />
                  </button>
                ) : (
                  <small>{visible.length} 条</small>
                )}
              </div>
              {loading ? (
                <p className="empty">正在读取…</p>
              ) : visible.length === 0 ? (
                <div className="empty">
                  <FileText />
                  <p>
                    {query
                      ? "没有匹配的记录"
                      : unavailable
                        ? "本地服务未连接"
                        : page === 2
                          ? "完成一次练习后，回答会保存在这里。"
                          : "还没有复盘，先记录一道面试问答。"}
                  </p>
                </div>
              ) : (
                visible.map((item, i) => {
                  const Icon =
                    item.kind === "practice"
                      ? Headphones
                      : [CodeXml, Layers3, MessageCircle][i % 3];
                  return (
                    <button
                      className="row"
                      key={item.id}
                      onClick={() => open(item)}
                    >
                      <span className={"icon color" + (i % 3)}>
                        <Icon size={21} />
                      </span>
                      <span className="copy">
                        <strong>{item.title}</strong>
                        <small>{item.prompt}</small>
                      </span>
                      {item.created_at ? (
                        <time>
                          {new Date(item.created_at).toLocaleDateString(
                            "zh-CN",
                            { month: "numeric", day: "numeric" },
                          )}
                        </time>
                      ) : (
                        <span className="badge">示例</span>
                      )}
                      <ChevronRight className="chev" size={17} />
                    </button>
                  );
                })
              )}
            </section>
          )}
          {(page === 0 || page === 3) && (
            <section className="panel">
              <div className="sectionHead">
                <h2>{page === 0 ? "专项练习" : "全部题目"}</h2>
                {page === 0 ? (
                  <button onClick={() => go(3)}>
                    进入题库
                    <ChevronRight size={15} />
                  </button>
                ) : (
                  <small>{filteredTopics.length} 道</small>
                )}
              </div>
              {page === 3 && cap.search_configured && query.trim() && (
                <div className="smart">
                  <small>
                    {result?.failed
                      ? "检索未完成，当前显示关键词结果。"
                      : result?.items
                        ? "已按语义相关度排序，最多显示五道题。"
                        : "语义检索会将搜索词和内置题目发送给硅基流动。"}
                  </small>
                  {result?.items ? (
                    <button onClick={() => setRanking(undefined)}>
                      恢复关键词
                    </button>
                  ) : (
                    <button
                      onClick={rank}
                      disabled={!!result && !result.failed}
                    >
                      {result && !result.failed ? "检索中…" : "语义检索"}
                    </button>
                  )}
                </div>
              )}
              {filteredTopics.slice(0, page === 0 ? 4 : undefined).map((t) => {
                const i = topics.indexOf(t),
                  Icon = icons[i % 5];
                return (
                  <button
                    className="row exercise"
                    key={i}
                    onClick={() => open(undefined, t)}
                  >
                    <span className={"icon color" + ((i + 1) % 4)}>
                      <Icon size={18} />
                    </span>
                    <span className="copy">
                      <strong>{t.title}</strong>
                      {page === 3 && <small>{t.prompt}</small>}
                    </span>
                    <ArrowRight size={17} />
                  </button>
                );
              })}
              {!filteredTopics.length && (
                <p className="empty">没有匹配的题目</p>
              )}
            </section>
          )}
        </div>
        <footer>
          <span /> 默认使用本地表达规则
          {cap.chat_configured ? " · 可按次选择 AI 复盘" : ""}
        </footer>
      </main>
      <dialog
        ref={dialog}
        aria-labelledby="modal-title"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <div className="sectionHead">
          <h2 id="modal-title">
            {detail ? "复盘详情" : isPractice ? "单题练习" : "新建复盘"}
          </h2>
          <button
            aria-label="关闭"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        {detail ? (
          <article>
            <small>
              {detail.trace_id
                ? detail.policy_version.startsWith("ai-")
                  ? "已保存在本机 · AI 复盘"
                  : "已保存在本机 · 规则演示"
                : "示例记录 · 未写入个人数据"}
            </small>
            <h3>{detail.title}</h3>
            <p>{detail.prompt}</p>
            <h4>我的回答</h4>
            <p>{detail.answer}</p>
            <div className="advice">
              <h4>
                <CircleCheck size={16} />
                表达提示
              </h4>
              <p>{detail.finding}</p>
              <blockquote>原文节选「{detail.evidence}」</blockquote>
              <p>{detail.suggestion}</p>
            </div>
            {detail.trace_id && (
              <details>
                <summary>追踪信息</summary>Trace ID · {detail.trace_id}
                <br />
                策略 · {detail.policy_version}
              </details>
            )}
            <div className="bottom">
              {detail.trace_id &&
                (confirming ? (
                  <button disabled={busy} className="danger" onClick={remove}>
                    确认永久删除
                  </button>
                ) : (
                  <button
                    className="danger"
                    onClick={() => setConfirming(true)}
                  >
                    <Trash2 size={15} />
                    删除
                  </button>
                ))}
              <button
                disabled={busy}
                className="primary"
                onClick={() => open(undefined, detail)}
              >
                重新练习
                <ArrowRight size={16} />
              </button>
            </div>
          </article>
        ) : (
          <form onSubmit={save}>
            {isPractice ? (
              <>
                <small>{draft.title}</small>
                <h3>{draft.prompt}</h3>
              </>
            ) : (
              <>
                <label>
                  面试标题
                  <input
                    required
                    maxLength={80}
                    placeholder="例如 后端开发 · 一面"
                    value={draft.title}
                    onChange={(e) => change("title", e.target.value)}
                  />
                </label>
                <label>
                  面试官的问题
                  <textarea
                    rows={2}
                    required
                    maxLength={500}
                    placeholder="写下一道想复盘的问题"
                    value={draft.prompt}
                    onChange={(e) => change("prompt", e.target.value)}
                  />
                </label>
              </>
            )}
            <label>
              我的回答
              <textarea
                required
                maxLength={5000}
                rows={5}
                placeholder="输入或粘贴你的原回答…"
                value={draft.answer}
                onChange={(e) => change("answer", e.target.value)}
              />
            </label>
            {cap.chat_configured ? (
              <label className="consent">
                <input
                  type="checkbox"
                  checked={draft.use_ai ?? false}
                  onChange={(e) => change("use_ai", e.target.checked)}
                />
                使用 AI 复盘，将本题问题和回答发送到配置的模型服务
              </label>
            ) : (
              <small>仅保存到本地，使用离线规则提供表达提示。</small>
            )}
            <div className="bottom">
              <button disabled={busy} className="primary">
                {busy ? "保存中…" : "保存并查看复盘"}
              </button>
            </div>
          </form>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </dialog>
    </>
  );
}
