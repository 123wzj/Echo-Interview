import { useEffect, useState } from "react";
import { Plus, Trash2, ArrowRight, FileText } from "lucide-react";
import { request, go, type Screen } from "./session";

type Row = {
  round: string;
  prompt: string;
  answer: string;
  follow: string;
  line: number;
  question?: string;
  occurrence?: string;
};
export type DocumentSet = {
  id: string;
  company: string;
  role: string;
  title: string;
  original: string;
  created: string;
  rows: Row[];
};
const initial = () =>
  ({
    id: "",
    company: "",
    role: "",
    title: "",
    original: "",
    created: "",
    rows: [],
  }) as DocumentSet;
const distinct = (a: string[]) => Array.from(new Set(a));
const emptyRow = () => ({
  round: "技术一面",
  prompt: "",
  answer: "",
  follow: "",
  line: 1,
});
export function ExperienceImport({
  done,
  cancel,
}: {
  done: (message: string) => void;
  cancel: () => void;
}) {
  const [docs, set] = useState<DocumentSet[]>([initial()]),
    [index, choose] = useState(0),
    [message, report] = useState(""),
    [busy, wait] = useState(false);
  const d = docs[index];
  const update = (patch: Partial<DocumentSet>) =>
    set(docs.map((v, i) => (i === index ? { ...v, ...patch } : v)));
  async function run(fn: () => Promise<void>) {
    wait(true);
    report("");
    try {
      await fn();
    } catch (e) {
      report((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const parse = (title: string, original: string) =>
    request<Row[]>("experiences/preview", { title, original });
  const upload = (files: File[]) =>
    run(async () => {
      if (files.length > 10) throw Error("每批最多 10 份面经。");
      const imported: DocumentSet[] = [];
      for (const f of files) {
        const form = new FormData();
        form.append("file", f);
        const { text } = await request<{ text: string }>("documents", form);
        const title = f.name.slice(0, 120);
        imported.push({
          ...initial(),
          company: d.company,
          role: d.role,
          title,
          original: text,
          rows: await parse(title, text),
        });
      }
      if (imported.length) {
        set(imported);
        choose(0);
      }
    });
  const save = () =>
    run(async () => {
      let added = 0,
        duplicates = 0;
      for (const { title, original, company, role, rows } of docs) {
        const result = await request<{ added: number; duplicate: boolean }>(
          "experiences",
          { title: title || company + "面经", company, role, rows, original },
        );
        added += result.added;
        if (result.duplicate) duplicates++;
      }
      done(
        "已处理 " +
          docs.length +
          " 份面经 · 新增 " +
          added +
          " 道题 · 跳过 " +
          duplicates +
          " 份重复文档",
      );
    });
  const bad = docs.findIndex(
    (x) =>
      !x.company.trim() ||
      !x.role.trim() ||
      !x.original.trim() ||
      !x.rows.length ||
      x.rows.length > 300 ||
      x.rows.some(
        (r) =>
          !r.round.trim() ||
          !r.prompt.trim() ||
          r.prompt.length > 5000 ||
          r.answer.length > 4000 ||
          r.follow.length > 3000,
      ),
  );
  return (
    <section className="card importBox">
      <div className="spread">
        <h2>批量导入公司面经</h2>
        <button disabled={busy} onClick={cancel}>
          取消导入
        </button>
      </div>
      <p className="sub">
        每份文件单独保存，可包含多轮技术面、综合面和 HR 面。支持
        PDF、DOCX、MD、TXT。仅在本地解析。
      </p>
      <fieldset disabled={busy}>
        <label className="drop">
          选择文件（最多 10 份）
          <input
            type="file"
            accept=".md,.txt,.pdf,.docx"
            multiple
            onChange={(e) => void upload(Array.from(e.target.files || []))}
          />
        </label>
        {docs.length > 1 && (
          <div className="bar">
            {docs.map((x, i) => (
              <button
                key={i}
                className={index === i ? "primary" : ""}
                onClick={() => choose(i)}
              >
                {i + 1} · {x.title} · {x.rows.length} 题
              </button>
            ))}
          </div>
        )}
        <div className="splitFields">
          {(["company", "role", "title"] as const).map((k, i) => (
            <label key={k}>
              {["面试公司", "应聘岗位", "文档名称"][i]}
              <input
                value={d[k]}
                maxLength={i === 2 ? 120 : 60}
                onChange={(e) => update({ [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
        {docs.length > 1 && (
          <button
            className="link"
            onClick={() =>
              set(docs.map((x) => ({ ...x, company: d.company, role: d.role })))
            }
          >
            将公司和岗位应用到全部文件
          </button>
        )}
        <label>
          面经原文
          <textarea
            rows={6}
            maxLength={80000}
            value={d.original}
            placeholder={
              "技术一面\n1. 缓存怎么更新？\n答：…\n追问：失败怎么办？\n综合面\n1. 如何解决团队分歧？"
            }
            onChange={(e) => update({ original: e.target.value, rows: [] })}
          />
        </label>
        <div className="spread">
          <button
            onClick={() =>
              void run(async () => {
                update({ rows: await parse(d.title || "面经", d.original) });
              })
            }
            disabled={!d.original.trim()}
          >
            解析轮次与题目
          </button>
          <small>
            {distinct(d.rows.map((x) => x.round)).length} 轮 · {d.rows.length}{" "}
            题
          </small>
        </div>
        {d.rows.map((r, i) => (
          <div className="importRow" key={i}>
            <div className="spread">
              <b>
                第 {i + 1} 题 · 原文 L{r.line}
              </b>
              <button
                aria-label={"移除第 " + (i + 1) + " 题"}
                onClick={() =>
                  update({ rows: d.rows.filter((_, j) => i !== j) })
                }
              >
                <Trash2 size={15} />
              </button>
            </div>
            {(["round", "prompt", "answer", "follow"] as const).map((k, n) => (
              <label key={k}>
                {["轮次", "题目", "原文回答", "追问"][n]}
                <textarea
                  rows={k === "prompt" ? 2 : 1}
                  value={r[k]}
                  maxLength={[60, 5000, 4000, 3000][n]}
                  onChange={(e) =>
                    update({
                      rows: d.rows.map((x, j) =>
                        i === j ? { ...x, [k]: e.target.value } : x,
                      ),
                    })
                  }
                />
              </label>
            ))}
          </div>
        ))}
        <button
          className="link"
          onClick={() =>
            update({
              rows: [
                ...d.rows,
                { ...emptyRow(), round: d.rows.at(-1)?.round || "技术一面" },
              ],
            })
          }
        >
          <Plus size={15} />
          补充面试题
        </button>
        <div className="spread">
          <small>
            {bad !== -1
              ? "第 " +
                (bad + 1) +
                " 份请补齐公司、岗位、原文和题目，每份最多 300 题。"
              : "相同题面合并，保留各轮次的出处和原答。"}
          </small>
          <button
            className="primary"
            disabled={bad !== -1}
            onClick={() => void save()}
          >
            {busy ? "处理中…" : "保存全部面经"}
          </button>
        </div>
      </fieldset>
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
export function Experiences({
  docs,
  refresh,
  create,
  busy,
}: { docs: DocumentSet[]; refresh: () => Promise<void> } & Pick<
  Screen,
  "create" | "busy"
>) {
  const [importing, start] = useState(false),
    [company, filter] = useState(""),
    [role, job] = useState(""),
    [round, stage] = useState(""),
    [query, search] = useState(""),
    [message, report] = useState(""),
    [picked, pick] = useState<Row[]>([]),
    [original, show] = useState<Record<string, string>>({});
  if (importing)
    return (
      <ExperienceImport
        cancel={() => start(false)}
        done={(txt) => {
          report(txt);
          start(false);
          filter("");
          job("");
          stage("");
          search("");
          void refresh();
        }}
      />
    );
  const groups = docs
    .filter(
      (d) => (!company || d.company === company) && (!role || role === d.role),
    )
    .map((d) => ({
      ...d,
      rows: d.rows.filter(
        (r) =>
          (!round || r.round === round) &&
          [r.prompt, d.title, d.role, d.company]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()),
      ),
    }))
    .filter((d) => d.rows.length);
  const merge = (rows: Row[]) =>
    pick(
      [
        ...new Map([...picked, ...rows].map((r) => [r.question, r])).values(),
      ].slice(0, 100),
    );
  async function remove(id: string) {
    if (!confirm("删除此份面经及其出处？其他来源和已生成的练习仍会保留。"))
      return;
    try {
      await request("experiences/" + id, undefined, "DELETE");
      pick([]);
      await refresh();
    } catch (e) {
      report((e as Error).message);
    }
  }
  return (
    <>
      <section className="card">
        <div className="spread">
          <h2>公司面经</h2>
          <button className="primary" onClick={() => start(true)}>
            <Plus size={16} />
            导入面经
          </button>
        </div>
        <div className="splitFields">
          {[
            distinct(docs.map((d) => d.company)),
            distinct(docs.map((d) => d.role)),
            distinct(docs.flatMap((d) => d.rows.map((r) => r.round))),
          ].map((values, i) => (
            <select
              aria-label={["筛选公司", "筛选岗位", "筛选轮次"][i]}
              key={i}
              value={[company, role, round][i]}
              onChange={(e) => [filter, job, stage][i](e.target.value)}
            >
              <option value="">全部{["公司", "岗位", "轮次"][i]}</option>
              {values.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          ))}
        </div>
        <input
          type="search"
          placeholder="在面经中搜索题目或文档"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <p className="sub">
          {groups.length} 份面经 ·{" "}
          {new Set(groups.flatMap((g) => g.rows.map((r) => r.question))).size}{" "}
          道独立题目
        </p>
        {message && <p role="status">{message}</p>}
        {!groups.length && (
          <div className="blank">
            <FileText />
            <p>暂无匹配面经。上传文件或粘贴全文，按轮次整理和练习。</p>
          </div>
        )}
      </section>
      {!!picked.length && (
        <div className="card sticky spread">
          <strong>已选 {picked.length} 道</strong>
          <div className="bar">
            <button onClick={() => pick([])}>清空</button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void create({
                  kind: "practice",
                  title: "面经专项 · " + picked.length + " 题",
                  items: picked.map((r) => ({
                    prompt: r.prompt,
                    reference: r.answer
                      ? "面经原答（未经验证） · " + r.answer.slice(0, 3950)
                      : "",
                    probe: r.follow.slice(0, 800),
                    source: r.round,
                    origin: "bank/" + r.question,
                  })),
                })
              }
            >
              开始专项练习
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}
      {groups.map((d) => (
        <section key={d.id} className="card">
          <div className="spread">
            <h2>
              {d.company} · {d.role}
            </h2>
            <button className="danger" onClick={() => void remove(d.id)}>
              删除面经
            </button>
          </div>
          <small>
            {d.title} · {d.created.slice(0, 10)}
          </small>
          <button
            className="link"
            onClick={async () => {
              try {
                show({
                  ...original,
                  [d.id]: original[d.id]
                    ? ""
                    : (
                        await request<{ original: string }>(
                          "experiences/" + d.id,
                        )
                      ).original,
                });
              } catch (e) {
                report((e as Error).message);
              }
            }}
          >
            {original[d.id] ? "收起原文" : "查看原文"}
          </button>
          {original[d.id] && <p className="resumeText">{original[d.id]}</p>}
          {distinct(d.rows.map((r) => r.round)).map((label) => {
            const rows = d.rows.filter((r) => r.round === label);
            return (
              <div key={label}>
                <div className="spread">
                  <h4>
                    {label} · {rows.length} 题
                  </h4>
                  <button className="link" onClick={() => merge(rows)}>
                    选择本轮
                  </button>
                </div>
                {rows.map((r, i) => (
                  <div key={i} className="entry">
                    <label className="opt">
                      <input
                        type="checkbox"
                        checked={picked.some((x) => x.question === r.question)}
                        onChange={(e) =>
                          e.target.checked
                            ? merge([r])
                            : pick(
                                picked.filter((x) => x.question !== r.question),
                              )
                        }
                      />
                      {r.prompt}
                    </label>
                    <small>L{r.line}</small>
                    {r.follow && <p>追问 · {r.follow}</p>}
                    {r.answer && (
                      <details>
                        <summary>查看面经原答</summary>
                        <p>{r.answer}</p>
                      </details>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}
export function useBank() {
  const [docs, set] = useState<DocumentSet[]>([]),
    [error, fail] = useState("");
  async function refresh() {
    try {
      const data = await request<DocumentSet[]>("experiences");
      set(Array.isArray(data) ? data : []);
      fail("");
    } catch (e) {
      fail((e as Error).message);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  return { docs, error, refresh };
}
export function BankPicker({
  ids,
  set,
}: {
  ids: string[];
  set: (a: string[]) => void;
}) {
  const { docs, error } = useBank();
  const [query, filter] = useState("");
  return (
    <details className="extras">
      <summary>引用公司面经 · 已选 {ids.length} / 8</summary>
      {error && <p>{error}</p>}
      <button className="link" onClick={() => go("bank/experiences")}>
        管理面经
      </button>
      <input
        type="search"
        placeholder="搜索公司、岗位、轮次或题目"
        value={query}
        onChange={(e) => filter(e.target.value)}
      />
      <div className="scrollChoices">
        {docs.map((d) =>
          d.rows.map((r, i) => {
            const key = r.occurrence || r.question!;
            const title = [d.company, d.role, r.round, r.prompt].join(" · ");
            return title.includes(query) ? (
              <label key={d.id + i} className="opt">
                <input
                  type="checkbox"
                  checked={ids.includes(key)}
                  disabled={ids.length >= 8 && !ids.includes(key)}
                  onChange={(e) =>
                    set(
                      e.target.checked
                        ? [...ids, key]
                        : ids.filter((x) => x !== key),
                    )
                  }
                />
                {title}
              </label>
            ) : null;
          }),
        )}
      </div>
    </details>
  );
}
