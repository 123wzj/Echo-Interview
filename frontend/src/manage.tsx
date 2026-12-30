import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  FileText,
  ArrowRight,
  Upload,
  Brain,
  Wrench,
  X,
  ListChecks,
  Link2,
  BookOpen,
  Sparkles,
  ShieldCheck,
} from "lucide-react";
import { request, go, type Session } from "./session";

type Resume = {
  id: string;
  version: number;
  title: string;
  role: string;
  size: number;
  updated: string;
  body: string;
  projects: string[];
};
type Memory = {
  id: string;
  kind: string;
  body: string;
  revision: number;
  status: string;
  created?: string;
  updated?: string;
  source?: string;
  title?: string;
  number?: number;
  quote?: string;
};
type Extension = {
  id: string;
  kind: string;
  name: string;
  stage: string;
  body: string;
  tool: string;
  signature: string;
  enabled: boolean;
  revision: number;
};
type Catalog = {
  builtins: { name: string; body: string; enabled: boolean }[];
  extensions: Extension[];
};
type Discovery = { tool: string; signature: string; uses_query: boolean };
const emptyCatalog: Catalog = { builtins: [], extensions: [] };
const stageLabels: Record<string, string> = {
  generate: "模拟 · 组卷",
  follow: "模拟 · 追问",
  review: "复盘 · 逐题评价",
};
const statusLabels: Record<string, string> = {
  active: "使用中",
  paused: "已暂停",
};
const titles: Record<string, string> = {
  read_job: "岗位要求",
  read_projects: "简历项目",
  read_sources: "已选面经",
  read_memory: "长期记忆",
  read_evidence: "原答证据",
};
const programs = [
  [
    "Tavily",
    "公开面经搜索",
    "提交模拟资料或手动搜索时，根据公司、岗位和轮次请求。",
  ],
  ["本机文档解析", "文档提取", "将 PDF、DOCX、MD 和 TXT 转成可校对的文本。"],
  [
    "SiliconFlow",
    "题库语义检索",
    "主动点击语义检索时，使用 BGE-M3 召回和 Reranker 重排内置题。",
  ],
];
function useRecords<T>(path: string, initial: T) {
  const [data, set] = useState<T>(initial),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  async function run(fn: () => Promise<void>) {
    wait(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(e instanceof Error ? e.message : "操作失败，请重试");
    } finally {
      wait(false);
    }
  }
  const refresh = async () => set(await request<T>(path));
  useEffect(() => {
    void run(refresh);
  }, [path]);
  return { data, error, busy, run, refresh, clearError: () => fail("") };
}
function Editor({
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
    <dialog className="managerModal" ref={ref} onCancel={close}>
      <div className="sectionHead">
        <h2>{title}</h2>
        <button aria-label="关闭" onClick={close}>
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Alert({ message }: { message: string }) {
  return message ? (
    <p className="error" role="alert">
      {message}
    </p>
  ) : null;
}
function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="infoBox">
      <ShieldCheck size={17} />
      {children}
    </div>
  );
}
function Blank({ children }: { children: ReactNode }) {
  return (
    <div className="blank">
      <BookOpen size={28} />
      <p>{children}</p>
    </div>
  );
}
const resumePath = (r: Resume) => "resumes/" + r.id + "/" + r.version;
export function ResumePicker({
  chosen,
  apply,
}: {
  chosen?: string;
  apply: (r: Resume) => void;
}) {
  const { data, error, run, busy } = useRecords<Resume[]>("resumes", []);
  const applied = useRef("");
  const load = (value: string) => {
    if (value)
      void run(async () => apply(await request<Resume>("resumes/" + value)));
  };
  useEffect(() => {
    if (
      chosen &&
      chosen !== applied.current &&
      data.some((x) => x.id + "/" + x.version === chosen)
    ) {
      applied.current = chosen;
      load(chosen);
    }
  }, [chosen, data]);
  return (
    <>
      <div className="spread">
        <h4>从简历库选择</h4>
        <button className="link" onClick={() => go("resumes")}>
          管理简历 <ArrowRight size={15} />
        </button>
      </div>
      {data.length > 0 ? (
        <select
          disabled={busy}
          value=""
          aria-label="选择简历版本"
          onChange={(e) => load(e.target.value)}
        >
          <option value="">选择一份已保存的简历，替换下方简历内容</option>
          {data.map((x) => (
            <option key={resumePath(x)} value={x.id + "/" + x.version}>
              {x.title} · v{x.version} · {x.role || "通用"}
            </option>
          ))}
        </select>
      ) : (
        <small>也可在下方直接上传或粘贴简历。</small>
      )}
      <Alert message={error} />
    </>
  );
}

