// @vitest-environment jsdom
import { test, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  Memories,
  Resumes,
  ResumePicker,
  Extensions,
  PlanExtras,
} from "./manage";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});
function setup() {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  vi.stubGlobal("confirm", () => true);
  const resume = {
    id: "a",
    role: "后端",
    title: "社招",
    updated: "2026-01-01",
    body: "缓存",
    projects: ["订单"],
    version: 1,
  };
  let resumes = [resume];
  const pending = {
    kind: "能力观察",
    id: "b",
    status: "active",
    source: "s",
    title: "后端面试",
    number: 1,
    quote: "原答",
    body: "没有指标",
    revision: 1,
  };
  let memories = [
    pending,
    {
      ...pending,
      kind: "面试偏好",
      id: "c",
      source: "",
      status: "active",
      body: "先问项目",
    },
  ];
  let extensions = [
    {
      id: "m",
      name: "搜索",
      kind: "mcp",
      enabled: true,
      stage: "generate",
      tool: "find",
      body: "https://example.org",
      revision: 2,
    },
  ];
  let enabled = true;
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    const [, , type, id] = url.split("/");
    const input = typeof init.body === "string" ? JSON.parse(init.body) : {};
    const del = init.method === "DELETE",
      post = init.method === "POST";
    if (type === "profiles") return Response.json({});
    if (type === "documents") return Response.json({ text: "文档示例" });
    if (type === "resumes") {
      if (del) resumes = [];
      if (post) {
        const item = { ...resume, ...input, version: resumes.length + 1 };
        resumes.unshift(item);
        return Response.json(item);
      }
      return Response.json(id ? resume : resumes);
    }
    if (type === "memories") {
      if (del) memories = memories.filter((x) => !id.startsWith(x.id + "?"));
      if (post)
        memories = [
          { ...pending, ...input, id: input.id || "new", source: "" },
          ...memories.filter((x) => x.id !== input.id),
        ];
      return Response.json(memories);
    }
    if (type === "capabilities") {
      if (id === "discover")
        return Response.json([
          { tool: "search", signature: "sig", uses_query: true },
        ]);
      if (id === "builtin") enabled = input.enabled;
      else if (post)
        extensions = [
          { ...input, id: input.id || "z", revision: 1 },
          ...extensions.filter((x) => x.id !== input.id),
        ];
      if (del)
        extensions = extensions.filter((x) => !id.startsWith(x.id + "?"));
      return Response.json({
        extensions,
        builtins: [{ name: "read_memory", enabled }],
      });
    }
    throw Error(url);
  });
  vi.stubGlobal("fetch", fetcher);
  const u = userEvent.setup();
  const click = async (name: string) =>
    u.click(await screen.findByRole("button", { name }));
  return { u, click, fetcher };
}
test("核对原答、暂停恢复、编辑与遗忘", async () => {
  const { u, click } = setup();
  render(<Memories />);
  await click("能力观察");
  await u.click(await screen.findByText(/后端面试/));
  await click("回到原答");
  expect(location.hash).toBe("#room/s/1");
  await click("修改");
  await u.type(screen.getByLabelText("记忆内容"), "基线");
  await click("保存记忆");
  await click("全部");
  await u.type(screen.getByRole("searchbox"), "基线");
  await click("暂停");
  await click("已暂停");
  await click("恢复");
  await click("全部");
  await click("遗忘");
  await waitFor(() => expect(screen.queryByText("没有指标基线")).toBeNull());
  await click("添加记忆");
  await u.selectOptions(screen.getByLabelText("类别"), "项目事实");
  await u.type(screen.getByLabelText("记忆内容"), "测试基线");
  await click("保存记忆");
  expect(await screen.findByText("测试基线")).toBeTruthy();
});
test("简历上传、版本切换和指定版本模拟", async () => {
  const { u, click } = setup();
  const v = render(<Resumes list={[]} />);
  await u.click(await screen.findByText("社招"));
  await click("另存新版本");
  await u.upload(
    screen.getByLabelText(/上传 PDF/),
    new File(["x"], "test.md", { type: "text/markdown" }),
  );
  await screen.findByDisplayValue("文档示例");
  await u.type(screen.getByLabelText("目标岗位"), "开发");
  await u.type(screen.getByLabelText("简历名称"), "版");
  await u.type(screen.getByLabelText("简历正文"), "正文");
  await click("保存简历");
  await screen.findByText("文档示例正文");
  await u.selectOptions(screen.getByLabelText("切换版本"), "1");
  await screen.findByText("缓存");
  await click("用此版本模拟");
  expect(location.hash).toBe("#mock/a/1");
  v.unmount();
  const apply = vi.fn();
  const picker = render(<ResumePicker chosen="a/1" apply={apply} />);
  await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
  await u.selectOptions(screen.getByLabelText("选择简历版本"), "a/1");
  await waitFor(() => expect(apply).toHaveBeenCalledTimes(2));
  picker.unmount();
  render(<Resumes list={[]} />);
  await u.type(screen.getByRole("searchbox"), "社招");
  await u.click(await screen.findByText("社招版"));
  await click("删除全部版本");
  await screen.findByText("没有匹配的简历");
  await click("新建简历");
  await click("关闭");
});
test("开关内置工具、编辑 Skill、绑定发现的 MCP", async () => {
  const { u, click } = setup();
  const view = render(<Extensions tab="builtin" />);
  await click("已启用");
  await click("已停用");
  await screen.findByText("已启用");
  view.rerender(<Extensions tab="program" />);
  await screen.findByText(/Tavily/);
  view.rerender(<Extensions tab="skill" />);
  await click("添加 Skill");
  await u.type(screen.getByLabelText("名称"), "追问");
  await u.selectOptions(screen.getByLabelText("生效阶段"), "follow");
  await u.type(screen.getByLabelText("技能指令"), "优先问验证方法");
  await click("保存配置");
  await click("编辑");
  await u.type(screen.getByLabelText("技能指令"), "和结果");
  await click("保存配置");
  await screen.findByText("优先问验证方法和结果");
  await click("已启用");
  await screen.findByText("已停用");
  await click("删除追问");
  await waitFor(() => expect(screen.queryByText("追问")).toBeNull());
  view.rerender(<Extensions tab="mcp" />);
  await click("添加 MCP");
  await u.type(screen.getByLabelText("名称"), "面经");
  await u.type(screen.getByLabelText("服务地址"), "https://example.org");
  await click("连接并发现工具");
  await u.click(await screen.findByRole("radio"));
  await click("保存配置");
  await screen.findByText("面经");
});
test("组卷使用指定版本的记忆和工具", async () => {
  const { u } = setup();
  const select = vi.fn(),
    bind = vi.fn();
  render(
    <PlanExtras ids={[]} tools={[]} select={select} bind={bind} query="开发" />,
  );
  await u.click(await screen.findByLabelText(/先问项目/));
  await u.click(await screen.findByLabelText(/搜索 · find/));
  expect(screen.getByText(/没有指标/)).toBeTruthy();
  expect(select).toHaveBeenCalledWith(["c@1"]);
  expect(bind).toHaveBeenCalledWith(["m@2"]);
});
