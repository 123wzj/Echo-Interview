import { useState, useEffect } from "react";
import { ArrowRight, Activity, Download } from "lucide-react";
import {
  go,
  request,
  copyQ,
  download,
  type Screen,
  type Session,
  type Step,
  type Question,
} from "./session";
import { typeName } from "./session";
import {
  NotebookPen,
  MessagesSquare,
  Layers,
  ChevronRight,
} from "lucide-react";
import { topics } from "./topics";
import { Experiences, useBank } from "./experience";
import { Answer } from "./room";

export function Records({
  list,
  trace = false,
}: {
  list: Session[];
  trace?: boolean;
}) {
  return (
    <>
      {list.map((s) => {
        const Icon =
          s.kind === "review"
            ? NotebookPen
            : s.kind === "mock"
              ? MessagesSquare
              : Layers;
        return (
          <div className="record" key={s.id}>
            <button
              className="row"
              onClick={() => go((trace ? "trace/" : "room/") + s.id)}
            >
              <span
                className={
                  "icon color" +
                  (s.kind === "review" ? 0 : s.kind === "mock" ? 1 : 2)
                }
              >
                <Icon size={20} />
              </span>
              <span className="copy">
                <strong>{s.title}</strong>
                <small>
                  {typeName(s)} · {s.created_at.slice(0, 10)} · {s.items.length}{" "}
                  题
                  {s.kind === "review"
                    ? " · " + s.follow_count + " 条追问"
                    : " · 已答 " + s.items.filter((q) => q.answered).length}
                  {trace ? " · " + s.duration + " ms · 异常 " + s.errors : ""}
                </small>
              </span>
              <span className="badge">{s.status}</span>
              {trace && <ChevronRight size={15} />}
            </button>
            {!trace && (
              <button
                title="查看链路"
                aria-label="查看链路"
                onClick={() => go("trace/" + s.id)}
              >
                <Activity size={16} />
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}

type Entry = {
  q: Question;
  sid: string;
  index: number;
  label: string;
  key: string;
};
const builtin: Entry[] = topics.map((t, index) => ({
  q: { prompt: t.prompt, reference: t.hint, source: t.title },
  sid: "",
  label: "内置题 · " + t.title,
  index,
  key: "builtin-" + index,
}));
export function Bank({
  list,
  create,
  busy,
  cap,
  initial,
}: Screen & { initial?: string }) {
  const [view, setView] = useState(initial || "all"),
    [query, setQuery] = useState(""),
    [selected, select] = useState<Entry[]>([]),
    [ranking, rank] = useState<number[]>(),
    [error, fail] = useState(""),
    [loading, wait] = useState(false);
  const library = useBank();
  const papers = list.filter((x) => x.items.length && x.status !== "待校对");
  const personal = papers.flatMap((s) =>
    s.items.map((q, index) => ({
      q,
      sid: s.id,
      index,
      key: s.id + "-" + index,
      label: s.title + " · 第 " + (index + 1) + " 题",
    })),
  );
  const fromBank = library.docs.flatMap((d) =>
    d.rows.map((r) => ({
      key: "bank/" + r.question,
      label: d.company + " · " + d.role + " · " + r.round,
      q: {
        prompt: r.prompt,
        source: r.round,
        reference: r.answer
          ? "面经原答（未经验证） · " + r.answer.slice(0, 3950)
          : undefined,
        probe: r.follow.slice(0, 800),
      } as Question,
      sid: "",
      index: 0,
    })),
  );
  const unique = new Map<string, Entry>();
  for (const x of [...fromBank, ...personal, ...builtin]) {
    const id = x.q.prompt
      .normalize("NFKC")
      .replace(/[\s?？。！，,.!：:]+/g, "")
      .toLowerCase();
    const existing = unique.get(id);
    if (!existing) unique.set(id, x);
    else
      unique.set(id, {
        ...existing,
        q: {
          ...existing.q,
          weak: existing.q.weak || x.q.weak,
          starred: existing.q.starred || x.q.starred,
        },
        label:
          existing.label.includes(x.label) || x.sid
            ? existing.label
            : existing.label + " / " + x.label,
      });
  }
  const key = query.trim().toLowerCase();
  const options = ranking
    ? ranking.map((i) => builtin[i])
    : [...unique.values()].filter(
        (x) =>
          (view === "all" ||
            (view === "weak" && x.q.weak) ||
            (view === "star" && x.q.starred)) &&
          [x.q.prompt, x.q.source, x.label]
            .join(" ")
            .toLowerCase()
            .includes(key),
      );
  async function process(action: string) {
    fail("");
    wait(true);
    try {
      if (action === "search") {
        rank(
          await request<number[]>("topics/search", {
            query,
            documents: topics.map((t) => t.prompt),
          }),
        );
        return;
      }
      const ids = Array.from(
        new Set(selected.map((x) => x.sid).filter(Boolean)),
      );
      const sessions = await Promise.all(
        ids.map((id) => request<Session>("sessions/" + id)),
      );
      const items = selected.map((x) => {
        const q = x.sid
          ? sessions.find((s) => s.id === x.sid)?.items[x.index]
          : x.q;
        if (!q || q.prompt !== x.q.prompt)
          throw new Error("来源题单已更新，请刷新后重选。");
        return copyQ(q, x.sid ? x.sid + "/" + (x.index + 1) : x.key);
      });
      if (action === "export") download({ title: "专项练习", items }, false);
      else
        await create({
          kind: "practice",
          title: "专项练习 · " + items.length + " 题",
          items,
        });
    } catch (e) {
      fail(String(e).replace("Error: ", ""));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <section className="card">
        <div className="tabs">
          {[
            ["experiences", "公司面经"],
            ["papers", "整套题单"],
            ["all", "全部题目"],
            ["weak", "待加强"],
            ["star", "收藏"],
          ].map(([id, label]) => (
            <button
              key={id}
              className={view === id ? "active" : ""}
              onClick={() => {
                setView(id);
                rank(undefined);
                setQuery("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {view !== "experiences" && (
          <>
            <input
              type="search"
              aria-label="搜索"
              maxLength={150}
              value={query}
              placeholder="搜索题目、来源或场次"
              onChange={(e) => {
                setQuery(e.target.value);
                rank(undefined);
              }}
            />
            {view === "all" && cap.search_configured && (
              <div className="smart">
                <small>语义检索会把搜索词和内置题面发给硅基流动。</small>
                <button
                  disabled={!key || loading}
                  onClick={() => void process("search")}
                >
                  语义检索
                </button>
              </div>
            )}
            {error && <p className="error">{error}</p>}
            {view === "papers" ? (
              <>
                <Records
                  list={papers.filter((s) =>
                    s.title.toLowerCase().includes(key),
                  )}
                />
                {!papers.length && (
                  <p className="empty">暂无题单，先导入面试或创建模拟。</p>
                )}
              </>
            ) : (
              <div className="spread">
                <small>共 {options.length} 道</small>
                <button
                  className="link"
                  onClick={() =>
                    select(
                      Array.from(
                        new Map(
                          [...selected, ...options].map((x) => [x.key, x]),
                        ).values(),
                      ).slice(0, 100),
                    )
                  }
                >
                  全选当前结果（最多 100 题）
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {library.error && <p className="error">{library.error}</p>}
      {view === "experiences" && (
        <Experiences
          docs={library.docs}
          refresh={library.refresh}
          create={create}
          busy={busy}
        />
      )}
      {view !== "experiences" && selected.length > 0 && (
        <div className="card spread sticky">
          <b>已选 {selected.length} 道</b>
          <div className="bar">
            <button onClick={() => select([])}>取消选择</button>
            <button disabled={loading} onClick={() => void process("export")}>
              导出题目
            </button>
            <button
              className="primary"
              disabled={loading || busy}
              onClick={() => void process("practice")}
            >
              组成新题单
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}
      {view !== "experiences" && view !== "papers" && (
        <section className="card">
          {!options.length && <p className="empty">暂无匹配的题目</p>}
          {options.map((x) => {
            const checked = selected.some((y) => y.key === x.key);
            return (
              <div className="entry" key={x.key}>
                <label className="opt">
                  <input
                    type="checkbox"
                    disabled={!checked && selected.length >= 100}
                    checked={checked}
                    onChange={() =>
                      select(
                        checked
                          ? selected.filter((y) => y.key !== x.key)
                          : [...selected, x],
                      )
                    }
                  />
                  <strong>{x.q.prompt}</strong>
                </label>
                {x.sid ? (
                  <button
                    className="link"
                    onClick={() => go("room/" + x.sid + "/" + (x.index + 1))}
                  >
                    {x.label} · 查看来源
                  </button>
                ) : (
                  <>
                    <small>{x.label}</small>
                    <Answer q={x.q} />
                  </>
                )}
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}
const abnormal = (x: Step) => ["失败", "降级", "无结果"].includes(x.status);
export function Trace({
  list,
  id,
  initial,
}: {
  list: Session[];
  id?: string;
  initial?: string;
}) {
  const [steps, set] = useState<Step[]>([]),
    [query, search] = useState(""),
    [only, filter] = useState(false),
    [num, choose] = useState(initial || ""),
    [error, fail] = useState(""),
    [reload, tick] = useState(0);
  const session = list.find((s) => s.id === id);
  useEffect(() => {
    if (!id) return;
    let valid = true;
    request<Step[]>("sessions/" + id + "/trace")
      .then((data) => {
        if (valid) {
          set(data);
          fail("");
        }
      })
      .catch(() => fail("链路读取失败，场次可能已删除。"));
    return () => {
      valid = false;
    };
  }, [id, reload]);
  const key = query.trim().toLowerCase();
  if (!id) {
    const rows = list.filter(
      (s) =>
        [
          s.title,
          s.company,
          s.role,
          s.status,
          s.created_at,
          s.id,
          ...s.trace_ids,
        ]
          .join(" ")
          .toLowerCase()
          .includes(key) &&
        (!only || s.errors > 0),
    );
    return (
      <section className="card">
        <input
          type="search"
          placeholder="搜索公司、岗位、日期、状态或 Trace ID"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <label className="opt">
          <input
            type="checkbox"
            checked={only}
            onChange={() => filter(!only)}
          />
          仅异常场次
        </label>
        <Records list={rows} trace />
        {!rows.length && <p className="empty">暂无匹配的会话链路</p>}
      </section>
    );
  }
  const groups = new Map<string, Step[]>();
  const depth = new Map<number, number>();
  for (const x of steps) {
    if (
      (only && !abnormal(x)) ||
      (num && x.question_no !== Number(num)) ||
      !x.trace_id.includes(key)
    )
      continue;
    depth.set(
      x.seq,
      x.parent_seq && depth.has(x.parent_seq)
        ? depth.get(x.parent_seq)! + 1
        : 0,
    );
    if (!groups.has(x.run_id)) groups.set(x.run_id, []);
    groups.get(x.run_id)!.push(x);
  }
  const calls = steps.flatMap((x) => x.detail?.calls || []);
  const tokens = calls.reduce((sum, c) => sum + (c.total ?? 0), 0);
  const cost = calls.reduce((sum, c) => sum + (c.cost ?? 0), 0);
  const labels: Record<string, string> = {
    instructions: "系统指令",
    tools: "工具定义",
    memory: "长期记忆",
    history_summary: "历史摘要",
    recent: "近期对话",
    answer: "候选人回答",
    prompt: "当前题目",
    project_evidence: "简历证据",
    slots: "题型计划",
    prior_questions: "待追问",
    items: "逐题观察",
    follow: "追问和补答",
    reference: "参考材料",
    jd: "岗位 JD",
    lines: "原始文档",
    role: "岗位",
    round: "轮次",
    focus: "重点",
    difficulty: "难度",
  };
  function save() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(steps, null, 2)], { type: "application/json" }),
    );
    a.download = "trace-" + id + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <>
      <div className="card">
        <div className="spread">
          <h2>{session?.title || "会话步骤"}</h2>
          <button
            className="link"
            onClick={() => go("room/" + id + (num ? "/" + num : ""))}
          >
            {num ? "返回第 " + num + " 题" : "返回场次"}
            <ArrowRight size={14} />
          </button>
        </div>
        <p className="sub">
          {steps.length} 个步骤 · {steps.filter(abnormal).length} 处异常 ·
          {steps.find((x) => x.detail?.policy)?.detail?.policy || "历史版本"} ·{" "}
          {calls.length} 次模型与检索调用 ·{" "}
          {calls.some((c) => c.total != null)
            ? tokens.toLocaleString() +
              (calls.some((c) => c.total == null) ? "（部分）" : "")
            : "未知"}{" "}
          Token ·{" "}
          {calls.some((c) => c.cost != null)
            ? "估算 ¥" +
              cost.toFixed(6) +
              (calls.some((c) => c.cost == null) ? "（部分）" : "")
            : "费用未知"}
        </p>
        <div className="bar">
          <button onClick={() => go("trace")}>全部场次</button>
          <button onClick={() => tick(reload + 1)}>刷新链路</button>
          <button onClick={save}>
            <Download size={14} />
            导出脱敏记录
          </button>
        </div>
        <div className="bar">
          <label className="opt">
            <input
              type="checkbox"
              checked={only}
              onChange={() => filter(!only)}
            />
            仅异常
          </label>
          <select
            aria-label="按题号筛选"
            value={num}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">全部步骤</option>
            {session?.items.map((_, i) => (
              <option key={i} value={i + 1}>
                第 {i + 1} 题
              </option>
            ))}
          </select>
          <input
            type="search"
            placeholder="按 Trace ID 定位"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
      {!groups.size && <p className="empty">暂无匹配步骤</p>}
      {Array.from(groups, ([run, events]) => (
        <section className="card timeline" key={run}>
          <h4>
            <Activity size={16} />
            {new Date(events[0].started).toLocaleString()} · {events[0].name}
          </h4>
          <small>Trace ID {events[0].trace_id}</small>
          {events.map((x) => {
            const level = depth.get(x.seq) || 0;
            const info = x.detail;
            return (
              <details
                key={x.seq}
                className={level ? "childStep" : ""}
                style={{ marginLeft: level * 18 }}
              >
                <summary>
                  <span className={abnormal(x) ? "bad" : "pill"}>
                    {x.status}
                  </span>{" "}
                  {x.question_no ? "第 " + x.question_no + " 题 · " : ""}
                  {level > 0 ? "↳ " : ""}
                  {x.name}{" "}
                  <small>
                    {x.tool} ·{" "}
                    {x.duration_ms == null ? "耗时未知" : x.duration_ms + " ms"}
                  </small>
                </summary>
                <p>{x.summary}</p>
                {info?.role && (
                  <p>
                    {info.role === "coach" ? "复盘教练" : "面试官"} · v
                    {info.version} · {info.model}
                  </p>
                )}
                {info?.context && (
                  <div className="traceInfo">
                    <b>
                      上下文组成 · 估算{" "}
                      {Object.values(info.context).reduce((a, b) => a + b, 0)} /{" "}
                      {info.budget} Token
                    </b>
                    {Object.entries(info.context).map(([k, v]) => (
                      <div key={k}>
                        <span>{labels[k] || k}</span>
                        <meter
                          min="0"
                          max={Math.max(
                            ...Object.values(info.context || {}),
                            1,
                          )}
                          value={v}
                        />
                        <span>{v}</span>
                      </div>
                    ))}
                    <p>可用工具 · {info.tools?.join("、") || "无"}</p>
                    <p>Skill · {info.skills?.join("、") || "无"}</p>
                  </div>
                )}
                {info?.calls?.map((c, i) => (
                  <p key={i}>
                    {c.model} · 输入 {c.input ?? "约 " + c.estimated_input} ·
                    输出 {c.output ?? "未知"} · 总计 {c.total ?? "未知"} Token ·{" "}
                    {c.cost == null ? "费用未知" : "¥" + c.cost.toFixed(6)}
                  </p>
                ))}
                <small>
                  Run ID {run}
                  <br />
                  Span ID {x.span_id}
                  <br />
                  Token {x.tokens ?? "未知"} · {x.started}
                </small>
                {x.question_no && (
                  <button
                    className="link"
                    onClick={() => go("room/" + id + "/" + x.question_no)}
                  >
                    返回第 {x.question_no} 题
                    {x.status === "失败" ? "并查看重试选项" : ""}
                  </button>
                )}
              </details>
            );
          })}
        </section>
      ))}
    </>
  );
}
