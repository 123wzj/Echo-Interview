import { test, expect } from "@playwright/test";

test("create, reload, retry and delete a local answer", async ({
  page,
}, info) => {
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto("/");
  await expect(page.getByText("示例", { exact: true })).toHaveCount(3);
  await expect(page.locator("body")).toHaveJSProperty(
    "scrollWidth",
    page.viewportSize()!.width,
  );
  await page.screenshot({
    path: "test-results/" + info.project.name + ".png",
    fullPage: false,
  });
  await click("新建复盘");
  await page.getByLabel("面试标题").fill("测试面试");
  await page.getByLabel("面试官的问题").fill("如何验证？");
  await page.getByLabel("我的回答").fill("看日志");
  await click("保存并查看复盘");
  await expect(page.getByText("原文节选「看日志」")).toBeVisible();
  await page.screenshot({
    path: "test-results/" + info.project.name + "-detail.png",
  });
  await page.reload();
  await page.getByRole("button", { name: /测试面试/ }).click();
  await click("重新练习");
  await page.getByLabel("我的回答").fill("因为要验证结果，所以重放请求。");
  await click("保存并查看复盘");
  await expect(page.getByText("检测到原因和结果相关的表达。")).toBeVisible();
  await click("删除");
  await click("确认永久删除");
  await click("面试复盘");
  await page.getByRole("button", { name: /测试面试/ }).click();
  await click("删除");
  await click("确认永久删除");
  await expect(page.getByText("0 条")).toBeVisible();
  await click("练习题库");
  await page.getByLabel("搜索").fill("缓存");
  await expect(page.getByText("1 道")).toBeVisible();
  await click("模拟面试");
  await click("换一题");
  await click("开始练习");
  await expect(page.getByRole("dialog")).toContainText("缓存删除失败");
  await click("关闭");
});
