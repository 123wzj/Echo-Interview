// @vitest-environment jsdom
import { test, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "./main";
import { demoText, type Session, type Question } from "./session";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});
function setup() {
  vi.stubGlobal("scrollTo", vi.fn());
  Object.assign(HTMLElement.prototype, { scrollIntoView: vi.fn() });
  const data = new Map<string, Session>();
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/experiences") return Response.json([]);
    if (path === "/api/health")
      return Response.json({
        chat_configured: true,
        search_configured: true,
        tavily_configured: true,
      });
    if (path === "/api/topics/search") return Response.json([1, 0]);
    if (path === "/api/reviews") return Response.json([]);
    if (path === "/api/documents")
      return Response.json({ text: demoText, receipt: "doc" });
    const [, , , id, op] = path.split("/");
    if (op === "trace")
      return Response.json([
        {
          seq: 1,
          run_id: "run",
          trace_id: "abc",
          span_id: "def",
          started: "2026-01-01",
          name: "逐题复盘",
          question_no: 1,
          status: "失败",
          summary: "可重试",
        },
      ]);
    if (init?.method === "DELETE") {
      data.delete(id);
      return Response.json({ deleted: true });
    }
    if (init?.method !== "POST")
      return Response.json(id ? data.get(id) : Array.from(data.values()));
    const body = JSON.parse(String(init.body));
    const fresh = {
      ...body,
      id: body.request_id,
      created_at: "2026-01-01",
      status:
        body.kind === "review"
          ? "待校对"
          : body.kind === "mock"
            ? "待组卷"
            : "待练习",
      revision: 1,
      projects: ["问答平台", "订单系统"],
      trace_ids: ["abc"],
      selected: [],
      sources: [],
      result: "待定",
      items: body.items || [
        { prompt: "缓存更新", answer: "设置过期时间", line: 1 },
        { prompt: "如何验证", answer: "" },
      ],
    };
    const s = data.get(id) ?? fresh;
    s.revision++;
    if (body.op === "generate") {
      s.items = [
        {
          prompt: "检索如何实现",
          source: "简历深挖",
          reference: "参考要点",
          reason: "项目说明",
          probe: "延伸问题",
        },
      ];
      s.status = "待练习";
    }
    if (body.op === "start") s.status = "作答中";
    if (body.op === "report" || body.op === "retry") {
      s.status = "已完成";
      s.report_version = (s.report_version || 0) + 1;
      s.ai = body.ai;
      s.summary = "检查反馈";
      s.items = s.items.map((q: Question, i: number) => ({
        ...q,
        ...body.items?.[i],
        grade: "可改进",
        reference: "答案",
        finding: "检查原因",
        suggestion: "补充基线",
      }));
    }
    if (body.op === "reveal") s.items[body.index].seen = true;
    if (body.op === "mark") s.items[body.index][body.flag] = true;
    data.set(s.id, s);
    return Response.json(s);
  });
  vi.stubGlobal("fetch", fetcher);
  render(<App />);
  const user = userEvent.setup();
  const click = async (name: string) =>
    user.click((await screen.findAllByRole("button", { name }))[0]);
  return { user, click, fetcher, data };
}

