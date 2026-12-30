import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Brain,
  Wrench,
  Bot,
  FileText,
  LayoutDashboard,
  NotebookPen,
  MessagesSquare,
  Library,
  FolderOpen,
  Activity,
  ArrowUpRight,
  ArrowRight,
  FileUp,
  ChevronRight,
  Layers,
  Star,
  Trash2,
  Ellipsis,
} from "lucide-react";
import { api, randomId, type Review } from "./api";
import {
  request,
  go,
  typeName,
  done,
  type Session,
  type Cap,
  type Screen,
  type Action,
} from "./session";
import { Profiles } from "./profiles";
import { Resumes, Memories, Extensions } from "./manage";
import "./manage.css";
import { Setup } from "./setup";
import { Room } from "./room";
import { Bank, Trace, Records } from "./explore";
import "./style.css";
import "./workspace.css";

const nav = [
  ["home", "工作台", LayoutDashboard],
  ["review", "面试复盘", NotebookPen],
  ["mock", "模拟面试", MessagesSquare],
  ["bank", "题库", Library],
  ["resumes", "简历管理", FileText],
  ["files", "资料库", FolderOpen],
  ["memory", "记忆管理", Brain],
  ["agents", "Agent 配置", Bot],
  ["tools", "MCP 与 Skill", Wrench],
  ["trace", "Trace", Activity],
] as const;

