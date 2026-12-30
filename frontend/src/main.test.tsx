// @vitest-environment jsdom
import { test, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "./main";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const dialog = HTMLDialogElement.prototype;
  Object.assign(dialog, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  vi.stubGlobal("scrollTo", vi.fn());
  Object.defineProperty(dialog, "scrollTo", {
    value: vi.fn(),
    configurable: true,
  });
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/health")
      return Response.json({ chat_configured: true, search_configured: true });
    if (path === "/api/topics/search") return Response.json([1, 0]);
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      return Response.json({
        ...body,
        id: "x",
        trace_id: "test-id",
        policy_version: "ai-review-v1",
        created_at: new Date().toISOString(),
        evidence: body.answer,
        finding: "验证提示",
        suggestion: "结合实际情况",
      });
    }
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetcher);
  render(<App />);
  return { user: userEvent.setup(), fetcher };
}
test("new answer, explicit opt-in, retry and delete", async () => {
  const { user, fetcher } = setup();
  const click = async (name: string) =>
    user.click(screen.getByRole("button", { name }));
  await screen.findByText(/今日一练/);
  await click("新建复盘");
  const checkbox = (await screen.findByRole("checkbox")) as HTMLInputElement;
  expect(checkbox.checked).toBe(false);
  await user.click(checkbox);
  await user.type(screen.getByLabelText("面试标题"), "开发");
  await user.type(screen.getByLabelText("面试官的问题"), "问题");
  await user.type(screen.getByLabelText("我的回答"), "原文");
  await click("保存并查看复盘");
  await screen.findByText("验证提示");
  expect(fetcher.mock.calls.at(-1)?.[1]?.body).toContain('"use_ai":true');
  await click("重新练习");
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(
    false,
  );
  await user.type(screen.getByLabelText("我的回答"), "第二次");
  await click("保存并查看复盘");
  await click("删除");
  await click("确认永久删除");
  await click("面试复盘");
  await screen.findByText("0 条");
});
test("search submits only on request and users can practice a result", async () => {
  const { user, fetcher } = setup();
  await user.click(screen.getByText("进入题库"));
  await user.type(screen.getByRole("searchbox"), "缓存");
  expect(fetcher.mock.calls.some(([path]) => path.includes("search"))).toBe(
    false,
  );
  await user.click(await screen.findByText("语义检索"));
  await screen.findByText("2 道");
  await user.click(screen.getByText("技术原理"));
  await user.click(screen.getByLabelText("关闭"));
  await user.click(screen.getByText("模拟面试"));
  await user.click(screen.getByText("换一题"));
  await user.click(screen.getByText("开始练习"));
  await screen.findByRole("dialog");
});