test("correct a document with explicit model consent and inspect the question trace", async () => {
  const { user, click, fetcher } = setup();
  await click("导入整场面试");
  await click("填入示例");
  await user.upload(
    document.querySelector("input[type=file]")!,
    new File([demoText], "test.md"),
  );
  await screen.findByText(/test.md/);
  const check = screen.getByRole("checkbox") as HTMLInputElement;
  expect(check.checked).toBe(true);
  await user.click(check);
  expect(check.checked).toBe(false);
  await user.click(check);
  await click("提取整场问答");
  await screen.findByText("核对整场问答");
  expect(
    fetcher.mock.calls.find(
      ([p, i]) => p === "/api/sessions" && i?.method === "POST",
    )?.[1]?.body,
  ).toContain('"ai":true');
  await click("原文 L1");
  await click("只看异常");
  await click("显示全部");
  await click("＋ 补录一道");
  await click("撤销");
  await click("在下方插题");
  await click("并入上一题");
  await click("保存校对");
  await click("确认整场，开始复盘");
  await screen.findByText("整场报告 · v1");
  await click("加入待加强");
  await screen.findByText("移出待加强");
  await click("修订原答");
  await user.type(screen.getByLabelText("修订后的回答"), "新证据");
  await click("确认归属并重评");
  await screen.findByText("整场报告 · v2");
  await click("本题链路");
  await screen.findByText(/逐题复盘/, { selector: "summary" });
  await user.click(screen.getByText("仅异常"));
  await click("全部场次");
  await screen.findByText(/异常场次/);
  await click("工作台");
  await screen.findByText("最近报告");
  await click("选择复练");
  await screen.findByText(/共 1 道/);
});
test("semantic retrieval is opt-in, selected questions create a separate practice", async () => {
  const { user, click, fetcher } = setup();
  await click("题库");
  await user.type(await screen.findByRole("searchbox"), "缓存");
  expect(fetcher.mock.calls.some(([p]) => p.includes("/search"))).toBe(false);
  await click("语义检索");
  await screen.findByText("共 2 道");
  await click("展开参考答案");
  await click("收起参考答案");
  await click("全选当前结果（最多 100 题）");
  await click("组成新题单");
  await screen.findByText("整套题单 · 2 题");
  await click("开始整场模拟");
  await click("逐题对话");
  await click("下一题");
  await click("上一题");
  await user.type(screen.getByLabelText("第 1 题回答"), "验证回答");
  await click("跳过");
  await click("结束并交卷");
  await click("确认交卷");
  await screen.findByText("整场报告 · v1");
  await click("复练优先题");
  await screen.findByText("整套题单 · 2 题");
});
test("projects, web preview, answers and session deletion", async () => {
  const { user, click, data } = setup();
  await click("创建模拟面试");
  await click("填入示例");
  await click("目标公司同岗");
  await screen.findByText(/将使用 Tavily/);
  await click("搜索面经并核对项目");
  await click("移除项目");
  await click("补充项目");
  await user.type(screen.getByLabelText("项目 2"), "检索模块");
  await click("生成 10 道题和答案");
  expect(screen.queryByText("参考要点")).toBeNull();
  await click("展开参考答案");
  await screen.findByText("参考要点");
  await click("重新组卷");
  await click("返回题单");
  await click("资料库");
  await click("云杉科技 · 后端开发 · 技术一面 · 2026-01-01");
  await click("打开场次");
  vi.spyOn(window, "confirm").mockReturnValue(true);
  await click("删除场次");
  await waitFor(() => expect(data.size).toBe(0));
});

test("edit JD, resume and difficulty, then reuse saved materials", async () => {
  const { user, click, data } = setup();
  await click("模拟面试");
  await user.type(await screen.findByLabelText("公司"), "某公司");
  await user.type(screen.getByLabelText(/目标岗位/), "开发");
  await user.type(screen.getByLabelText("面试轮次"), "复试");
  await user.type(screen.getByLabelText("岗位 JD *"), "接口测试");
  await user.type(screen.getByLabelText("候选人简历 *"), "测试平台");
  await user.selectOptions(screen.getByLabelText("面试重点"), "项目深挖");
  await user.selectOptions(screen.getByLabelText("难度"), "深入");
  await user.clear(screen.getByLabelText("主问题数量"));
  await user.type(screen.getByLabelText("主问题数量"), "3");
  await click("仅当前材料");
  await click("核对项目与考点");
  await screen.findByText(/3 道主问题/);
  await click("模拟面试");
  await user.selectOptions(
    await screen.findByLabelText("复用资料"),
    Array.from(data.keys())[0],
  );
  await screen.findByDisplayValue("测试平台");
  const files = document.querySelectorAll<HTMLInputElement>("input[type=file]");
  for (const file of files)
    await user.upload(file, new File(["text"], "test.md"));
  await waitFor(() =>
    expect(
      (screen.getByLabelText("岗位 JD *") as HTMLTextAreaElement).value,
    ).toBe(demoText),
  );
});
test("export from a multi-question selection without sending answers", async () => {
  const blobs: Blob[] = [];
  const revoke = vi.fn();
  Object.assign(URL, {
    createObjectURL: (blob: Blob) => {
      blobs.push(blob);
      return "blob:test";
    },
    revokeObjectURL: revoke,
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const { click, user } = setup();
  await click("题库");
  await user.click((await screen.findAllByRole("checkbox"))[0]);
  await click("导出题目");
  expect(blobs[0].type).toContain("markdown");
  await click("取消选择");
  await click("面试复盘");
  await user.type(await screen.findByLabelText("场次标题"), "技术面复盘");
  await user.type(screen.getByLabelText("整场面试原文"), "问：什么是队列？");
  await click("＋ 插入问答模板");
  await user.upload(document.querySelector("input[type=file]")!, [
    new File(["a"], "1.md"),
    new File(["b"], "2.md"),
  ]);
  await screen.findByText(/2.md/);
  await user.click(screen.getAllByLabelText("上移")[1]);
  await click("移除");
  expect(screen.queryByText(/2.md/)).toBeNull();
  await click("提取整场问答");
  await click("确认整场，开始复盘");
  await click("导出报告");
  expect(blobs).toHaveLength(2);
});