function Home({ list }: { list: Session[] }) {
  const [query, setQuery] = useState("");
  const matches = list.filter((s) =>
    [
      s.title,
      s.company,
      s.role,
      s.status,
      s.created_at.slice(0, 10),
      typeName(s),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const weak = list.flatMap((s) => s.items.filter((q) => q.weak));
  return (
    <>
      <section className="hero">
        <span className="tag">
          <AudioLines size={18} /> 回声面试助手
        </span>
        <h2>从一场面试，到下一次进步</h2>
        <p>
          导入整场问答，找出需要改进的回答。
          <br />
          也可以结合岗位、简历项目和公开面经，练一套新题。
        </p>
        <div className="heroActions">
          <button className="primary" onClick={() => go("review")}>
            <FileUp size={17} />
            导入整场面试
          </button>
          <button className="secondary" onClick={() => go("mock")}>
            创建模拟面试
            <ArrowUpRight size={16} />
          </button>
        </div>
      </section>
      {!list.length ? (
        <section className="panel">
          <button className="row" onClick={() => go("review/example")}>
            <span className="icon color3">
              <NotebookPen size={21} />
            </span>
            <span className="copy">
              <strong>用完整示例体验复盘</strong>
              <small>4 道主问题 · 1 条追问 · 1 题缺答</small>
            </span>
            <ArrowRight size={19} />
          </button>
        </section>
      ) : (
        <>
          <input
            type="search"
            placeholder="搜索场次、公司、岗位或日期"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="columns">
            <div>
              {[false, true].map((end) => (
                <section key={String(end)} className="panel">
                  <div className="sectionHead">
                    <h2>{end ? "最近报告" : "继续上次"}</h2>
                    <small>
                      {matches.filter((s) => done(s) === end).length} 场
                    </small>
                  </div>
                  {matches.some((s) => done(s) === end) ? (
                    <Records list={matches.filter((s) => done(s) === end)} />
                  ) : (
                    <div className="empty">
                      暂无{end ? "报告" : "进行中的场次"}
                    </div>
                  )}
                </section>
              ))}
            </div>
            <section className="panel">
              <div className="sectionHead">
                <h2>待加强</h2>
                <button onClick={() => go("bank/weak")}>
                  选择复练 <ChevronRight size={14} />
                </button>
              </div>
              {weak.length ? (
                weak.slice(0, 8).map((q, i) => (
                  <button
                    key={i}
                    className="row exercise"
                    onClick={() => go("bank/weak")}
                  >
                    <Star size={15} />
                    <span className="copy">
                      <strong>{q.prompt}</strong>
                    </span>
                  </button>
                ))
              ) : (
                <div className="empty">
                  在报告中标记待加强的题目，
                  <br />
                  下次可以集中复练。
                </div>
              )}
            </section>
          </div>
        </>
      )}
      <Legacy />
    </>
  );
}
function Legacy() {
  const [old, setOld] = useState<Review[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    api()
      .then(setOld)
      .catch(() => setError("旧记录读取失败"));
  }, []);
  if (!old.length && !error) return null;
  return (
    <section className="card">
      <h2>早期单题记录</h2>
      {error}
      {old.map((x) => (
        <details key={x.id}>
          <summary>
            {x.title} · {x.prompt}
          </summary>
          <p>{x.answer}</p>
          <p>{x.finding}</p>
          <p>{x.suggestion}</p>
          <small>Trace ID {x.trace_id}</small>
          <button
            className="danger"
            onClick={async () => {
              if (window.confirm("永久删除这条单题记录？"))
                try {
                  await api("DELETE", undefined, x.id);
                  setOld(old.filter((y) => y !== x));
                } catch {
                  setError("删除失败");
                }
            }}
          >
            删除
          </button>
        </details>
      ))}
    </section>
  );
}
function Files({ list }: { list: Session[] }) {
  const [s, set] = useState<Session>(),
    [error, fail] = useState("");
  const mocks = list.filter((s) => s.kind === "mock");
  return (
    <>
      <section className="card">
        <h2>岗位与简历快照</h2>
        <p className="sub">按场次保存的材料，可在创建模拟面试时复用。</p>
        {mocks.map((x) => (
          <button
            key={x.id}
            className="row"
            onClick={() =>
              request<Session>("sessions/" + x.id)
                .then(set)
                .catch(() => fail("资料读取失败"))
            }
          >
            <FolderOpen size={18} />
            {x.title} · {x.created_at.slice(0, 10)}
          </button>
        ))}
        {!mocks.length && (
          <button className="link" onClick={() => go("mock")}>
            创建模拟面试 <ArrowRight size={14} />
          </button>
        )}
        {error}
      </section>
      {s && (
        <section className="card">
          <h2>{s.title}</h2>
          <h4>岗位 JD</h4>
          <p>{s.jd}</p>
          <h4>投递简历</h4>
          <p>{s.resume}</p>
          <h4>引用面经</h4>
          {s.selected.map((i) => (
            <p key={i}>
              <a href={s.sources[i].url} target="_blank" rel="noreferrer">
                {s.sources[i].title}
              </a>
            </p>
          ))}
          <button className="link" onClick={() => go("room/" + s.id)}>
            打开场次
          </button>
        </section>
      )}
    </>
  );
}
export function App() {
  const [hash, setHash] = useState(location.hash),
    [cap, setCap] = useState<Cap>({
      chat_configured: false,
      tavily_configured: false,
      search_configured: false,
    });
  const [list, setList] = useState<Session[]>([]),
    [session, setSession] = useState<Session>(),
    [error, setError] = useState(""),
    [progress, setProgress] = useState("");
  const [page, id, num] = (hash.slice(1) || "home").split("/");
  const latest = useRef<Session | undefined>(undefined),
    sending = useRef(false),
    pending = useRef({ key: "", id: "" });
  const busy = !!progress;
  function fail(e: unknown) {
    setError(e instanceof Error ? e.message : "请求失败，请重试。");
  }
  function refresh() {
    return request<Session[]>("sessions").then(setList).catch(fail);
  }
  function update(s: Session) {
    latest.current = s;
    setSession(s);
  }
  useEffect(() => {
    const onHash = () => {
      setHash(location.hash);
      setError("");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    request<Cap>("health").then(setCap).catch(fail);
    void refresh();
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (page !== "room") return;
    let valid = true;
    request<Session>("sessions/" + id)
      .then((s) => {
        if (
          valid &&
          (latest.current?.id !== id || s.revision >= latest.current.revision)
        )
          update(s);
      })
      .catch((e) => {
        if (valid) fail(e);
      });
    return () => {
      valid = false;
    };
  }, [page, id]);
  async function send(title: string, work: () => Promise<Session | undefined>) {
    if (sending.current) return;
    sending.current = true;
    setError("");
    setProgress(title);
    try {
      const next = await work();
      if (next) update(next);
      void refresh();
      return next;
    } catch (e) {
      fail(e);
    } finally {
      sending.current = false;
      setProgress("");
    }
  }
  const create: Screen["create"] = async (data) => {
    const key = JSON.stringify(data);
    if (pending.current.key !== key) pending.current = { key, id: randomId() };
    const next = await send("正在准备场次…", () =>
      request<Session>("sessions", { ...data, request_id: pending.current.id }),
    );
    if (next) {
      pending.current = { key: "", id: "" };
      go("room/" + next.id);
    }
  };
  const act: Action = async (op, params = {}) => {
    const current = latest.current;
    if (current?.id !== id) return;
    const next = await send(
      (
        {
          draft: "保存作答中…",
          report: "正在逐题复盘并汇总…",
          generate: "正在组卷并核对题源…",
          search: "正在搜索公开面经…",
        } as Record<string, string>
      )[op] || "处理中…",
      () =>
        request<Session>("sessions/" + id + "/actions", {
          op,
          revision: current.revision,
          ...params,
        }),
    );
    if (next && current.status !== next.status) window.scrollTo(0, 0);
    return next;
  };
  const s = session?.id === id ? session : undefined;
  const props = { cap, busy, list, create };
  const active =
    page === "room" ? (s?.kind === "practice" ? "bank" : s?.kind) : page;
  const label = nav.find(([k]) => k === page)?.[1];
  return (
    <>
      <aside>
        <div className="brand">
          <span>
            <AudioLines size={23} />
          </span>
          回声<span className="eng">Echo</span>
        </div>
        <nav>
          {nav.map(([k, t, Icon]) => (
            <button
              key={k}
              aria-label={t}
              aria-current={active === k ? "page" : undefined}
              onClick={() => go(k)}
            >
              <Icon size={19} />
              <span>{t}</span>
            </button>
          ))}
          <button
            className="more"
            aria-current={
              [
                "files",
                "agents",
                "memory",
                "tools",
                "resumes",
                "trace",
                "more",
              ].includes(page)
                ? "page"
                : undefined
            }
            onClick={() => go("more")}
          >
            <Ellipsis size={19} />
            更多
          </button>
        </nav>
        <div className="local">
          <Layers size={20} />
          <div>
            本地工作区<small>单用户 · 私有存储</small>
          </div>
        </div>
      </aside>
      <main>
        <header>
          <h1>
            {page === "room"
              ? s?.title || "场次详情"
              : page === "trace"
                ? "Trace 链路中心"
                : label || "更多"}
          </h1>
          {page === "room" && s ? (
            <button
              disabled={busy}
              className="danger"
              onClick={() => {
                if (
                  window.confirm(
                    "永久删除本场材料、问答、报告、关联记忆和链路？已另建的复练场次会保留。",
                  )
                )
                  void send("正在删除…", async () => {
                    await request("sessions/" + id, undefined, "DELETE");
                    sessionStorage.removeItem("draft-" + id);
                    sessionStorage.removeItem("position-" + id);
                    setSession(undefined);
                    latest.current = undefined;
                    if (location.hash === hash) go("home");
                    return undefined;
                  });
              }}
            >
              <Trash2 size={15} />
              删除场次
            </button>
          ) : page !== "home" ? (
            <button className="link" onClick={() => go("home")}>
              返回工作台
            </button>
          ) : (
            <small>本地工作区 · {list.length} 场面试与练习</small>
          )}
        </header>
        {error && (
          <div role="alert" className="notice sticky">
            {error}
            <button onClick={() => setError("")}>关闭</button>
          </div>
        )}
        {busy && (
          <div role="status" className="working">
            {progress}
          </div>
        )}
        {page === "home" && <Home list={list} />}
        {["mock", "review"].includes(page) && (
          <Setup
            key={hash}
            mock={page === "mock"}
            resumeId={id && num ? id + "/" + num : undefined}
            example={id === "example"}
            {...props}
          />
        )}
        {page === "room" && s && (
          <Room
            key={s.id + s.status}
            {...props}
            initial={Number(num || 0) - 1}
            s={s}
            act={act}
          />
        )}
        {page === "trace" && (
          <Trace key={hash} list={list} id={id} initial={num} />
        )}
        {page === "bank" && <Bank key={hash} {...props} initial={id} />}
        {page === "files" && <Files list={list} />}
        {page === "resumes" && <Resumes list={list} />}
        {page === "memory" && <Memories key={id} source={id} />}
        {page === "agents" && (
          <Profiles key={id} role={id === "coach" ? "coach" : "interviewer"} />
        )}
        {page === "tools" && <Extensions key={id} tab={id} />}
        {page === "more" && (
          <section className="card">
            {nav
              .filter(([key]) =>
                ["resumes", "agents", "memory", "tools"].includes(key),
              )
              .map(([key, title, Icon]) => (
                <button key={key} className="row" onClick={() => go(key)}>
                  <Icon />
                  {title}
                </button>
              ))}
            <button className="row" onClick={() => go("files")}>
              <FolderOpen />
              资料库
            </button>
            <button className="row" onClick={() => go("trace")}>
              <Activity />
              Trace 链路中心
            </button>
          </section>
        )}
        <footer>
          <span />
          本机保存 · 已配置的模型与面经搜索默认开启，可在提交前关闭
        </footer>
      </main>
    </>
  );
}
