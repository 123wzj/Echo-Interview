import { useEffect, useState } from "react";
import { BankPicker } from "./experience";
import { ResumePicker, PlanExtras } from "./manage";
import {
  ArrowRight,
  FileUp,
  Globe,
  FileText,
  Trash2,
  Plus,
  ArrowUp,
  Check,
} from "lucide-react";
import {
  request,
  demoText,
  demoResume,
  demoJD,
  type Screen,
  type Action,
  type Cap,
  type Session,
} from "./session";

export function useModel(cap: Cap, preferred = true) {
  const [enabled, setEnabled] = useState<boolean>();
  return [cap.chat_configured && (enabled ?? preferred), setEnabled] as const;
}

export function Ai({
  value,
  change,
  cap,
  scope,
}: {
  value: boolean;
  change: (v: boolean) => void;
  cap: Cap;
  scope: string;
}) {
  return (
    <label className="opt">
      <input
        type="checkbox"
        disabled={!cap.chat_configured}
        checked={value}
        onChange={(e) => change(e.target.checked)}
      />
      <span>
        使用大模型{!cap.chat_configured ? "（未配置）" : ""}
        <small>{scope}将发给模型服务，可能产生费用。未勾选时用本地规则。</small>
      </span>
    </label>
  );
}
function FileInput({
  onText,
  multi = false,
}: {
  onText: (text: string, name: string, receipt: string) => void;
  multi?: boolean;
}) {
  const [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  async function read(files: File[]) {
    setLoading(true);
    setError("");
    const errors = [];
    for (const file of files) {
      if (file.size > 8388608) {
        errors.push(file.name + " 超过 8 MiB");
        continue;
      }
      const fd = new FormData();
      fd.append("file", file);
      try {
        const result = await request<{ text: string; receipt: string }>(
          "documents",
          fd,
        );
        onText(result.text, file.name, result.receipt);
      } catch (e) {
        errors.push(file.name + " · " + String(e).replace("Error: ", ""));
      }
    }
    setError(errors.join(" / "));
    setLoading(false);
  }
  return (
    <>
      <label
        className="drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void read(Array.from(e.dataTransfer.files).slice(0, multi ? 10 : 1));
        }}
      >
        <FileUp size={21} />
        {loading
          ? "解析文档中…"
          : multi
            ? "选择或拖入本场面试文档"
            : "选择文件或拖入"}
        <small>PDF · DOCX · MD · TXT</small>
        <input
          type="file"
          disabled={loading}
          accept=".pdf,.md,.markdown,.txt,.docx"
          multiple={multi}
          onChange={(e) => {
            void read(Array.from(e.target.files || []));
            e.target.value = "";
          }}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
export function Setup({
  mock,
  resumeId,
  example,
  cap,
  create,
  busy,
  list,
}: { mock: boolean; example: boolean; resumeId?: string } & Screen) {
  const [role, setRole] = useState(example ? "后端开发" : ""),
    [company, setCompany] = useState(example ? "云杉科技" : ""),
    [round, setRound] = useState("技术一面");
  const [title, setTitle] = useState(""),
    [text, setText] = useState(example ? demoText : ""),
    [docs, setDocs] = useState<
      { name: string; text: string; receipt: string }[]
    >([]);
  const [receipts, setReceipts] = useState<string[]>([]);
  const [jd, setJD] = useState(""),
    [resume, setResume] = useState("");
  const [count, setCount] = useState(10),
    [difficulty, setDifficulty] = useState("常规"),
    [focus, setFocus] = useState("综合技术面");
  const [ai, setAI] = useModel(cap),
    [selection, setMode] = useState<string>(),
    [message, setMessage] = useState("");
  const mode =
    !mock || !cap.tavily_configured
      ? "off"
      : (selection ?? (company.trim() ? "company" : "role"));
  const full = [...docs.map((x) => "【" + x.name + "】\n" + x.text), text]
    .filter(Boolean)
    .join("\n\n");
  const name =
    title ||
    ([company, role].some(Boolean)
      ? [company, role, round].filter(Boolean).join(" · ")
      : docs[0]?.name || "面试复盘");
  const query = [
    mode === "role" ? "" : company.trim(),
    role.trim(),
    round,
    "面试 面经 项目 追问",
  ]
    .filter(Boolean)
    .join(" ");
  const valid = mock ? role.trim() && jd.trim() && resume.trim() : full.trim();
  function exampleLoad() {
    setCompany("云杉科技");
    setRole("后端开发");
    if (mock) {
      setReceipts([]);
      setJD(demoJD);
      setResume(demoResume);
    } else setText(demoText);
  }
  async function reuse(id: string) {
    if (!id) return;
    try {
      const prev = await request<Session>("sessions/" + id);
      setReceipts([]);
      setJD(prev.jd);
      setResume(prev.resume);
      setRole(prev.role);
      setCompany(prev.company);
      setRound(prev.round);
    } catch {
      setMessage("资料读取失败，请重新选择。");
    }
  }
  return (
    <section className="card setup">
      <div className="spread">
        <h2>{mock ? "岗位与候选人资料" : "导入本场材料"}</h2>
        <button className="link" onClick={exampleLoad}>
          填入示例
        </button>
      </div>
      <p className="sub">
        {mock
          ? "先核对简历中的项目，再结合岗位和面经生成整套题。"
          : "一次上传完整问答，或粘贴全文。识别后可以逐题校对。"}
      </p>
      {mock && (
        <ResumePicker
          chosen={resumeId}
          apply={(r) => {
            setReceipts((prev) => prev.slice(0, 1));
            setResume(r.body);
            if (r.role) setRole(r.role);
          }}
        />
      )}
      {mock && list.some((s) => s.kind === "mock") && (
        <select
          aria-label="复用资料"
          onChange={(e) => void reuse(e.target.value)}
        >
          <option value="">从历史模拟中复用 JD 和简历</option>
          {list
            .filter((s) => s.kind === "mock")
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} · {s.created_at.slice(0, 10)}
              </option>
            ))}
        </select>
      )}
      <div className="fields">
        <label>
          公司
          <input
            maxLength={60}
            placeholder="选填"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
          />
        </label>
        <label>
          目标岗位{mock ? " *" : ""}
          <input
            maxLength={60}
            placeholder="例如 AI 应用工程师"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          />
        </label>
        <label>
          面试轮次
          <input
            maxLength={35}
            value={round}
            onChange={(e) => setRound(e.target.value)}
          />
        </label>
      </div>
      {!mock ? (
        <>
          <label>
            场次标题
            <input
              maxLength={80}
              value={title}
              placeholder={name}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <FileInput
            multi
            onText={(text, name, receipt) =>
              setDocs((old) => [...old, { name, text, receipt }])
            }
          />
          {docs.map((file, i) => (
            <div key={i} className="file">
              <FileText size={17} />
              {file.name} · {file.text.length} 字
              <button
                aria-label="上移"
                disabled={!i}
                onClick={() => {
                  const a = docs.slice();
                  a.splice(i - 1, 0, ...a.splice(i, 1));
                  setDocs(a);
                }}
              >
                <ArrowUp size={16} />
              </button>
              <button
                aria-label="移除"
                onClick={() => setDocs(docs.filter((_, j) => i !== j))}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <label>
            整场面试原文
            <textarea
              rows={9}
              placeholder={
                "面试官：你在项目中负责什么？\n我：我负责……\n追问：具体怎么做的？\n补答：……\n面试官：第二个问题……"
              }
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="spread">
            <small>{full.length} / 80000 字</small>
            <button
              className="link"
              onClick={() => setText(text + "\n问：\n答：\n")}
            >
              ＋ 插入问答模板
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="pair">
            {["岗位 JD *", "候选人简历 *"].map((t, i) => (
              <section key={t}>
                <h4>{t}</h4>
                <FileInput
                  onText={(str, _, receipt) => {
                    setReceipts((a) => {
                      const b = a.slice();
                      b[i] = receipt;
                      return b;
                    });
                    if (i) setResume(str);
                    else setJD(str);
                  }}
                />
                <textarea
                  aria-label={t}
                  value={i ? resume : jd}
                  onChange={(e) =>
                    i ? setResume(e.target.value) : setJD(e.target.value)
                  }
                  rows={7}
                  placeholder={
                    i
                      ? "粘贴简历，建议保留项目名称、职责、技术选型和实际成果"
                      : "粘贴完整的岗位职责与任职要求"
                  }
                />
              </section>
            ))}
          </div>
          <div className="fields">
            <label>
              主问题数量
              <input
                type="number"
                min={1}
                max={20}
                value={count || ""}
                onChange={(e) => setCount(Number(e.target.value))}
              />
            </label>
            <label>
              面试重点
              <select value={focus} onChange={(e) => setFocus(e.target.value)}>
                <option>综合技术面</option>
                <option>项目深挖</option>
              </select>
            </label>
            <label>
              难度
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
              >
                <option>常规</option>
                <option>基础</option>
                <option>深入</option>
              </select>
            </label>
          </div>
          <h4>
            <Globe size={16} />
            面经来源
          </h4>
          <div className="tabs">
            {[
              ["off", "仅当前材料"],
              ["company", "目标公司同岗"],
              ["role", "同类岗位"],
            ].map(([id, t]) => (
              <button
                key={id}
                disabled={
                  id !== "off" &&
                  (!cap.tavily_configured ||
                    (id === "company" && !company.trim()))
                }
                aria-pressed={mode === id}
                className={mode === id ? "active" : ""}
                onClick={() => setMode(id)}
              >
                {t}
              </button>
            ))}
          </div>
          {mode !== "off" && (
            <div className="notice">
              将使用 Tavily 联网搜索，提交后仅发送以下关键词，可能产生费用
              <br />
              <strong>{query}</strong>
            </div>
          )}
        </>
      )}
      {!mock && <Ai value={ai} cap={cap} change={setAI} scope="整篇面试文档" />}
      {mock && mode === "company" && !company.trim() && (
        <p className="notice">请填写公司或选择同类岗位。</p>
      )}
      {mock && (resume.length > 45000 || jd.length > 25000) && (
        <p className="notice">简历最多 45000 字，JD 最多 25000 字。</p>
      )}
      {message && <p className="error">{message}</p>}
      <div className="bottom">
        <button
          className="primary"
          disabled={
            busy ||
            !valid ||
            (mode === "company" && !company.trim()) ||
            resume.length > 45000 ||
            jd.length > 25000 ||
            full.length > 80000 ||
            count < 1 ||
            count > 20 ||
            !Number.isInteger(count)
          }
          onClick={() =>
            void create({
              receipts: mock
                ? receipts.filter(Boolean)
                : docs.map((d) => d.receipt),
              kind: mock ? "mock" : "review",
              title: name.slice(0, 80),
              company,
              role,
              round,
              text: full,
              jd,
              resume,
              count,
              focus,
              difficulty,
              online: mode !== "off",
              by_role: mode === "role",
              ai: !mock && ai,
            })
          }
        >
          {busy
            ? "处理中…"
            : mock
              ? mode === "off"
                ? "核对项目与考点"
                : "搜索面经并核对项目"
              : "提取整场问答"}
          <ArrowRight size={16} />
        </button>
      </div>
    </section>
  );
}
export function Plan({
  s,
  act,
  busy,
  cap,
}: {
  s: Session;
  act: Action;
  busy: boolean;
  cap: Cap;
}) {
  const [auto, setAuto] = useState(s.auto_memory ?? true),
    [ids, setIds] = useState(s.sources.flatMap((x) => (x.id ? [x.id] : [])));
  const [memoryIds, select] = useState<string[]>([]),
    [tools, bind] = useState<string[]>([]);
  const [projects, setProjects] = useState(s.projects),
    [ai, setAI] = useModel(cap),
    [selected, setSelected] = useState<number[]>(
      s.selected.filter((i) => !s.sources[i]?.id),
    );
  useEffect(() => {
    setSelected(s.selected.filter((i) => !s.sources[i]?.id));
  }, [s.selected, s.sources]);
  return (
    <div className="card setup">
      <h2>{s.round || "技术面"} · 项目与题源确认</h2>
      <p className="sub">
        {s.count} 道主问题 · {s.difficulty} · {s.focus} ·{" "}
        {ids.length
          ? "优先使用所选面经题"
          : "项目题约占" + (s.focus === "项目深挖" ? "四分之三" : "一半")}
      </p>
      <h4>想深挖哪些项目？</h4>
      <small>
        核对识别出的名称，移除不想被问到的项目，或补充具体模块。无项目时按岗位组卷。
      </small>
      {projects.map((p, i) => (
        <div className="file" key={i}>
          <input
            aria-label={"项目 " + (i + 1)}
            maxLength={120}
            value={p}
            onChange={(e) =>
              setProjects(
                projects.map((v, j) => (i === j ? e.target.value : v)),
              )
            }
          />
          <button
            aria-label="移除项目"
            onClick={() => setProjects(projects.filter((_, j) => i !== j))}
          >
            <Trash2 size={17} />
          </button>
        </div>
      ))}
      <button
        className="link"
        disabled={projects.length >= 8}
        onClick={() => setProjects([...projects, ""])}
      >
        <Plus size={16} />
        补充项目
      </button>
      <details>
        <summary>查看 JD 和简历快照</summary>
        <p>{s.jd}</p>
        <hr />
        <p>{s.resume}</p>
      </details>
      <BankPicker ids={ids} set={setIds} />
      {ids.length > s.count && (
        <p role="alert">面经题已超过本场题数，请减少选择。</p>
      )}
      <div className="spread">
        <h4>公开面经 · {s.sources.filter((x) => !x.id).length} 条候选来源</h4>
        {cap.tavily_configured && s.status === "待组卷" && (
          <button
            className="link"
            disabled={busy}
            onClick={() => void act("search")}
          >
            用 Tavily 搜索
          </button>
        )}
      </div>
      <small>
        联网只发送「{s.query}」，勾选可信的面经再组卷。生成题均为改编或推导。
      </small>
      {!cap.tavily_configured && (
        <p className="notice">本地未配置 Tavily，可直接使用岗位和简历组卷。</p>
      )}
      {s.search_error && <p className="notice">{s.search_error}</p>}
      {s.sources
        .filter((x) => !x.id)
        .map((src, i) => (
          <div className="source" key={src.url}>
            <input
              aria-label="引用此面经"
              type="checkbox"
              checked={selected.includes(i)}
              onChange={(e) =>
                setSelected(
                  e.target.checked
                    ? [...selected, i]
                    : selected.filter((x) => x !== i),
                )
              }
            />
            <div>
              <a href={src.url} target="_blank" rel="noreferrer">
                {src.title}
              </a>
              <small>
                {new URL(src.url).hostname} · {src.date}
              </small>
              <p>{src.text.slice(0, 190)}</p>
            </div>
          </div>
        ))}
      <Ai
        value={ai}
        change={setAI}
        scope="岗位与轮次、JD、已选项目片段、勾选的面经题面、公开来源、所启用的记忆和工具返回内容"
        cap={cap}
      />
      {ai && (
        <PlanExtras
          auto={auto}
          setAuto={setAuto}
          ids={memoryIds}
          tools={tools}
          select={select}
          bind={bind}
          query={s.query}
        />
      )}
      <div className="bottom">
        <button
          className="primary"
          disabled={busy || ids.length > s.count}
          onClick={() =>
            void act("generate", {
              ai,
              auto_memory: ai && auto,
              bank_ids: ids,
              memory_ids: ai ? memoryIds : [],
              mcp_ids: ai ? tools : [],
              projects: projects.map((x) => x.trim()).filter(Boolean),
              selected,
            })
          }
        >
          <Check size={17} />
          生成 {s.count} 道题和答案
        </button>
      </div>
    </div>
  );
}
