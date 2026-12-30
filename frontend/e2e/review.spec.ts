import { test, expect, type Page } from "@playwright/test";

function buttons(page: Page) {
  return (name: string) =>
    page.getByRole("button", { name, exact: true }).first().click();
}
async function fits(page: Page) {
  await expect(page.locator("body")).toHaveJSProperty(
    "scrollWidth",
    page.viewportSize()!.width,
  );
}
async function remove(page: Page) {
  page.once("dialog", (d) => d.accept());
  await buttons(page)("删除场次");
  await expect(page.getByRole("heading", { name: "工作台" })).toBeVisible();
}
test("import a complete interview, correct one answer and inspect its trace", async ({
  page,
}, info) => {
  const click = buttons(page);
  await page.goto("/");
  await expect(page.getByText("用完整示例体验复盘")).toBeVisible();
  await fits(page);
  await page.screenshot({ path: "test-results/" + info.project.name + ".png" });
  await click("导入整场面试");
  const text =
    Array.from(
      { length: 12 },
      (_, i) =>
        "问：缓存更新方式" +
        i +
        "？\n" +
        (i < 10 ? "答：过期就能立即更新。\n" : "") +
        (i < 4 ? "追问：如果失败呢？\n补答：有日志。\n" : ""),
    ).join("") + "面试结果：通过";
  await page.locator("input[type=file]").setInputFiles({
    name: "questions.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(text),
  });
  const model = page.getByRole("checkbox", { name: /使用大模型/ });
  await expect(model).toBeChecked();
  await model.uncheck();
  await click("提取整场问答");
  await expect(page.getByText("12 道主问题")).toBeVisible();
  await expect(page.getByText("4 题含追问")).toBeVisible();
  await expect(page.getByText("2 题缺答")).toBeVisible();
  await fits(page);
  await click("原文 L2");
  await click("确认整场，开始复盘");
  await expect(page.getByText("整场报告 · v1")).toBeVisible();
  await expect(page.getByText("面试结果 · 通过")).toBeVisible();
  await fits(page);
  await page.screenshot({
    path: "test-results/" + info.project.name + "-detail.png",
  });
  await click("展开参考答案");
  await expect(page.getByText(/TTL 只能/)).toBeVisible();
  await click("修订原答");
  await page.getByLabel("修订后的回答").fill("删除失败时，采用有上限的重试");
  await click("确认归属并重评");
  await expect(page.getByText("整场报告 · v2")).toBeVisible();
  await click("本题链路");
  await expect(
    page.locator("summary").filter({ hasText: "逐题复盘" }),
  ).toHaveCount(2);
  await fits(page);
  await click("返回第 1 题");
  await click("查看链路");
  await expect(
    page.locator("summary").filter({ hasText: "文档接收与文本抽取" }),
  ).toHaveCount(1);
  await click("返回场次");
  await remove(page);
});

test("resume-based paper, hidden answers, autosave and multiselect", async ({
  page,
}, info) => {
  const click = buttons(page);
  await page.goto("/");
  await click("创建模拟面试");
  await click("填入示例");
  await fits(page);
  await expect(
    page.getByRole("button", { name: "目标公司同岗" }),
  ).toHaveAttribute("aria-pressed", "true");
  await click("仅当前材料");
  await click("核对项目与考点");
  await expect(page.getByLabel("项目 1")).toHaveValue("智能问答平台");
  await expect(page.getByLabel("项目 2")).toHaveValue("订单履约系统");
  await page.getByRole("checkbox", { name: /使用大模型/ }).uncheck();
  await click("生成 10 道题和答案");
  await expect(page.getByText(/智能问答平台.*向量召回/)).toBeVisible();
  await expect(page.getByRole("button", { name: "展开参考答案" })).toHaveCount(
    10,
  );
  await fits(page);
  await page.screenshot({
    path: "test-results/" + info.project.name + "-mock.png",
  });
  await page
    .getByRole("button", { name: "展开参考答案" })
    .nth(3)
    .press("Enter");
  await expect(page.locator(".advice")).toHaveCount(1);
  await expect(page.getByText(/已预习/).last()).toContainText("04");
  await page.reload();
  await expect(page.getByRole("button", { name: "展开参考答案" })).toHaveCount(
    10,
  );
  await click("开始整场模拟");
  for (let i = 1; i <= 6; i++)
    await page.getByLabel("第 " + i + " 题回答").fill("回答 " + i);
  for (const i of [6, 7])
    await page
      .locator("#question" + i)
      .getByRole("button", { name: "跳过" })
      .click();
  await click("保存并退出");
  await page.getByRole("button", { name: /云杉科技.*作答中/ }).click();
  await expect(page.getByLabel("第 6 题回答")).toHaveValue("回答 6");
  await expect(page.getByRole("button", { name: "取消跳过" })).toHaveCount(2);
  await click("展开参考答案");
  await click("结束并交卷");
  await expect(page.getByText(/已答 6 题.*已看答案 2/)).toBeVisible();
  await click("确认交卷");
  await expect(page.getByText("整场报告 · v1")).toBeVisible();
  await click("加入待加强");
  await expect(page.getByText("移出待加强")).toBeVisible();
  await click("题库");
  await page.getByRole("checkbox").first().check();
  await page.getByRole("checkbox").last().check();
  await click("组成新题单");
  await expect(page.getByText("整套题单 · 2 题")).toBeVisible();
  await remove(page);
  await page.getByRole("button", { name: /云杉科技.*已完成/ }).click();
  await remove(page);
});

test("web outage and a failed evaluation can be recovered from trace", async ({
  page,
}, info) => {
  const click = buttons(page);
  await page.goto("/");
  await click("模拟面试");
  await click("填入示例");
  await click("同类岗位");
  await click("搜索面经并核对项目");
  await expect(page.getByText(/搜索未完成/)).toBeVisible();
  await page.getByRole("checkbox", { name: /使用大模型/ }).uncheck();
  await click("生成 10 道题和答案");
  await click("开始整场模拟");
  await page.getByLabel("第 1 题回答").fill("验证");
  await page.getByLabel("第 7 题回答").fill("retry-" + info.project.name);
  await page.getByRole("checkbox", { name: /使用大模型/ }).check();
  await click("结束并交卷");
  await click("确认交卷");
  await expect(
    page.getByRole("button", { name: "只重试失败题" }),
  ).toBeVisible();
  await click("查看链路");
  await page.getByText("仅异常").click();
  await expect(page.locator("summary")).toHaveCount(2);
  await page.locator("summary").filter({ hasText: "第 7 题" }).click();
  await fits(page);
  await page.getByRole("button", { name: /返回第 7 题并查看/ }).click();
  await click("只重试失败题");
  await expect(page.getByText("整场报告 · v2")).toBeVisible();
  await click("查看链路");
  await expect(
    page.locator("summary").filter({ hasText: "第 7 题 · 逐题复盘" }),
  ).toHaveCount(2);
  await expect(
    page.locator("summary").filter({ hasText: "第 1 题 · 逐题复盘" }),
  ).toHaveCount(1);
  await click("返回场次");
  await remove(page);
});
