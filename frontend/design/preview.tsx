import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  AudioLines,
  Library,
  Workflow,
  Brain,
  MessageSquareText,
  ChevronDown,
  ChevronRight,
  Upload,
  Plus,
  Search,
  ArrowUpRight,
  ArrowRight,
  FileText,
  X,
  Box,
  Check,
  Trash2,
  SlidersHorizontal,
  Globe,
  Layers,
  Link2,
  BookOpen,
  FileUp,
  History,
  ShieldCheck,
  Sparkles,
  CircleCheck,
  RotateCcw,
} from "lucide-react";
import {
  bank,
  example,
  parse,
  stages,
  tools,
  sampleMemory,
  type Story,
  type Memory,
  type Tool,
  type Topic,
} from "./data";
import "./preview.css";

function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <div className="spread">
        <h2>{title}</h2>
        <button aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function ImportStory({
  add,
  close,
}: {
  add: (s: Story) => void;
  close: () => void;
}) {
  const [company, setCompany] = useState(""),
    [role, setRole] = useState(""),
    [text, setText] = useState(""),
    [name, setName] = useState("粘贴文本"),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const rounds = parse(text);
  async function read(f: File) {
    fail("");
    wait(true);
    try {
      const fd = new FormData();
      fd.append("file", f);
      const res = await fetch("/api/documents", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw Error(data.detail);
      setText(data.text);
      setName(f.name);
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title="导入公司面经" close={close}>
      <p>每次导入一篇面经。文件交给本机解析，预览数据只在当前页面有效。</p>
      <div className="pair">
        <label>
          公司
          <input
            placeholder="公司名称"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
          />
        </label>
        <label>
          岗位
          <input
            placeholder="岗位名称"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          />
        </label>
      </div>
      <div className="spread">
        <label className="upload">
          <FileUp />
          {busy ? "正在读取…" : "选择 PDF / DOCX / MD / TXT"}
          <input
            type="file"
            disabled={busy}
            accept=".pdf,.docx,.txt,.md"
            onChange={(e) => {
              if (e.target.files?.[0]) void read(e.target.files[0]);
            }}
          />
        </label>
        <button
          className="link"
          onClick={() => {
            setCompany("蓝湾科技");
            setRole("后端工程师");
            setText(example);
            setName("示例面经.md");
            fail("");
          }}
        >
          填入三轮示例
        </button>
      </div>
      {error && <p className="warn">{error}</p>}
      <label>
        校对原文 · 每个轮次标题单独一行，每行一道主问题
        <textarea
          rows={9}
          placeholder={example}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="line">
        {rounds.map((r, i) => (
          <span key={i} className="chip">
            {r.label} · {r.topics.length} 题
          </span>
        ))}
      </div>
      {rounds.some((r) => r.label === "待确认轮次" || !r.topics.length) && (
        <p className="warn">
          请检查轮次标题和空轮次。可在首行填写「技术一面」。
        </p>
      )}
      <div className="bottom">
        <button onClick={close}>取消</button>
        <button
          className="primary"
          disabled={
            !company.trim() ||
            !role.trim() ||
            busy ||
            !rounds.length ||
            rounds.some((r) => !r.topics.length || r.label === "待确认轮次")
          }
          onClick={() =>
            add({ company, role, source: "个人上传 · " + name, rounds })
          }
        >
          确认导入 {rounds.length} 轮
        </button>
      </div>
    </Modal>
  );
}
const count = (s: Story) => s.rounds.reduce((n, r) => n + r.topics.length, 0);
function LibraryPage() {
  const [stories, set] = useState(bank),
    [i, choose] = useState(0),
    [j, round] = useState(0),
    [search, find] = useState(""),
    [importing, toggle] = useState(false),
    [selected, pick] = useState<Record<string, Topic>>({}),
    [practice, start] = useState(false);
  const s = stories[i],
    r = s.rounds[j],
    total = Object.keys(selected).length;
  function select(n: number) {
    choose(n);
    round(0);
  }
  return (
    <>
      <header>
        <div>
          <h1>公司面经</h1>
          <p>按轮次看原题，跨公司挑选下一场练习。</p>
        </div>
        <button className="primary" onClick={() => toggle(true)}>
          <Upload />
          导入面经
        </button>
      </header>
      <div className="columns">
        <div className="pane company">
          <div className="spread">
            <h3>面经列表</h3>
            <small>{stories.length} 篇</small>
          </div>
          <label className="search">
            <Search />
            <input
              type="search"
              placeholder="搜索公司或岗位"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </label>
          {stories.map(
            (story, n) =>
              (story.company + story.role)
                .toLowerCase()
                .includes(search.trim().toLowerCase()) && (
                <button
                  className={"story " + (n === i ? "current" : "")}
                  onClick={() => select(n)}
                  key={n}
                >
                  <b className={"avatar a" + (n % 3)}>{story.company[0]}</b>
                  <div>
                    <strong>{story.company}</strong>
                    <small>{story.role}</small>
                    <small>
                      {story.rounds.length} 轮 · {count(story)} 题
                    </small>
                  </div>
                  <ChevronRight />
                </button>
              ),
          )}
          {!stories.some((x) =>
            (x.company + x.role)
              .toLowerCase()
              .includes(search.trim().toLowerCase()),
          ) && <p>暂无匹配的面经</p>}
        </div>
        <section className="pane paper">
          <div className="spread">
            <div>
              <h2>
                {s.company} <span className="dim">/</span> {s.role}
              </h2>
              <p className="line">
                <FileText />
                {s.source}
              </p>
            </div>
            <div className="chip">共 {count(s)} 题</div>
          </div>
          <div className="rounds">
            {s.rounds.map((x, n) => (
              <button
                key={n}
                className={j === n ? "selected" : ""}
                onClick={() => round(n)}
              >
                {x.label} <em>{x.topics.length}</em>
              </button>
            ))}
          </div>
          <div className="spread tiny">
            <label className="line">
              <input
                type="checkbox"
                checked={r.topics.every((_, k) => selected[[i, j, k].join()])}
                onChange={(e) => {
                  const b = { ...selected };
                  r.topics.forEach((q, k) => {
                    const id = [i, j, k].join();
                    if (e.target.checked) b[id] = q;
                    else delete b[id];
                  });
                  pick(b);
                }}
              />
              本轮全选
            </label>
            <span>
              {r.topics.filter((q) => q.follow).length} 条追问 ·{" "}
              {r.topics.filter((q) => q.answer).length} 份示范回答
            </span>
          </div>
          {r.topics.map((q, k) => {
            const id = [i, j, k].join();
            return (
              <article key={id}>
                <label className="line">
                  <input
                    type="checkbox"
                    checked={!!selected[id]}
                    onChange={() => {
                      const b = { ...selected };
                      if (b[id]) delete b[id];
                      else b[id] = q;
                      pick(b);
                    }}
                  />
                  <strong>{q.title}</strong>
                  {q.tag && <span className="chip">{q.tag}</span>}
                </label>
                {q.follow && <p className="follow">追问 · {q.follow}</p>}
                {q.answer ? (
                  <details>
                    <summary>
                      <ChevronDown />
                      参考答案
                    </summary>
                    <p className="answer">{q.answer}</p>
                  </details>
                ) : (
                  <small className="pending">待生成答案</small>
                )}
              </article>
            );
          })}
          <div className="spread bar">
            <span>
              已选 <b>{total}</b> 道题{" "}
              {total > 0 && (
                <button className="link" onClick={() => pick({})}>
                  清空
                </button>
              )}
            </span>
            <button
              className="primary"
              disabled={!total}
              onClick={() => start(true)}
            >
              预览练习 <ArrowRight />
            </button>
          </div>
        </section>
      </div>
      {importing && (
        <ImportStory
          close={() => toggle(false)}
          add={(story) => {
            set([...stories, story]);
            select(stories.length);
            find("");
            toggle(false);
          }}
        />
      )}
      {practice && (
        <Modal title="本次专项练习" close={() => start(false)}>
          <p>练习单独保存作答，题源和原轮次保持不变。预览中的回答不会提交。</p>
          {Object.values(selected).map((q, n) => (
            <article key={n}>
              <strong>
                {n + 1}. {q.title}
              </strong>
              <textarea
                aria-label={"第" + (n + 1) + "题回答"}
                placeholder="写下你的回答…"
              />
              {q.answer && (
                <details>
                  <summary>
                    <ChevronDown />
                    参考答案
                  </summary>
                  <p>{q.answer}</p>
                </details>
              )}
            </article>
          ))}
        </Modal>
      )}
    </>
  );
}

function AgentPage() {
  const [role, switchRole] = useState(0),
    [pos, setPos] = useState(0),
    [catalog, set] = useState(tools),
    [adding, add] = useState<Tool["kind"]>(),
    [name, label] = useState(""),
    [spec, edit] = useState(""),
    [ai, model] = useState(true),
    [online, web] = useState(true),
    [history, save] = useState([{ catalog: tools, ai: true, online: true }]),
    [preview, test] = useState(false);
  const stage = stages[role][pos];
  const bound = catalog.filter((t) => t.paths.includes(stage));
  const dirty =
    JSON.stringify(history.at(-1)) !== JSON.stringify({ catalog, ai, online });
  const toggle = (tool: Tool) =>
    set(
      catalog.map((t) =>
        t === tool
          ? {
              ...t,
              paths: t.paths.includes(stage)
                ? t.paths.filter((p) => p !== stage)
                : [...t.paths, stage],
            }
          : t,
      ),
    );
  const [remove, del] = useState<Tool>();
  return (
    <>
      <header>
        <div>
          <h1>Agent 编排</h1>
          <p>
            为每个阶段选择可用的工具和工作方法。安全校验始终由 Harness 执行。
          </p>
        </div>
        <div className="line">
          <button className="outline" onClick={() => test(true)}>
            <SlidersHorizontal />
            试运行预览
          </button>
          <button
            className="primary"
            disabled={!dirty}
            onClick={() => save([...history, { catalog, ai, online }])}
          >
            发布预览版 v{history.length + 1}
          </button>
        </div>
      </header>
      <div className="pane config">
        <div className="spread">
          <div className="seg">
            {["模拟面试官", "复盘教练"].map((name, i) => (
              <button
                className={role === i ? "selected" : ""}
                key={name}
                onClick={() => {
                  switchRole(i);
                  setPos(0);
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="line">
            <small>共享默认值</small>
            <label className="line">
              <input type="checkbox" checked={ai} onChange={() => model(!ai)} />
              gpt-6.2-sol
            </label>
            <label className="line">
              <input
                type="checkbox"
                checked={online}
                onChange={() => web(!online)}
              />
              Tavily 联网
            </label>
          </div>
        </div>
        <div className="flow">
          {stages[role].map((title, i) => (
            <button
              key={title}
              onClick={() => setPos(i)}
              className={i === pos ? "current" : ""}
            >
              <b>0{i + 1}</b>
              <div>
                <strong>{title}</strong>
                <small>
                  {catalog.filter((t) => t.paths.includes(title)).length} 项绑定
                </small>
              </div>
              <ChevronRight />
            </button>
          ))}
        </div>
      </div>
      <div className="builder">
        <div className="pane">
          <div className="spread">
            <h2>{stage}</h2>
            <span className="chip">
              {dirty ? "草稿" : "已发布 v" + history.length}
            </span>
          </div>
          <p>
            {role === 0
              ? pos === 1
                ? "只读当前项目、本人原答与未完成的追问。隐藏参考答案和评分。"
                : "按题单范围使用已确认的项目和面经。"
              : "读取已提交的原答、追问和证据。推断需经确认才能进入长期记忆。"}
          </p>
          {bound.map((t) => (
            <div className="binding" key={t.name}>
              <div>
                <small>{t.kind}</small>
                <strong>{t.name}</strong>
              </div>
              <button className="link" onClick={() => toggle(t)}>
                移出
              </button>
            </div>
          ))}
          {!bound.length && <p className="empty">此阶段只运行基础流程</p>}
          <div className="note">
            <ShieldCheck />
            工具每次执行前复核权限。新版本只影响新会话。
          </div>
          {history.length > 1 && (
            <button
              className="link"
              onClick={() => {
                const prev = history.at(-2)!;
                set(prev.catalog);
                model(prev.ai);
                web(prev.online);
              }}
            >
              <History />
              恢复上一版本到草稿
            </button>
          )}
        </div>
        <div className="pane">
          {(["MCP", "Skill"] as const).map((kind) => (
            <section key={kind}>
              <div className="spread">
                <h3>{kind === "MCP" ? "MCP 工具" : "Skill 技能"}</h3>
                <button
                  className="link"
                  onClick={() => {
                    add(kind);
                    label("");
                    edit("");
                  }}
                >
                  <Plus />
                  添加 {kind}
                </button>
              </div>
              {catalog
                .filter((t) => t.kind === kind)
                .map((t) => (
                  <div key={t.name} className="item">
                    <div className="icon">
                      {kind === "Skill" ? <BookOpen /> : <Box />}
                    </div>
                    <div className="grow">
                      <strong>{t.name}</strong>
                      <small>{t.detail}</small>
                    </div>
                    <button
                      disabled={kind === "MCP" && stage === "现场追问"}
                      className={bound.includes(t) ? "bound" : "outline"}
                      onClick={() => toggle(t)}
                    >
                      {bound.includes(t) ? (
                        <>
                          <Check />
                          已绑定
                        </>
                      ) : kind === "MCP" && stage === "现场追问" ? (
                        "不可用"
                      ) : (
                        "绑定"
                      )}
                    </button>
                    <button aria-label={"删除" + t.name} onClick={() => del(t)}>
                      <Trash2 />
                    </button>
                  </div>
                ))}
            </section>
          ))}
        </div>
      </div>
      {adding && (
        <Modal title={"添加 " + adding} close={() => add(undefined)}>
          <p>
            {adding === "MCP"
              ? "预览仅登记只读工具。正式版连接服务后发现工具，凭据使用后端引用。请勿粘贴密钥。"
              : "填写可复用的操作指引。预览不会执行脚本或请求远端服务。"}
          </p>
          <label>
            名称
            <input
              value={name}
              onChange={(e) => label(e.target.value)}
              placeholder={
                adding === "MCP" ? "例如 公司岗位查询" : "例如 系统设计追问"
              }
            />
          </label>
          <label>
            {adding === "MCP" ? "服务地址与工具名" : "技能说明"}
            <textarea
              rows={5}
              value={spec}
              onChange={(e) => edit(e.target.value)}
              placeholder={
                adding === "MCP"
                  ? "https://example.org/mcp  jobs.search"
                  : "触发条件、输入、操作步骤、输出要求"
              }
            />
          </label>
          <div className="bottom">
            <button
              className="primary"
              disabled={
                !name.trim() ||
                !spec.trim() ||
                catalog.some((t) => t.name === name.trim())
              }
              onClick={() => {
                set([
                  ...catalog,
                  {
                    name: name.trim(),
                    kind: adding,
                    detail: adding === "MCP" ? "自定义 · 只读" : "自定义 · v1",
                    spec,
                    paths: [],
                  },
                ]);
                add(undefined);
              }}
            >
              加入可选列表
            </button>
          </div>
        </Modal>
      )}
      {remove && (
        <Modal
          title={"删除「" + remove.name + "」？"}
          close={() => del(undefined)}
        >
          <p>
            影响阶段 {remove.paths.join("、") || "尚未绑定"}
            。仅在此阶段停用请用「移出」。
          </p>
          <div className="bottom">
            <button onClick={() => del(undefined)}>取消</button>
            <button
              className="danger"
              onClick={() => {
                set(catalog.filter((t) => t !== remove));
                del(undefined);
              }}
            >
              删除并解除绑定
            </button>
          </div>
        </Modal>
      )}
      {preview && (
        <Modal title="试运行预览" close={() => test(false)}>
          <p>以下为当前草稿的执行计划，不发起真实调用。</p>
          {stages[role].map((name, i) => (
            <article key={name}>
              <strong>
                0{i + 1} {name}
              </strong>
              <p>
                {ai ? "gpt-6.2-sol" : "本地规则"}
                {online && name === "准备题单" ? " · Tavily" : ""}
              </p>
              {catalog
                .filter((t) => t.paths.includes(name))
                .map((t) => (
                  <p key={t.name}>
                    {t.name} ·{" "}
                    {t.kind === "MCP" && !online ? "联网关闭，跳过" : t.spec}
                  </p>
                ))}
            </article>
          ))}
        </Modal>
      )}
    </>
  );
}

type Store = { items: Memory[]; change: (m: Memory[]) => void };
function MemoryPage({ items, change }: Store) {
  const [tab, setTab] = useState("全部"),
    [chosen, select] = useState<Memory>(),
    [value, setValue] = useState(""),
    [forget, ask] = useState(false);
  const rows = items.filter(
    (m) => tab === "全部" || (tab === "待确认" && m.pending) || tab === m.kind,
  );
  function open(m: Memory, remove = false) {
    select(m);
    setValue(m.text);
    ask(remove);
  }
  function update(next?: Memory) {
    change(items.flatMap((m) => (m === chosen ? (next ? [next] : []) : [m])));
    select(undefined);
  }
  return (
    <>
      <header>
        <div>
          <h1>长期记忆</h1>
          <p>核对 Agent 记住了什么、依据来自哪里，以及下一场面试会用到什么。</p>
        </div>
        <span className="chip">
          <ShieldCheck />
          仅本人可见
        </span>
      </header>
      <div className="pane">
        <div className="rounds">
          {["全部", "待确认", "项目事实", "能力观察", "面试偏好"].map((t) => (
            <button
              key={t}
              className={tab === t ? "selected" : ""}
              onClick={() => setTab(t)}
            >
              {t}
              {t === "待确认" && (
                <em>{items.filter((m) => m.pending).length}</em>
              )}
            </button>
          ))}
        </div>
        {rows.map((m) => (
          <article className="memory" key={m.scope}>
            <div className={m.pending ? "icon amber" : "icon"}>
              {m.pending ? <History /> : <Brain />}
            </div>
            <div className="grow">
              <div className="line">
                <h3>{m.scope}</h3>
                <span className="chip">{m.kind}</span>
                <small>{m.pending ? "待确认 · 暂不使用" : "已启用"}</small>
              </div>
              <p>{m.text}</p>
              <details>
                <summary>
                  <Link2 />
                  {m.evidence}
                </summary>
                <p className="answer">{m.quote}</p>
              </details>
            </div>
            <button className="outline" onClick={() => open(m)}>
              {m.pending ? "核对" : "修改"}
            </button>
            <button onClick={() => open(m, true)}>遗忘</button>
          </article>
        ))}
        {!rows.length && <p className="empty">此分类暂无记录</p>}
        <div className="note">
          <ShieldCheck />
          同一条观察重复评分只算一次。外部面经和参考答案不会自动写入你的个人经历。
        </div>
      </div>
      {chosen && (
        <Modal
          title={forget ? "遗忘这条记忆？" : "核对与修订"}
          close={() => select(undefined)}
        >
          <p>
            {chosen.kind} / {chosen.scope}
          </p>
          {forget ? (
            <>
              <strong>{chosen.text}</strong>
              <p>
                停止在后续对话和选题中使用，撤回关联摘要、向量和复习提醒。保留面试原文与历史报告，阻止从同一条证据再次提取。
              </p>
            </>
          ) : (
            <>
              <small>{chosen.evidence}</small>
              <p className="answer">{chosen.quote}</p>
              <label>
                记忆内容
                <textarea
                  rows={4}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
              </label>
            </>
          )}
          <div className="bottom">
            <button onClick={() => select(undefined)}>取消</button>
            {forget ? (
              <button className="danger" onClick={() => update()}>
                确认遗忘
              </button>
            ) : (
              <button
                className="primary"
                disabled={!value.trim()}
                onClick={() =>
                  update({ ...chosen, text: value.trim(), pending: false })
                }
              >
                确认并保存
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
function ContextPage({ items }: { items: Memory[] }) {
  const [compressed, set] = useState(false),
    [detail, show] = useState(false);
  const included = items.filter((m) => !m.pending && m.kind !== "能力观察");
  return (
    <>
      <header>
        <div>
          <h1>会话上下文</h1>
          <p>云杉科技 / 后端研发工程师 / 技术一面 · 第 5 题</p>
        </div>
        <span className="chip">
          <Workflow />
          模拟面试官 · 示例会话
        </span>
      </header>
      <div className="builder">
        <div className="pane">
          <div className="spread">
            <h2>最近对话</h2>
            <small>第 17–20 条消息</small>
          </div>
          {[
            "你们如何判断检索模块的优化真的有效？",
            "我们用一批标注问题做了对照，优化后召回率更高。",
            "当召回率提高，回答质量却下降时，你会先检查什么？",
            "我会先看重排后进入模型的片段，检查有没有重复内容。",
          ].map((line, i) => (
            <div className={"message " + (i % 2 ? "mine" : "")} key={line}>
              <small>
                {i % 2 ? "我" : "面试官"} · M{17 + i}
              </small>
              <p>{line}</p>
            </div>
          ))}
          <div className="note">
            <MessageSquareText />
            下一轮要追问如何排除生成模型变化的影响，避免重复询问召回指标。
          </div>
        </div>
        <div className="pane">
          <div className="spread">
            <h2>下一次模型输入</h2>
            <span className="chip">示例估算</span>
          </div>
          <div className="metric">
            {compressed ? "4,200" : "12,800"} <small>/ 16,000 输入 Token</small>
          </div>
          <div className="meter">
            <div style={{ width: compressed ? "26%" : "80%" }} />
          </div>
          <p>
            {compressed
              ? "已压缩第 1–16 条消息，最近四条保留全文。"
              : "已超过 75% 阈值。试试压缩较早的完整题组。"}
          </p>
          <button className="primary" onClick={() => set(!compressed)}>
            {compressed ? <RotateCcw /> : <Layers />}
            {compressed ? "还原示例" : "模拟摘要压缩"}
          </button>
          <article>
            <h3>固定信息</h3>
            <p>岗位要求、项目版本、当前问题、待追问项</p>
          </article>
          <article>
            <h3>{compressed ? "结构化摘要" : "早期对话"}</h3>
            <p>
              {compressed
                ? "已讨论关键词与向量召回。候选人确认使用混合检索，未给出线上提升数字。待核对评测集规模。"
                : "第 1–4 题 · 16 条原始消息"}
            </p>
            <button className="link" onClick={() => show(true)}>
              <Link2 />
              查看原始证据示例
            </button>
          </article>
          <article>
            <h3>允许使用的记忆 · {included.length}</h3>
            {included.map((m) => (
              <p className="line" key={m.scope}>
                <CircleCheck />
                {m.text}
              </p>
            ))}
            <small>已排除待确认记录、评分、参考答案和无关观察</small>
          </article>
        </div>
      </div>
      {detail && (
        <Modal title="证据片段" close={() => show(false)}>
          <p>模拟面试 · 第 2 题 · 消息 M06</p>
          <p className="answer">
            我们保留了关键词检索，再增加向量召回。线上指标由另一个团队负责，我没有准确数字。
          </p>
          <p>摘要只用于延续对话。复盘时从原始消息取证。</p>
        </Modal>
      )}
    </>
  );
}
const nav = [
  ["bank", "公司面经", Library],
  ["context", "会话上下文", MessageSquareText],
  ["memory", "长期记忆", Brain],
  ["agents", "Agent 编排", Workflow],
] as const;
function App() {
  const [route, set] = useState(location.hash.slice(1) || "bank"),
    [items, change] = useState(sampleMemory);
  useEffect(() => {
    const listener = () => {
      set(location.hash.slice(1) || "bank");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", listener);
    return () => window.removeEventListener("hashchange", listener);
  }, []);
  return (
    <>
      <aside>
        <div className="brand">
          <b>
            <AudioLines />
          </b>
          回声 <span>Echo</span>
        </div>
        <nav>
          {nav.map(([id, title, Icon], n) => (
            <div key={id}>
              {(n === 0 || n === 1 || n === 3) && (
                <small>
                  {n === 0 ? "练习题库" : n === 1 ? "会话与记忆" : "配置中心"}
                </small>
              )}
              <a href={"#" + id} className={route === id ? "active" : ""}>
                <Icon />
                {title}
                {n === 2 && items.some((x) => x.pending) && <i />}
              </a>
            </div>
          ))}
        </nav>
        <div className="end">
          <a href="/" target="_blank" rel="noreferrer">
            <ArrowUpRight />
            打开当前应用
          </a>
          <small>原型中的修改刷新后重置</small>
        </div>
      </aside>
      <main>
        <div className="top">
          <div className="line">
            <Sparkles />
            Web 设计预览 <ChevronRight />
            {nav.find((x) => x[0] === route)?.[1]}
          </div>
          <span className="line">
            <Globe />
            本地演示 · 无外部调用
          </span>
        </div>
        <div className="content">
          <div hidden={route !== "bank"}>
            <LibraryPage />
          </div>
          <div hidden={route !== "agents"}>
            <AgentPage />
          </div>
          <div hidden={route !== "memory"}>
            <MemoryPage items={items} change={change} />
          </div>
          <div hidden={route !== "context"}>
            <ContextPage items={items} />
          </div>
        </div>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