export function Resumes({ list }: { list: Session[] }) {
  const { data, error, run, refresh, busy, clearError } = useRecords<Resume[]>(
    "resumes",
    [],
  );
  const [draft, setDraft] = useState<Partial<Resume>>(),
    [current, show] = useState<Resume>(),
    [query, search] = useState("");
  const versions = (id: string) => data.filter((x) => x.id === id);
  const latest = data.filter(
    (x, i) => data.findIndex((y) => x.id === y.id) === i,
  );
  const filtered = latest.filter((x) =>
    (x.title + " " + x.role).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const display = (r: Resume) =>
    void run(async () => show(await request<Resume>(resumePath(r))));
  const read = (file: File) =>
    void run(async () => {
      const form = new FormData();
      form.append("file", file);
      const result = await request<{ text: string }>("documents", form);
      setDraft((x) => ({
        ...x,
        title: x?.title || file.name.replace(/\.[^.]+$/, "").slice(0, 80),
        body: result.text,
      }));
    });
  const save = () =>
    void run(async () => {
      if (!draft) return;
      const created = await request<Resume>("resumes", {
        title: draft.title,
        body: draft.body,
        role: draft.role,
        id: draft.id,
        version: draft.version,
      });
      setDraft(undefined);
      show(created);
      search("");
      await refresh();
    });
  const mocks = list.filter((x) => x.kind === "mock");
  return (
    <div className="manager">
      <div className="spread lead">
        <p>按岗位保存多个版本，模拟面试使用当时的简历快照。</p>
        <button
          className="primary"
          disabled={busy}
          onClick={() => setDraft({})}
        >
          <Plus size={17} />
          新建简历
        </button>
      </div>
      {!draft && <Alert message={error} />}
      <div className="manageGrid">
        <section className="card">
          <div className="spread">
            <h2>我的简历</h2>
            <small>{latest.length} 份</small>
          </div>
          <input
            type="search"
            placeholder="搜索名称或岗位"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {filtered.map((x) => (
            <button
              disabled={busy}
              key={x.id}
              className={"row " + (current?.id === x.id ? "picked" : "")}
              onClick={() => display(x)}
            >
              <span className="icon color1">
                <FileText size={19} />
              </span>
              <div className="copy">
                <strong>{x.title}</strong>
                <small>
                  {x.role || "通用"} · v{x.version} · {x.updated.slice(0, 10)}
                </small>
              </div>
            </button>
          ))}
          {!filtered.length && (
            <small>{query ? "没有匹配的简历" : "尚未保存简历"}</small>
          )}
        </section>
        <section className="card">
          {current ? (
            <>
              <div className="spread">
                <h2>{current.title}</h2>
                <select
                  disabled={busy}
                  aria-label="切换版本"
                  value={current.version}
                  onChange={(e) =>
                    display(
                      versions(current.id).find(
                        (x) => x.version === Number(e.target.value),
                      )!,
                    )
                  }
                >
                  {versions(current.id).map((x) => (
                    <option key={x.version} value={x.version}>
                      v{x.version} · {x.updated.slice(0, 10)}
                    </option>
                  ))}
                </select>
              </div>
              <small>
                {current.role || "通用"} · {current.body.length} 字
              </small>
              <div className="bar">
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    go("mock/" + current.id + "/" + current.version)
                  }
                >
                  用此版本模拟
                  <ArrowRight size={14} />
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    setDraft({
                      ...current,
                      version: versions(current.id)[0].version,
                    })
                  }
                >
                  <Pencil size={14} />
                  另存新版本
                </button>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        "删除这份简历的全部版本？已创建的模拟面试中会保留原快照。",
                      )
                    )
                      void run(async () => {
                        await request(
                          "resumes/" +
                            current.id +
                            "?version=" +
                            versions(current.id)[0].version,
                          undefined,
                          "DELETE",
                        );
                        show(undefined);
                        await refresh();
                      });
                  }}
                >
                  删除全部版本
                </button>
              </div>
              <h4>识别出的项目</h4>
              <div className="bar">
                {current.projects.map((p) => (
                  <span className="pill" key={p}>
                    {p}
                  </span>
                ))}
                {!current.projects.length && (
                  <small>未识别到项目，组卷前可手动补充。</small>
                )}
              </div>
              <h4>简历正文</h4>
              <p className="resumeText">{current.body}</p>
            </>
          ) : (
            <Blank>选择左侧简历查看版本和项目，或新建一份简历。</Blank>
          )}
        </section>
      </div>
      {draft && (
        <Editor
          title={draft.id ? "保存为新版本" : "新建简历"}
          close={() => {
            clearError();
            setDraft(undefined);
          }}
        >
          <label className="drop">
            <Upload size={19} />
            上传 PDF、DOCX、MD 或 TXT
            <input
              disabled={busy}
              type="file"
              accept=".pdf,.docx,.md,.txt"
              onChange={(e) => {
                if (e.target.files?.[0]) read(e.target.files[0]);
              }}
            />
          </label>
          {!draft.id && mocks.length > 0 && (
            <select
              aria-label="从历史场次导入"
              onChange={(e) => {
                const id = e.target.value;
                if (id)
                  void run(async () => {
                    const s = await request<Session>("sessions/" + id);
                    setDraft({ body: s.resume, title: s.title, role: s.role });
                  });
              }}
            >
              <option value="">从历史模拟的快照中导入</option>
              {mocks.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} · {s.created_at.slice(0, 10)}
                </option>
              ))}
            </select>
          )}
          <label>
            简历名称
            <input
              maxLength={80}
              value={draft.title || ""}
              placeholder="例如 后端工程师 · 社招版"
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <label>
            目标岗位
            <input
              maxLength={60}
              value={draft.role || ""}
              onChange={(e) => setDraft({ ...draft, role: e.target.value })}
            />
          </label>
          <label>
            简历正文
            <textarea
              rows={10}
              value={draft.body || ""}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            />
          </label>
          <small>
            仅保存解析后的文本 · {draft.body?.length || 0} / 45000 字
          </small>
          <Alert message={error} />
          <div className="bottom">
            <button
              disabled={
                busy ||
                !draft.body?.trim() ||
                !draft.title?.trim() ||
                draft.body.length > 45000
              }
              className="primary"
              onClick={save}
            >
              {busy ? "处理中…" : "保存简历"}
            </button>
          </div>
        </Editor>
      )}
    </div>
  );
}

