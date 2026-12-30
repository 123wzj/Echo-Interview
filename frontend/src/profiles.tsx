import { useEffect, useState } from "react";
import { go, request } from "./session";
import { Settings2, ChevronRight } from "lucide-react";
type Role = "interviewer" | "coach";
type Profile = {
  revision: number;
  model: string;
  prompt: string;
  budget: number;
  input_rate: number | null;
  output_rate: number | null;
  disabled: string[];
  mcp: string[];
  semantic: boolean;
  auto_memory: boolean;
  evidence: boolean;
};
type Config = { default_model: string; interviewer: Profile; coach: Profile };
type Catalog = {
  builtins: { name: string; enabled: boolean; body: string }[];
  extensions: {
    id: string;
    name: string;
    kind: string;
    stage: string;
    revision: number;
    enabled: boolean;
  }[];
};
export function Profiles({ role }: { role: Role }) {
  const [data, set] = useState<Config>(),
    [catalog, load] = useState<Catalog>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [saved, show] = useState(false);
  useEffect(() => {
    Promise.all([request<Config>("profiles"), request<Catalog>("capabilities")])
      .then(([a, b]) => {
        set(a);
        load(b);
      })
      .catch((e) => fail(e.message));
  }, []);
  const p = data?.[role],
    coach = role === "coach";
  if (!p || !catalog)
    return <section className="card">{error || "正在读取配置…"}</section>;
  const patch = (x: Partial<Profile>) => {
    set({ ...data!, [role]: { ...p, ...x } });
    show(false);
    fail("");
  };
  const flip = (list: string[], key: string) =>
    list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
  const save = async () => {
    wait(true);
    fail("");
    try {
      const next = await request<Profile>("profiles/" + role, p);
      set({ ...data!, [role]: next });
      show(true);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  };
  return (
    <div className="profiles">
      <div className="bar roleTabs">
        {(["interviewer", "coach"] as const).map((k) => (
          <button
            key={k}
            className={k === role ? "primary" : ""}
            onClick={() => go("agents/" + k)}
          >
            {k === "coach" ? "复盘教练" : "面试官"}
          </button>
        ))}
      </div>
      <fieldset disabled={busy}>
        <div className="profileGrid">
          <section className="card">
            <div className="spread">
              <h2>
                <Settings2 size={18} /> {coach ? "复盘教练" : "面试官"}
              </h2>
              <span className="pill">
                {p.revision ? "v" + p.revision : "默认配置"}
              </span>
            </div>
            <p className="sub">
              {coach
                ? "整场解析、逐题评价、汇总和自动记忆提取。评分时隔离历史评价。"
                : "按岗位组卷，根据候选人原答和历次补答连续追问。现场追问不开启外部 MCP。"}
            </p>
            <label>
              模型 ID
              <input
                placeholder={data?.default_model || "使用服务端默认模型"}
                value={p.model}
                onChange={(e) => patch({ model: e.target.value })}
              />
            </label>
            <small>留空沿用默认模型，使用已配置的同一模型服务。</small>
            <label>
              角色 Prompt
              <textarea
                rows={6}
                placeholder={
                  coach
                    ? "例如，先核实回答依据，再给可直接练习的改写。"
                    : "例如，先问项目约束，再追问选型依据和故障处理。"
                }
                maxLength={2500}
                value={p.prompt}
                onChange={(e) => patch({ prompt: e.target.value })}
              />
            </label>
            <label>
              单次输入预算（Token）
              <input
                type="number"
                min={3000}
                max={64000}
                step={1000}
                value={p.budget}
                onChange={(e) => patch({ budget: Number(e.target.value) })}
              />
            </label>
            <h4>费用估算</h4>
            <small>
              按模型服务单价填写，单位为元 / 百万 Token。留空时显示费用未知。
            </small>
            <div className="splitFields">
              {(["input_rate", "output_rate"] as const).map((k, i) => (
                <label key={k}>
                  {i ? "输出单价" : "输入单价"}
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={p[k] ?? ""}
                    onChange={(e) =>
                      patch({
                        [k]:
                          e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </section>
          <section className="card">
            <div className="spread">
              <h2>可用能力</h2>
              <button className="link" onClick={() => go("tools")}>
                管理工具 <ChevronRight size={14} />
              </button>
            </div>
            <h4>内置函数</h4>
            {catalog.builtins
              .filter((t) => coach === (t.name === "read_evidence"))
              .map((t) => (
                <label key={t.name} className="opt">
                  <input
                    type="checkbox"
                    disabled={!t.enabled}
                    checked={
                      !!t.enabled &&
                      (coach ? p.evidence : !p.disabled.includes(t.name))
                    }
                    onChange={(e) =>
                      patch(
                        coach
                          ? { evidence: e.target.checked }
                          : { disabled: flip(p.disabled, t.name) },
                      )
                    }
                  />
                  <span>
                    <b>{t.name}</b>
                    {!t.enabled && " · 全局停用"}
                    <br />
                    <small>{t.body}</small>
                  </span>
                </label>
              ))}
            {!coach && (
              <>
                <h4>记忆召回</h4>
                <label className="opt">
                  <input
                    type="checkbox"
                    checked={p.auto_memory}
                    onChange={(e) => patch({ auto_memory: e.target.checked })}
                  />
                  按场次相关度自动召回，最多 5 条
                </label>
                <label className="opt">
                  <input
                    type="checkbox"
                    checked={p.semantic}
                    disabled={!p.auto_memory}
                    onChange={(e) => patch({ semantic: e.target.checked })}
                  />
                  使用 Chroma、BGE-M3 与 Reranker
                </label>
                <small>
                  开启后会将有效记忆、岗位、轮次、项目名称和 JD 前 500
                  字做基础脱敏后发给硅基流动。关闭时使用本地关键词。需启用
                  read_memory。
                </small>
              </>
            )}
            {["skill", "mcp"].map((kind) => {
              const ext = catalog.extensions.filter(
                (x) => x.kind === kind && coach === (x.stage === "review"),
              );
              return (
                <div key={kind}>
                  <h4>{kind === "skill" ? "Skill 技能" : "MCP 工具"}</h4>
                  {kind === "mcp" && (
                    <small>
                      {coach
                        ? "授权后逐题复盘可自动调用。仅允许空参数或固定公开查询词「面试 答题 评价 标准」。"
                        : "允许的工具仍需在每次组卷前勾选。"}
                    </small>
                  )}
                  {ext.map((x) => {
                    const key = x.id + "@" + x.revision;
                    const pin = kind === "mcp" && coach;
                    return (
                      <label className="opt" key={x.id}>
                        <input
                          type="checkbox"
                          disabled={!x.enabled}
                          checked={
                            !!x.enabled &&
                            (pin
                              ? p.mcp.includes(key)
                              : !p.disabled.includes(x.id))
                          }
                          onChange={() =>
                            patch(
                              pin
                                ? { mcp: flip(p.mcp, key) }
                                : { disabled: flip(p.disabled, x.id) },
                            )
                          }
                        />
                        {x.name} ·{" "}
                        {x.stage === "generate"
                          ? "组卷"
                          : x.stage === "follow"
                            ? "追问"
                            : "复盘"}{" "}
                        · v{x.revision}
                        {!x.enabled && " · 已停用"}
                      </label>
                    );
                  })}
                  {!ext.length && (
                    <button
                      className="link"
                      onClick={() => go("tools/" + kind)}
                    >
                      添加{kind === "skill" ? " Skill" : " MCP"}
                    </button>
                  )}
                </div>
              );
            })}
          </section>
        </div>
        <div className="card spread">
          <small>
            {error ||
              (saved
                ? "已保存，下次运行生效。"
                : "保存仅影响此角色的后续调用。")}
          </small>
          <button
            className="primary"
            onClick={() => void save()}
            disabled={
              !Number.isInteger(p.budget) || p.budget < 3000 || p.budget > 64000
            }
          >
            保存角色配置
          </button>
        </div>
      </fieldset>
    </div>
  );
}
