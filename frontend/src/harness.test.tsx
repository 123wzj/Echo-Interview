// @vitest-environment jsdom
import { test, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Profiles } from "./profiles";
import { BankPicker, Experiences } from "./experience";
import { Trace } from "./explore";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});
const doc = {
  company: "云杉",
  role: "后端",
  title: "测试",
  created: "2026-01-01",
  id: "1",
  original: "技术一面",
  rows: [
    {
      round: "技术一面",
      line: 1,
      question: "aa",
      prompt: "如何更新缓存",
      answer: "先提交数据库",
      follow: "失败呢",
    },
  ],
};
function setup() {
  const profile = {
    model: "demo",
    revision: 1,
    disabled: [],
    mcp: [],
    budget: 15000,
    prompt: "",
    auto_memory: true,
  };
  vi.stubGlobal("confirm", () => true);
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    if (url === "/api/profiles")
      return Response.json({ interviewer: profile, coach: profile });
    if (url === "/api/capabilities")
      return Response.json({
        builtins: [
          { name: "read_job", enabled: true },
          { name: "read_evidence", enabled: true },
        ],
        extensions: [
          {
            name: "项目选型",
            id: "s",
            revision: 1,
            enabled: true,
            kind: "skill",
            stage: "follow",
          },
          {
            name: "参考资料",
            id: "m",
            enabled: true,
            kind: "mcp",
            revision: 2,
            stage: "review",
          },
        ],
      });
    if (url.startsWith("/api/profiles/"))
      return Response.json({ ...JSON.parse(String(init.body)), revision: 2 });
    if (url === "/api/documents") return Response.json({ text: "技术一面" });
    if (url.endsWith("/preview")) return Response.json(doc.rows);
    if (url.endsWith("experiences/1")) return Response.json(doc);
    if (url.endsWith("experiences"))
      return Response.json(
        init.method === "POST" ? { added: 1, duplicate: false } : [doc],
      );
    if (url.endsWith("trace"))
      return Response.json([
        {
          run_id: "a",
          seq: 1,
          trace_id: "abc",
          started: "2026-01-01",
          name: "复盘",
          status: "成功",
          detail: {
            role: "coach",
            model: "demo",
            budget: 3000,
            context: { answer: 12 },
            calls: [
              { model: "demo", total: 20, input: 12, output: 8, cost: 0.002 },
            ],
          },
        },
        {
          run_id: "a",
          seq: 2,
          trace_id: "abc",
          name: "模型工具调用",
          status: "成功",
          parent_seq: 1,
        },
      ]);
    throw Error(url);
  });
  vi.stubGlobal("fetch", fn);
  const u = userEvent.setup();
  const click = async (name: string) =>
    u.click(await screen.findByRole("button", { name }));
  return { u, click, fn };
}
test("独立配置面试官和教练", async () => {
  const { u, click, fn } = setup();
  const v = render(<Profiles role="interviewer" />);
  await u.type(await screen.findByLabelText("模型 ID"), "-two");
  await u.type(screen.getByLabelText("角色 Prompt"), "优先问验证方法");
  await u.type(screen.getByLabelText("输入单价"), "8");
  await u.clear(screen.getByLabelText(/单次输入预算/));
  await u.type(screen.getByLabelText(/单次输入预算/), "12000");
  await u.click(screen.getByLabelText(/read_job/));
  await u.click(screen.getByLabelText(/项目选型/));
  await u.click(screen.getByLabelText(/Chroma/));
  await u.click(screen.getByLabelText(/按场次相关度/));
  await click("保存角色配置");
  await screen.findByText(/已保存，下次/);
  expect(JSON.parse(String(fn.mock.calls.at(-1)![1].body))).toMatchObject({
    input_rate: 8,
    model: "demo-two",
    disabled: ["read_job", "s"],
    budget: 12000,
  });
  await click("复盘教练");
  v.unmount();
  render(<Profiles role="coach" />);
  await u.click(await screen.findByLabelText(/read_evidence/));
  await u.click(screen.getByLabelText(/参考资料/));
  await click("保存角色配置");
  await screen.findByText(/已保存，下次/);
  expect(JSON.parse(String(fn.mock.calls.at(-1)![1].body))).toMatchObject({
    mcp: ["m@2"],
    evidence: true,
  });
  await click("管理工具");
});
test("面经轮次筛选、原文、练习和删除", async () => {
  const { u, click } = setup();
  const refresh = vi.fn(),
    create = vi.fn();
  const v = render(
    <Experiences docs={[doc]} create={create} refresh={refresh} busy={false} />,
  );
  await u.selectOptions(screen.getByLabelText("筛选公司"), "云杉");
  await u.selectOptions(screen.getByLabelText("筛选岗位"), "后端");
  await u.selectOptions(screen.getByLabelText("筛选轮次"), "技术一面");
  await u.type(screen.getByRole("searchbox"), "更新");
  await click("查看原文");
  await click("收起原文");
  await click("选择本轮");
  await click("清空");
  await u.click(screen.getByRole("checkbox"));
  await click("开始专项练习");
  expect(create).toHaveBeenCalledOnce();
  await click("删除面经");
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  v.unmount();
  const set = vi.fn();
  render(<BankPicker ids={[]} set={set} />);
  await u.click(screen.getByText(/引用公司面经/));
  await u.type(screen.getByRole("searchbox"), "云杉");
  await u.click(await screen.findByLabelText(/如何更新缓存/));
  expect(set).toHaveBeenCalledWith(["aa"]);
});
test("面经批量解析、校对和保存", async () => {
  const { u, click } = setup();
  const refresh = vi.fn();
  render(
    <Experiences docs={[]} create={vi.fn()} refresh={refresh} busy={false} />,
  );
  await click("导入面经");
  await click("取消导入");
  await click("导入面经");
  await u.upload(
    screen.getByLabelText(/选择文件/),
    ["a.md", "b.md"].map(
      (k) => new File(["测试"], k, { type: "text/markdown" }),
    ),
  );
  await screen.findByDisplayValue("如何更新缓存");
  await u.type(screen.getByLabelText("面试公司"), "云杉");
  await u.type(screen.getByLabelText("应聘岗位"), "后端");
  await click("将公司和岗位应用到全部文件");
  await click("补充面试题");
  await click("移除第 2 题");
  await u.type(screen.getByLabelText("题目"), "？");
  await u.click(screen.getByRole("button", { name: /b.md/ }));
  await u.type(screen.getByLabelText("面经原文"), "补充");
  await click("解析轮次与题目");
  await click("保存全部面经");
  await screen.findByText(/已处理 2/);
  expect(refresh).toHaveBeenCalledOnce();
});
test("Trace 结构与计价", async () => {
  setup();
  render(<Trace list={[]} id="a" />);
  expect(await screen.findByText(/估算 ¥0.002000/)).toBeTruthy();
  expect(screen.getByText(/上下文组成/)).toBeTruthy();
  expect(document.querySelector(".childStep")).toBeTruthy();
});
