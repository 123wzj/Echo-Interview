import { test, expect } from "@playwright/test";
test("从公司面经到多轮面试、自动记忆和链路", async ({ page }, info) => {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const snap = async (name: string) => {
    await expect(page.locator("body")).toHaveJSProperty(
      "scrollWidth",
      page.viewportSize()!.width,
    );
    await page.screenshot({
      path: "test-results/" + info.project.name + "-" + name + ".png",
    });
  };
  page.on("dialog", (d) => d.accept());
  await page.goto("/#agents");
  await page.getByLabel("角色 Prompt").fill("优先询问项目的落地情况");
  await page.getByLabel("输入单价").fill("1");
  await click("保存角色配置");
  await expect(page.getByText("已保存，下次运行生效。")).toBeVisible();
  await snap("profiles");
  await click("复盘教练");
  await expect(page.getByLabel("角色 Prompt")).toHaveValue("");
  await page.goto("/#bank/experiences");
  await click("导入面经");
  await page.getByLabel("面试公司").fill("云杉");
  await page.getByLabel("应聘岗位").fill("后端");
  await page.locator("input[type=file]").setInputFiles({
    name: "三轮面经.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "技术一面\n1. 缓存一致性？\n追问：如何验证？\n技术二面\n1. 设计订单队列\n综合面\n1. 如何协调需求？",
    ),
  });
  await expect(page.getByText("3 轮 · 3 题")).toBeVisible();
  await click("保存全部面经");
  await expect(page.getByText(/已处理 1 份/)).toBeVisible();
  await snap("bank");
  await click("选择本轮");
  await click("开始专项练习");
  await click("开始整场模拟");
  await page.getByLabel("第 1 题回答").fill("缓存更新");
  await click("继续追问");
  await page.getByLabel("第 1 题补答 1").fill("先做对照实验");
  await click("继续追问");
  await page.getByLabel("第 1 题补答 2").fill("核对基线");
  await click("保存并退出");
  await page.getByRole("button", { name: /面经专项.*作答中/ }).click();
  await expect(page.getByLabel("第 1 题补答 1")).toHaveValue("先做对照实验");
  await expect(page.getByLabel("第 1 题补答 2")).toHaveValue("核对基线");
  await snap("turns");
  await click("结束并交卷");
  await click("确认交卷");
  await expect(page.getByText("补答 · 核对基线")).toBeVisible();
  await click("查看本场记忆");
  await expect(page.getByText(/保存于/)).toBeVisible();
  await click("修改");
  await page.getByLabel("记忆内容").fill("练习缓存一致性");
  await click("保存记忆");
  await page.getByText(/面经专项.*第 1 题/).click();
  await click("回到原答");
  await click("查看链路");
  await page.locator("summary").filter({ hasText: "逐题复盘" }).first().click();
  await expect(
    page
      .locator("details[open]")
      .getByText(/上下文组成/)
      .first(),
  ).toBeVisible();
  await snap("tree");
  await click("返回场次");
  await click("删除场次");
  await expect(
    page.getByRole("heading", { name: "工作台", exact: true }),
  ).toBeVisible();
  await page.goto("/#bank/experiences");
  await click("删除面经");
  await expect(page.getByText(/暂无匹配面经/)).toBeVisible();
});