export function Memories({ source }: { source?: string } = {}) {
  const { data, error, run, busy, refresh, clearError } = useRecords<Memory[]>(
    "memories",
    [],
  );
  const [tab, filter] = useState("全部"),
    [draft, set] = useState<Partial<Memory>>(),
    [query, search] = useState("");
  const rows = data.filter(
    (x) =>
      (!source || x.source === source) &&
      (tab === "全部" || x.kind === tab || statusLabels[x.status] === tab) &&
      [x.title, x.kind, x.body]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const save = (x: Partial<Memory>) =>
    void run(async () => {
      const { id, revision, body, status, kind } = x;
      await request("memories", { id, revision, body, status, kind });
      set(undefined);
      await refresh();
    });
  const forget = (x: Memory) => {
    if (
      confirm(
        "遗忘这条记忆？以后组卷将无法再读取它。原始面试、报告与已生成题目仍保留。",
      )
    )
      void run(async () => {
        await request(
          "memories/" + x.id + "?revision=" + x.revision,
          undefined,
          "DELETE",
        );
        await refresh();
      });
  };
  return (
    <div className="manager">
      <div className="spread lead">
        {source ? (
          <p>
            仅显示本场复盘的记忆。
            <button className="link" onClick={() => go("memory")}>
              查看全部记忆
            </button>
          </p>
        ) : (
          <p>
            AI
            复盘会自动保存有原答依据的项目事实、偏好和能力观察。可随时修改、暂停或遗忘。
          </p>
        )}
        {!source && (
          <button
            className="primary"
            onClick={() => set({ kind: "面试偏好", status: "active" })}
          >
            <Plus size={16} />
            添加记忆
          </button>
        )}
      </div>
      <section className="card">
        <div className="spread">
          <div className="tabs">
            {[
              "全部",
              "使用中",
              "项目事实",
              "能力观察",
              "面试偏好",
              "已暂停",
            ].map((t) => (
              <button
                className={tab === t ? "active" : ""}
                key={t}
                onClick={() => filter(t)}
              >
                {t}
              </button>
            ))}
          </div>
          <input
            className="miniSearch"
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="搜索内容或来源"
          />
        </div>
        {!draft && <Alert message={error} />}
        {rows.map((x) => (
          <div className="manageRow" key={x.id}>
            <span className="icon color0">
              <Brain size={19} />
            </span>
            <div className="grow">
              <div className="bar">
                <strong>{x.kind}</strong>
                <span className="pill">{statusLabels[x.status]}</span>
                <small>
                  {x.source ? "AI 提取 · " : ""}v{x.revision}
                </small>
                {x.created && (
                  <small>
                    保存于{" "}
                    {new Date(
                      x.created.replace(" ", "T") + "Z",
                    ).toLocaleString()}
                  </small>
                )}
                {x.updated && x.updated !== x.created && (
                  <small>
                    更新于{" "}
                    {new Date(
                      x.updated.replace(" ", "T") + "Z",
                    ).toLocaleString()}
                  </small>
                )}
              </div>
              <p>{x.body}</p>
              {x.source ? (
                <details>
                  <summary>
                    {x.title} · 第 {x.number} 题
                  </summary>
                  <blockquote>{x.quote}</blockquote>
                  <button
                    className="link"
                    onClick={() => go("room/" + x.source + "/" + x.number)}
                  >
                    回到原答
                  </button>
                </details>
              ) : (
                <small>手动添加</small>
              )}
            </div>
            <div className="bar">
              <button disabled={busy} onClick={() => set({ ...x })}>
                修改
              </button>
              {
                <button
                  disabled={busy}
                  onClick={() =>
                    save({
                      ...x,
                      status: x.status === "active" ? "paused" : "active",
                    })
                  }
                >
                  {x.status === "active" ? "暂停" : "恢复"}
                </button>
              }
              <button
                className="danger"
                disabled={busy}
                onClick={() => forget(x)}
              >
                遗忘
              </button>
            </div>
          </div>
        ))}
        {!rows.length && (
          <Blank>
            {source
              ? "本场没有匹配的记忆。仅使用有本人原答依据、未看过答案的材料。"
              : "暂时没有匹配的记忆。可手动添加，或通过 AI 复盘自动保存改进项。"}
          </Blank>
        )}
        <Notice>
          默认召回相关记忆，追问不使用能力观察，复盘仅评估当前作答。删除来源场次会同时删除关联观察。
        </Notice>
      </section>
      {draft && (
        <Editor
          title={draft.id ? "修改记忆" : "添加记忆"}
          close={() => {
            clearError();
            set(undefined);
          }}
        >
          <label>
            类别
            <select
              disabled={!!draft.source}
              value={draft.kind}
              onChange={(e) => set({ ...draft, kind: e.target.value })}
            >
              {["面试偏好", "项目事实", "能力观察"].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          {draft.quote && <blockquote>原答 · {draft.quote}</blockquote>}
          <label>
            记忆内容
            <textarea
              rows={6}
              maxLength={1000}
              placeholder="例如 先问项目设计，再追问性能验证"
              value={draft.body || ""}
              onChange={(e) => set({ ...draft, body: e.target.value })}
            />
          </label>
          <Alert message={error} />
          <div className="bottom">
            <button
              className="primary"
              disabled={busy || !draft.body?.trim()}
              onClick={() => save(draft)}
            >
              保存记忆
            </button>
          </div>
        </Editor>
      )}
    </div>
  );
}

export function Extensions({ tab }: { tab: string }) {
  const section = tab || "builtin";
  const { data, error, run, refresh, busy, clearError } = useRecords<Catalog>(
    "capabilities",
    emptyCatalog,
  );
  const [draft, set] = useState<Partial<Extension>>(),
    [found, discover] = useState<Discovery[]>();
  const skills = section === "skill";
  const rows = (data.extensions || []).filter((x) => x.kind === section);
  function edit(x: Partial<Extension>) {
    discover(undefined);
    set(x);
  }
  const save = (x: Partial<Extension>) =>
    void run(async () => {
      const {
        name,
        kind,
        body,
        tool,
        signature,
        enabled,
        id,
        stage,
        revision,
      } = x;
      await request("capabilities", {
        name,
        kind,
        body,
        tool,
        signature,
        enabled: !!enabled,
        id,
        stage,
        revision,
      });
      set(undefined);
      await refresh();
    });
  const remove = (x: Extension) => {
    if (confirm("删除「" + x.name + "」？之后的调用将不再加载此配置。"))
      void run(async () => {
        await request(
          "capabilities/" + x.id + "?revision=" + x.revision,
          undefined,
          "DELETE",
        );
        await refresh();
      });
  };
  return (
    <div className="manager">
      <div className="spread lead">
        <p>管理模型可直接调用的工具，以及在不同阶段生效的 Skill。</p>
        {["mcp", "skill"].includes(section) && (
          <button
            className="primary"
            onClick={() =>
              edit({ kind: section, stage: "generate", enabled: true })
            }
          >
            <Plus size={17} />
            {skills ? "添加 Skill" : "添加 MCP"}
          </button>
        )}
      </div>
      <div className="card">
        <div className="tabs">
          {[
            ["builtin", "内置工具"],
            ["mcp", "MCP 服务"],
            ["skill", "Skill 技能"],
            ["program", "程序调用"],
          ].map(([key, title]) => (
            <button
              key={key}
              className={section === key ? "active" : ""}
              onClick={() => go("tools/" + key)}
            >
              {title}
            </button>
          ))}
        </div>
        {!draft && <Alert message={error} />}
        {section === "builtin" && (
          <>
            <Notice>
              只读工具由模型按需选择。关闭工具会停止该函数调用，组卷所需的 JD
              和项目摘要仍按页面授权随请求提交。
            </Notice>
            {(data.builtins || []).map((t) => (
              <div className="manageRow" key={t.name}>
                <span className="icon color0">
                  <Wrench size={18} />
                </span>
                <div className="grow">
                  <strong>{titles[t.name]}</strong> <code>{t.name}</code>
                  <p>{t.body}</p>
                  <small>
                    {t.name === "read_evidence"
                      ? "逐题复盘 · 需在教练配置中开启"
                      : ["read_job", "read_projects", "read_memory"].includes(
                            t.name,
                          )
                        ? "模拟组卷、模拟追问"
                        : "模拟组卷"}
                  </small>
                </div>
                <button
                  disabled={busy}
                  className={t.enabled ? "switch on" : "switch"}
                  aria-pressed={!!t.enabled}
                  onClick={() =>
                    void run(async () => {
                      await request("capabilities/builtin/" + t.name, {
                        enabled: !t.enabled,
                      });
                      await refresh();
                    })
                  }
                >
                  {t.enabled ? "已启用" : "已停用"}
                </button>
              </div>
            ))}
          </>
        )}
        {section === "program" &&
          programs.map(([name, title, body]) => (
            <div className="manageRow" key={name}>
              <span className="icon color1">
                <ListChecks size={18} />
              </span>
              <div>
                <strong>
                  {title} · {name}
                </strong>
                <p>{body}</p>
              </div>
            </div>
          ))}
        {["mcp", "skill"].includes(section) && (
          <>
            <Notice>
              {skills
                ? "Skill 是可复用的文本指令，不执行代码。每个阶段最多启用 4 项，合计最多 6000 字。"
                : "支持公开 HTTPS MCP 服务。仅允许声明只读且无需参数或使用 query 的工具。只读由服务方声明，请仅连接可信服务。组卷按场勾选，复盘需另在教练配置中授权。"}
            </Notice>
            {rows.map((x) => (
              <div key={x.id} className="manageRow">
                <span className="icon color2">
                  {skills ? <BookOpen size={19} /> : <Link2 size={19} />}
                </span>
                <div className="grow">
                  <div className="bar">
                    <strong>{x.name}</strong>
                    <span className="pill">{stageLabels[x.stage]}</span>
                    <small>
                      {x.id.slice(0, 8)} · v{x.revision}
                    </small>
                  </div>
                  {x.tool && <code>{x.tool}</code>}
                  <p>{x.body}</p>
                </div>
                <div className="bar">
                  <button
                    className={x.enabled ? "switch on" : "switch"}
                    disabled={busy}
                    onClick={() => save({ ...x, enabled: !x.enabled })}
                  >
                    {x.enabled ? "已启用" : "已停用"}
                  </button>
                  <button disabled={busy} onClick={() => edit(x)}>
                    编辑
                  </button>
                  <button
                    title="删除"
                    aria-label={"删除" + x.name}
                    disabled={busy}
                    onClick={() => remove(x)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
            {!rows.length && (
              <Blank>
                还没有
                {skills
                  ? "自定义 Skill，添加一条组卷或复盘指令即可使用。"
                  : "接入 MCP 服务，可添加一个公开只读工具。"}
              </Blank>
            )}
          </>
        )}
      </div>
      {draft && (
        <Editor
          title={(draft.id ? "编辑" : "添加") + (skills ? " Skill" : " MCP")}
          close={() => {
            clearError();
            set(undefined);
          }}
        >
          <label>
            名称
            <input
              maxLength={60}
              value={draft.name || ""}
              onChange={(e) => set({ ...draft, name: e.target.value })}
            />
          </label>
          {skills ? (
            <>
              <label>
                生效阶段
                <select
                  value={draft.stage}
                  onChange={(e) => set({ ...draft, stage: e.target.value })}
                >
                  {Object.keys(stageLabels).map((k) => (
                    <option value={k} key={k}>
                      {stageLabels[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                技能指令
                <textarea
                  maxLength={4000}
                  rows={8}
                  value={draft.body || ""}
                  onChange={(e) => set({ ...draft, body: e.target.value })}
                  placeholder="例如 优先询问简历中的项目决策，要求说明放弃其他方案的理由。"
                />
              </label>
              <label className="drop">
                <Upload size={17} />
                导入 SKILL.md 或 TXT
                <input
                  type="file"
                  accept=".md,.txt"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f)
                      void run(async () => {
                        if (f.size > 18000) throw Error("文件太大");
                        const body = await f.text();
                        if (body.length > 4000)
                          throw Error("指令不得超过 4000 字");
                        set({ ...draft, body, name: draft.name || f.name });
                      });
                  }}
                />
              </label>
              <small>
                启用后指令会随对应阶段发送至模型，请勿填入密钥或个人资料。
              </small>
            </>
          ) : (
            <>
              <label>
                可用阶段
                <select
                  value={draft.stage}
                  onChange={(e) => set({ ...draft, stage: e.target.value })}
                >
                  <option value="generate">面试官 · 组卷</option>
                  <option value="review">复盘教练 · 逐题评价</option>
                </select>
              </label>
              <label>
                服务地址
                <input
                  type="url"
                  placeholder="https://example.org/mcp"
                  value={draft.body || ""}
                  onChange={(e) => {
                    discover(undefined);
                    set({
                      ...draft,
                      body: e.target.value,
                      tool: "",
                      signature: "",
                    });
                  }}
                />
              </label>
              <small>
                使用 Streamable
                HTTP。仅连接可信服务，请勿填写凭据或带查询参数的地址。
              </small>
              <button
                className="link"
                disabled={busy || !draft.body}
                onClick={() =>
                  void run(async () => {
                    discover(
                      await request<Discovery[]>("capabilities/discover", {
                        url: draft.body,
                      }),
                    );
                  })
                }
              >
                {busy ? "连接中…" : "连接并发现工具"}
              </button>
              {found?.length === 0 && <p>未发现兼容的只读工具。</p>}
              {found?.map((t) => (
                <label className="opt" key={t.signature}>
                  <input
                    type="radio"
                    name="remote"
                    checked={draft.signature === t.signature}
                    onChange={() =>
                      set({ ...draft, tool: t.tool, signature: t.signature })
                    }
                  />
                  {t.tool} · {t.uses_query ? "公开岗位搜索词" : "无参数"}
                </label>
              ))}
              {draft.tool && <p>已选工具 · {draft.tool}</p>}
            </>
          )}
          <Alert message={error} />
          <div className="bottom">
            <button
              disabled={
                busy ||
                !draft.name?.trim() ||
                !draft.body?.trim() ||
                (!skills && !draft.signature)
              }
              className="primary"
              onClick={() => save(draft)}
            >
              保存配置
            </button>
          </div>
        </Editor>
      )}
    </div>
  );
}

export function PlanExtras({
  ids,
  tools,
  select,
  bind,
  query,
  auto = true,
  setAuto,
}: {
  auto?: boolean;
  setAuto?: (v: boolean) => void;
  ids: string[];
  tools: string[];
  select: (v: string[]) => void;
  bind: (v: string[]) => void;
  query: string;
}) {
  const { data: catalog, error } = useRecords<Catalog>(
    "capabilities",
    emptyCatalog,
  );
  const { data: memories, error: memoryError } = useRecords<Memory[]>(
    "memories",
    [],
  );
  const { data: profiles } = useRecords<{
    interviewer?: {
      auto_memory: boolean;
      semantic: boolean;
      disabled: string[];
    };
  }>("profiles", {});
  const policy = profiles?.interviewer;
  const active = memories.filter((x) => x.status === "active");
  const mcp = (catalog.extensions || []).filter(
    (x) =>
      x.kind === "mcp" &&
      x.enabled &&
      x.stage === "generate" &&
      !policy?.disabled.includes(x.id),
  );
  const skills = (catalog.extensions || [])
    .filter(
      (x) =>
        x.kind === "skill" &&
        x.enabled &&
        x.stage === "generate" &&
        !policy?.disabled.includes(x.id),
    )
    .slice(0, 4);
  const visible = catalog.builtins?.some(
    (x) =>
      x.name === "read_memory" &&
      x.enabled &&
      !policy?.disabled.includes("read_memory"),
  );
  function toggle(a: string[], id: string) {
    return a.includes(id) ? a.filter((x) => x !== id) : [...a, id];
  }
  if (error || memoryError) return <Alert message={error || memoryError} />;
  if (!skills.length && !mcp.length && !visible) return null;
  return (
    <div className="extras">
      <h4>
        <Sparkles size={17} />
        本次组卷授权
      </h4>
      {skills.length > 0 && (
        <p>组卷 Skill · {skills.map((x) => x.name).join("、")}</p>
      )}
      {visible && (
        <>
          {policy?.auto_memory !== false && (
            <label className="opt">
              <input
                type="checkbox"
                checked={auto}
                onChange={(e) => setAuto?.(e.target.checked)}
              />
              自动召回相关记忆 ·{" "}
              {policy?.semantic ? "硅基流动向量召回与重排" : "本地关键词"}
            </label>
          )}
          <details>
            <summary>指定优先使用的记忆（最多 5 条）</summary>
            {active.map((x) => (
              <label key={x.id} className="opt">
                <input
                  type="checkbox"
                  checked={ids.includes(x.id + "@" + x.revision)}
                  disabled={
                    ids.length >= 5 && !ids.includes(x.id + "@" + x.revision)
                  }
                  onChange={() => select(toggle(ids, x.id + "@" + x.revision))}
                />
                {x.kind} · {x.body}
              </label>
            ))}
          </details>
        </>
      )}
      {mcp.length > 0 && (
        <>
          <small>
            最多 3 个外部工具。仅发送工具预设的空参数或公开查询词「{query}
            」，结果发给模型。
          </small>
          {mcp.map((x) => {
            const key = x.id + "@" + x.revision;
            return (
              <label key={key} className="opt">
                <input
                  type="checkbox"
                  checked={tools.includes(key)}
                  disabled={tools.length >= 3 && !tools.includes(key)}
                  onChange={() => bind(toggle(tools, key))}
                />
                {x.name} · {x.tool} · {x.body}
              </label>
            );
          })}
        </>
      )}
    </div>
  );
}
