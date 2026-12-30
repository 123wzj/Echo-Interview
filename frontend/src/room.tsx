import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  FileText,
  Star,
  Trash2,
  RotateCw,
  Activity,
} from "lucide-react";
import {
  go,
  request,
  copyQ,
  edit,
  download,
  done,
  type Session,
  type Question,
  type Action,
  type Screen,
} from "./session";
import { Ai, Plan, useModel } from "./setup";

type RoomProps = Screen & { s: Session; act: Action; initial: number };
export function Answer({
  q,
  onOpen,
  disabled,
}: {
  q: Question;
  onOpen?: () => void;
  disabled?: boolean;
}) {
  const [shown, setShown] = useState(false);
  if (!q.reference && !q.probe) return null;
  return (
    <div className="answer">
      <button
        disabled={!shown && disabled}
        aria-expanded={shown}
        onClick={() => {
          if (!shown) onOpen?.();
          setShown(!shown);
        }}
      >
        {shown ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        {shown ? "收起" : "展开"}参考答案
      </button>
      {shown && (
        <div className="advice">
          {q.reference && <p>{q.reference}</p>}
          {q.probe && (
            <>
              <h4>延伸追问</h4>
              <p>{q.probe}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
function replace(a: Question[], i: number, changes: Partial<Question>) {
  return a.map((x, j) => (j === i ? { ...x, ...changes } : x));
}
function move(a: Question[], i: number) {
  const copy = a.slice();
  copy.splice(i - 1, 0, ...copy.splice(i, 1));
  return copy;
}

function Correction({ s, act, busy, cap }: RoomProps) {
  const [rows, setRows] = useState(s.items),
    [result, setResult] = useState(s.result),
    [ai, setAI] = useModel(cap, s.kind === "practice" || s.ai),
    [line, setLine] = useState(0),
    [only, setOnly] = useState(false);
  const [undo, setUndo] = useState<Question[][]>([]);
  const original = useRef<HTMLPreElement>(null);
  const change = (next: Question[]) => {
    setUndo((x) => [...x.slice(-10), rows]);
    setRows(next);
  };
  function locate(n: number) {
    setLine(n);
    const el = original.current?.querySelector('[data-row="' + n + '"]');
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  const locked =
    busy ||
    rows.length > 100 ||
    !rows.length ||
    rows.some((q) => !q.prompt.trim());
  return (
    <>
      <div className="card controls">
        <div className="spread">
          <h2>核对整场问答</h2>
          <label>
            面试结果{" "}
            <select value={result} onChange={(e) => setResult(e.target.value)}>
              {["未知", "待定", "通过", "未通过"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="bar">
          <b>{rows.length} 道主问题</b>
          <span>{rows.filter((q) => q.follow).length} 题含追问</span>
          <span>{rows.filter((q) => !q.answer).length} 题缺答</span>
          <button className="link" onClick={() => setOnly(!only)}>
            {only ? "显示全部" : "只看异常"}
          </button>
          <button
            className="link"
            disabled={!undo.length}
            onClick={() => {
              setRows(undo.at(-1)!);
              setUndo(undo.slice(0, -1));
            }}
          >
            撤销
          </button>
          <button
            className="link"
            onClick={() => {
              setOnly(false);
              change([...rows, { prompt: "", answer: "" }]);
            }}
          >
            ＋ 补录一道
          </button>
        </div>
      </div>
      <div className="split">
        <section className="card original">
          <h3>
            <FileText size={16} /> 原文与证据
          </h3>
          <pre ref={original}>
            {s.text.split("\n").map((x, i) => (
              <span
                data-row={i + 1}
                key={i}
                className={line === i + 1 ? "hit" : ""}
              >
                <i>{i + 1}</i>
                {x}
                {"\n"}
              </span>
            ))}
          </pre>
        </section>
        <section>
          {!rows.length && (
            <div className="card">
              未识别到问答，请补录或重新导入带有「问」「答」标记的材料。
            </div>
          )}
          {rows.map((q, i) => {
            if (only && q.answer && !q.uncertain) return null;
            const update = (changes: Partial<Question>) =>
              change(replace(rows, i, changes));
            return (
              <div className="card editor" key={i}>
                <div className="spread">
                  <b>第 {i + 1} 题</b>
                  <div className="bar">
                    {q.line ? (
                      <button className="link" onClick={() => locate(q.line!)}>
                        原文 L{q.line}
                      </button>
                    ) : null}
                    <button
                      aria-label="上移"
                      disabled={!i}
                      onClick={() => change(move(rows, i))}
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      aria-label="移除"
                      onClick={() => change(rows.filter((_, j) => j !== i))}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <textarea
                  aria-label={"第 " + (i + 1) + " 题"}
                  value={q.prompt}
                  onChange={(e) => update({ prompt: e.target.value })}
                  rows={2}
                />
                <label>
                  我的回答和补答
                  <textarea
                    rows={3}
                    value={q.answer}
                    placeholder="未记录，不会判错"
                    onChange={(e) => update({ answer: e.target.value })}
                  />
                </label>
                <label>
                  相关追问
                  <input
                    value={q.follow || ""}
                    onChange={(e) => update({ follow: e.target.value })}
                    placeholder="没有可留空"
                  />
                </label>
                {q.note && <p className="sub">原有点评 · {q.note}</p>}
                <div className="bar">
                  <label className="opt">
                    <input
                      type="checkbox"
                      checked={q.uncertain ?? false}
                      onChange={(e) => update({ uncertain: e.target.checked })}
                    />
                    角色待核对
                  </label>
                  {i > 0 && (
                    <button
                      className="link"
                      onClick={() =>
                        change(
                          replace(rows, i - 1, {
                            follow: [rows[i - 1].follow, q.prompt, q.follow]
                              .filter(Boolean)
                              .join("\n"),
                            answer: [rows[i - 1].answer, q.answer]
                              .filter(Boolean)
                              .join("\n"),
                          }).filter((_, j) => j !== i),
                        )
                      }
                    >
                      并入上一题
                    </button>
                  )}
                  <button
                    className="link"
                    onClick={() =>
                      change([
                        ...rows.slice(0, i + 1),
                        { prompt: "", answer: "" },
                        ...rows.slice(i + 1),
                      ])
                    }
                  >
                    在下方插题
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      </div>
      <section className="card">
        <small>
          将分析 {rows.filter((q) => q.answer?.trim() && !q.uncertain).length}{" "}
          题，缺答或角色待核对的题目跳过评价。
          {rows.length > 100 ? "每场最多 100 道主问题，请拆分。" : ""}
        </small>
        <Ai
          cap={cap}
          value={ai}
          change={setAI}
          scope="本次校对的问题、原答及追问"
        />
        <div className="bottom">
          <button
            disabled={locked}
            onClick={() =>
              void act("correct", { items: rows.map(edit), result })
            }
          >
            保存校对
          </button>
          <button
            disabled={locked}
            className="primary"
            onClick={() =>
              void act("report", { items: rows.map(edit), result, ai })
            }
          >
            确认整场，开始复盘
          </button>
        </div>
      </section>
    </>
  );
}

function Quiz({ s, act, cap, busy }: RoomProps) {
  const cache = "draft-" + s.id;
  const [rows, setRows] = useState<Question[]>(() => {
      try {
        const saved = JSON.parse(sessionStorage.getItem(cache) || "null");
        if (saved?.revision === s.revision) return saved.rows;
      } catch {
        /* Server state remains available. */
      }
      return s.items;
    }),
    [ai, setAI] = useModel(cap, s.kind === "practice" || s.ai),
    [single, setSingle] = useState(false),
    [pos, setPos] = useState(() =>
      Math.max(
        0,
        Math.min(
          s.items.length - 1,
          Number(sessionStorage.getItem("position-" + s.id)) || 0,
        ),
      ),
    );
  useEffect(() => {
    sessionStorage.setItem("position-" + s.id, String(pos));
  }, [pos, s.id]);
  const [dirty, setDirty] = useState(rows !== s.items),
    [failed, setFailed] = useState(false),
    [confirm, setConfirm] = useState(false);
  const draft = useRef(rows);
  const answered = rows.filter((q) => q.answer?.trim()).length;
  const update = (i: number, patch: Partial<Question>) => {
    draft.current = replace(draft.current, i, patch);
    setRows(draft.current);
    setDirty(true);
    setFailed(false);
    try {
      sessionStorage.setItem(
        cache,
        JSON.stringify({ revision: s.revision, rows: draft.current }),
      );
    } catch {
      setFailed(true);
    }
  };
  const submit = async (op: string, i = 0) => {
    const snapshot = draft.current;
    const next = await act(op, { index: i, items: snapshot.map(edit), ai });
    if (next) {
      const merged = next.items.map((v, j) => ({
        ...v,
        answer: draft.current[j]?.answer,
        turns: v.turns?.map((t) => ({
          ...t,
          answer:
            draft.current[j]?.turns?.find((x) => x.id === t.id)?.answer ??
            t.answer,
        })),
        skipped: draft.current[j]?.skipped,
        seen: v.seen || draft.current[j]?.seen,
      }));
      setDirty(snapshot !== draft.current);
      setFailed(false);
      setRows(merged);
      if (snapshot === draft.current) sessionStorage.removeItem(cache);
      else
        sessionStorage.setItem(
          cache,
          JSON.stringify({ revision: next.revision, rows: merged }),
        );
      draft.current = merged;
    } else setFailed(true);
    return next;
  };
  useEffect(() => {
    if (!dirty || busy || failed) return;
    const timer = setTimeout(() => void submit("draft"), 1100);
    return () => clearTimeout(timer);
  }, [rows, dirty, busy, failed]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  return (
    <>
      <div className="card controls">
        <div className="spread">
          <h2>
            已答 {answered} / {rows.length}
          </h2>
          <small>
            {failed ? "未保存，请重试" : dirty ? "正在保存草稿…" : "已保存"}
          </small>
        </div>
        <progress value={answered} max={rows.length} />
        {s.context && (
          <details>
            <summary>
              最近一次追问上下文 · {s.context.recent} 组近期问答 ·{" "}
              {s.context.summary.length} 条摘要
            </summary>
            {s.context.summary.map((g, i) => (
              <p key={i}>
                第 {g.no} 题 · {g.question} — {g.answer}
              </p>
            ))}
          </details>
        )}
        <div className="bar">
          {rows.map((q, i) => (
            <button
              key={i}
              className={
                "num " + (q.answer ? "filled " : "") + (i === pos ? "on" : "")
              }
              onClick={() => {
                setPos(i);
                document
                  .getElementById("question" + i)
                  ?.scrollIntoView({ block: "center" });
              }}
            >
              {i + 1}
              {q.skipped ? "–" : ""}
            </button>
          ))}
          <button className="link" onClick={() => setSingle(!single)}>
            {single ? "整卷填写" : "逐题对话"}
          </button>
        </div>
        <Ai
          cap={cap}
          value={ai}
          change={setAI}
          scope="模拟追问可使用本场项目、JD 和授权记忆。复盘会自动保存有原答证据的记忆。对应问答、参考资料和 Skill "
        />
      </div>
      {rows.map(
        (q, i) =>
          (!single || pos === i) && (
            <section key={i} id={"question" + i} className="card question">
              <small>
                第 {i + 1} 题 · {q.source} {q.seen ? " · 已看答案" : ""}
              </small>
              <h3>{q.prompt}</h3>
              {!q.turns?.length && q.follow && (
                <div className="notice">追问 · {q.follow}</div>
              )}
              <textarea
                rows={4}
                aria-label={"第 " + (i + 1) + " 题回答"}
                placeholder="写下你的回答与补充说明…"
                value={q.answer || ""}
                onChange={(e) =>
                  update(i, { answer: e.target.value, skipped: false })
                }
              />
              {q.turns?.map((turn, k) => (
                <div key={turn.id} className="turn">
                  <div>
                    <b>面试官 · 追问 {k + 1}</b>{" "}
                    <small>
                      {turn.at && new Date(turn.at).toLocaleTimeString()}
                    </small>
                  </div>
                  <p>{turn.prompt}</p>
                  <textarea
                    aria-label={"第 " + (i + 1) + " 题补答 " + (k + 1)}
                    rows={3}
                    maxLength={4000}
                    value={turn.answer}
                    placeholder="针对这次追问补充回答…"
                    onChange={(e) =>
                      update(i, {
                        turns: q.turns!.map((x) =>
                          x.id === turn.id
                            ? { ...x, answer: e.target.value }
                            : x,
                        ),
                      })
                    }
                  />
                </div>
              ))}
              <div className="bar">
                <button
                  disabled={!q.answer || busy}
                  className="link"
                  onClick={async () => {
                    if (dirty && !(await submit("draft"))) return;
                    await submit("follow", i);
                  }}
                >
                  继续追问
                </button>
                <button
                  disabled={!!q.answer}
                  onClick={() => update(i, { skipped: !q.skipped })}
                >
                  {q.skipped ? "取消跳过" : "跳过"}
                </button>
                {single && (
                  <>
                    <button disabled={!pos} onClick={() => setPos(i - 1)}>
                      上一题
                    </button>
                    <button
                      disabled={i === rows.length - 1}
                      onClick={() => setPos(i + 1)}
                    >
                      下一题
                    </button>
                  </>
                )}
              </div>
              <Answer
                q={q}
                onOpen={() => {
                  if (!q.seen) {
                    update(i, { seen: true });
                  }
                }}
              />
            </section>
          ),
      )}
      <div className="card">
        {confirm && (
          <div className="notice">
            已答 {answered} 题 · 跳过 {rows.filter((q) => q.skipped).length} 题
            · 未答 {rows.filter((q) => !q.answer && !q.skipped).length} 题 ·
            已看答案 {rows.filter((q) => q.seen).length}{" "}
            题。交卷后不能修改本次作答。
          </div>
        )}
        <div className="bottom">
          <button
            disabled={busy}
            onClick={async () => {
              if (confirm) setConfirm(false);
              else if (await submit("draft")) go("home");
            }}
          >
            {confirm ? "返回补答" : "保存并退出"}
          </button>
          <button
            disabled={busy}
            className="primary"
            onClick={() => (confirm ? void submit("report") : setConfirm(true))}
          >
            {confirm ? "确认交卷" : "结束并交卷"}
          </button>
        </div>
      </div>
    </>
  );
}

function Paper(props: RoomProps) {
  const { s, act, busy } = props;
  const [replan, setReplan] = useState(false);
  if (replan)
    return (
      <>
        <button className="link" onClick={() => setReplan(false)}>
          返回题单
        </button>
        <Plan
          {...props}
          act={async (op, data) => {
            const next = await act(op, data);
            if (next && op === "generate") setReplan(false);
            return next;
          }}
        />
      </>
    );
  return (
    <>
      <div className="card">
        <div className="spread">
          <h2>整套题单 · {s.items.length} 题</h2>
          <button
            disabled={busy}
            className="primary"
            onClick={() => void act("start")}
          >
            开始整场模拟
          </button>
        </div>
        <p className="sub">
          {s.generation && s.generation + " · "}
          参考答案已折叠。答前查看会标记为已预习，不计为独立作答。
        </p>
        <div className="bar">
          {s.kind === "mock" && (
            <button className="link" onClick={() => setReplan(true)}>
              重新组卷
            </button>
          )}
          <button onClick={() => download(s, false)}>导出题目</button>
          <button onClick={() => download(s, true)}>导出含答案版本</button>
        </div>
      </div>
      {s.items.map((q, i) => (
        <section
          id={"question" + i}
          className="card question"
          key={q.question_id || q.prompt + i}
        >
          <div className="spread">
            <small>
              {String(i + 1).padStart(2, "0")} · {q.source}
              {q.generator ? " · " + q.generator : ""}{" "}
              {q.seen ? " · 已预习" : ""}
            </small>
            <div className="bar">
              <button
                disabled={busy}
                aria-label="收藏"
                onClick={() => void act("mark", { index: i, flag: "starred" })}
              >
                <Star size={17} fill={q.starred ? "#f5c866" : "none"} />
              </button>
              <button
                aria-label="上移"
                disabled={busy || i === 0}
                onClick={() =>
                  void act("reorder", { items: move(s.items, i).map(edit) })
                }
              >
                <ArrowUp size={16} />
              </button>
              <button
                aria-label="移出题单"
                disabled={busy || s.items.length === 1}
                onClick={() =>
                  void act("reorder", {
                    items: s.items.filter((_, j) => i !== j).map(edit),
                  })
                }
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
          <h3>{q.prompt}</h3>
          {q.origin?.startsWith("bank/") ? (
            <button className="link" onClick={() => go("bank/experiences")}>
              查看公司面经
            </button>
          ) : (
            q.origin?.includes("/") && (
              <button className="link" onClick={() => go("room/" + q.origin)}>
                查看来源场次
              </button>
            )
          )}
          {q.reason && (
            <details>
              <summary>出题依据</summary>
              <p>{q.reason}</p>
              {q.url && (
                <a target="_blank" rel="noreferrer" href={q.url}>
                  打开公开来源
                </a>
              )}
            </details>
          )}
          <Answer
            q={q}
            disabled={busy}
            onOpen={() => {
              if (!q.seen) void act("reveal", { index: i });
            }}
          />
        </section>
      ))}
    </>
  );
}

function Report({ s, act, busy, create, cap, initial }: RoomProps) {
  const [editing, setEditing] = useState(-1),
    [answer, setAnswer] = useState(""),
    [ai, setAI] = useModel(cap, s.ai);
  const [previous, showPrevious] = useState<Session>(),
    [historyError, setHistoryError] = useState("");
  async function compare(version: string) {
    showPrevious(undefined);
    setHistoryError("");
    if (!version) return;
    try {
      showPrevious(
        await request<Session>("sessions/" + s.id + "/reports/" + version),
      );
    } catch {
      setHistoryError("该版本暂时无法读取。");
    }
  }
  const groups = Array.from(new Set(s.items.map((q) => q.grade)));
  const priority = s.items
    .map((q, i) => ({ q, i }))
    .filter(({ q }) =>
      ["明显错误", "可改进", "待核对", "待验证", "未作答"].includes(
        q.grade || "",
      ),
    )
    .sort(
      (a, b) =>
        Number(b.q.grade === "明显错误") - Number(a.q.grade === "明显错误"),
    )
    .slice(0, 3);
  useEffect(() => {
    if (initial >= 0)
      document
        .getElementById("report" + initial)
        ?.scrollIntoView({ block: "center" });
  }, [initial]);
  const practice = (items: Question[]) =>
    void create({
      kind: "practice",
      title: ("复练 · " + s.title).slice(0, 80),
      items: items.map((q) => copyQ(q, s.id + "/" + (s.items.indexOf(q) + 1))),
    });
  return (
    <>
      <div className="card report">
        <div className="spread">
          <h2>整场报告 · v{s.report_version || 1}</h2>
          <small>
            {s.kind === "review"
              ? "面试结果 · " + s.result
              : "已答 " +
                s.items.filter((q) => q.answer).length +
                " / " +
                s.items.length}
          </small>
        </div>
        {(s.report_version || 0) > 1 && (
          <div className="bar">
            <select
              aria-label="对比历史版本"
              onChange={(e) => void compare(e.target.value)}
            >
              <option value="">对比历史版本</option>
              {Array.from({ length: s.report_version! - 1 }, (_, i) => (
                <option value={i + 1} key={i}>
                  对比 v{i + 1}
                </option>
              ))}
            </select>
            {historyError}
          </div>
        )}
        {previous && (
          <details open>
            <summary>
              历史报告 v{previous.report_version} · 旧结论仅供对比
            </summary>
            <p>{previous.summary}</p>
            {previous.items.map(
              (q, i) =>
                JSON.stringify(q) !== JSON.stringify(s.items[i]) && (
                  <blockquote key={i}>
                    第 {i + 1} 题 · {q.grade}
                    <br />
                    {q.answer}
                    <br />
                    {q.finding}
                    <br />
                    {q.suggestion}
                  </blockquote>
                ),
            )}
          </details>
        )}
        <div className="stats">
          {groups.map((g) => (
            <span key={g}>
              <b>{s.items.filter((q) => q.grade === g).length}</b>
              {g}
            </span>
          ))}
        </div>
        <p>{s.summary}</p>
        {s.ai && (
          <button className="link" onClick={() => go("memory/" + s.id)}>
            查看本场记忆
          </button>
        )}
        {priority.length > 0 && (
          <>
            <h4>优先复练</h4>
            {priority.map(({ q, i }) => (
              <button
                key={i}
                className="link"
                onClick={() =>
                  document
                    .getElementById("report" + i)
                    ?.scrollIntoView({ block: "center" })
                }
              >
                第 {i + 1} 题 · {q.prompt}
              </button>
            ))}
          </>
        )}
        <div className="bar">
          <button onClick={() => download(s, true)}>导出报告</button>
          <button
            className="link"
            disabled={busy}
            onClick={() => practice(s.items)}
          >
            整套重练
          </button>
          {priority.length > 0 && (
            <button
              className="link"
              disabled={busy}
              onClick={() => practice(priority.map((x) => x.q))}
            >
              复练优先题
            </button>
          )}
        </div>
        <Ai
          value={ai}
          change={setAI}
          cap={cap}
          scope="仅重评时，所选题和整场观察摘要"
        />
        {s.status === "部分失败" && (
          <button
            disabled={busy}
            className="primary"
            onClick={() => void act("retry_failed", { ai })}
          >
            只重试失败题
          </button>
        )}
      </div>
      {s.items.map((q, i) => (
        <section id={"report" + i} key={i} className="card question">
          <div className="spread">
            <small>
              第 {i + 1} 题 · {q.method} {q.seen ? " · 已看答案" : ""}
            </small>
            <span className="pill">{q.grade}</span>
          </div>
          <h3>{q.prompt}</h3>
          {!q.turns?.length && q.follow && <p>追问 · {q.follow}</p>}
          <blockquote>我的回答 {q.answer || "未记录"}</blockquote>
          {q.turns?.map((t, i) => (
            <div key={t.id}>
              <p>
                追问 {i + 1} · {t.prompt}
              </p>
              <blockquote>补答 · {t.answer || "未回答"}</blockquote>
            </div>
          ))}
          {q.note && <p>材料原有点评或参考内容 · {q.note}</p>}
          {!!q.line && (
            <details>
              <summary>定位原文 · L{q.line}</summary>
              <p>
                {s.text
                  .split("\n")
                  .slice(
                    q.line - 1,
                    s.items[i + 1]?.line ? s.items[i + 1].line! - 1 : undefined,
                  )
                  .join("\n")}
              </p>
            </details>
          )}
          {q.quote && q.method === "AI 复盘" && <p>依据 · 「{q.quote}」</p>}
          <h4>问题与亮点</h4>
          <p>{q.finding}</p>
          <h4>改进建议</h4>
          <p>{q.suggestion}</p>
          <Answer q={q} />
          <div className="bar">
            <button
              className="link"
              disabled={busy}
              onClick={() => void act("mark", { index: i, flag: "weak" })}
            >
              {q.weak ? "移出待加强" : "加入待加强"}
            </button>
            <button
              disabled={busy}
              onClick={() => void act("mark", { index: i, flag: "starred" })}
            >
              {q.starred ? "取消收藏" : "收藏"}
            </button>
            {s.kind === "review" && (
              <button
                onClick={() => {
                  setEditing(i);
                  setAnswer(q.answer || "");
                }}
              >
                修订原答
              </button>
            )}
            <button
              disabled={busy}
              onClick={() => void act("retry", { index: i, ai })}
            >
              <RotateCw size={14} />
              仅重评本题
            </button>
            <button onClick={() => go("trace/" + s.id + "/" + (i + 1))}>
              <Activity size={14} />
              本题链路
            </button>
            <button disabled={busy} onClick={() => practice([q])}>
              重练
            </button>
          </div>
          {editing === i && (
            <>
              <textarea
                aria-label="修订后的回答"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
              />
              <div className="bottom">
                <button onClick={() => setEditing(-1)}>取消</button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      await act("retry", {
                        index: i,
                        items: [{ ...edit(q), answer, uncertain: false }],
                        ai,
                      })
                    )
                      setEditing(-1);
                  }}
                >
                  确认归属并重评
                </button>
              </div>
            </>
          )}
        </section>
      ))}
    </>
  );
}
export function Room(props: RoomProps) {
  const { s } = props;
  useEffect(() => {
    if (props.initial >= 0)
      document
        .getElementById("question" + props.initial)
        ?.scrollIntoView({ block: "center" });
  }, [props.initial]);
  return (
    <>
      <div className="spread meta">
        <small>
          {[s.company, s.role, s.status, s.created_at.slice(0, 10)]
            .filter(Boolean)
            .join(" · ")}
        </small>
        <button className="link" onClick={() => go("trace/" + s.id)}>
          <Activity size={16} />
          查看链路
        </button>
      </div>
      {s.status === "准备中" && (
        <button
          className="primary"
          disabled={props.busy}
          onClick={() => void props.act("resume")}
        >
          重新准备场次（可能再次调用已授权的服务）
        </button>
      )}
      {s.warning && <p className="notice">{s.warning}</p>}
      {done(s) ? (
        <Report {...props} />
      ) : s.status === "待校对" ? (
        <Correction {...props} />
      ) : s.status === "待组卷" ? (
        <Plan {...props} />
      ) : s.status === "待练习" ? (
        <Paper {...props} />
      ) : s.status === "作答中" ? (
        <Quiz {...props} />
      ) : (
        <p>正在准备，请稍后刷新…</p>
      )}
    </>
  );
}
