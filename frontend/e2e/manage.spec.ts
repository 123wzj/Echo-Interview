import { test, expect } from "@playwright/test";

test("保存简历快照、管理记忆与 Agent 配置", async ({ page }, info) => {
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const nav = async (name: string) => {
    if (info.project.name === "mobile") await click("更多");
    await click(name);
  };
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
  await page.goto("/");
  await nav("简历管理");
  await click("新建简历");
  const file = page.locator("dialog input[type=file]");
  await file.setInputFiles({
    name: "工程师.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("## 项目经历\n### 订单平台\n负责缓存设计"),
  });
  await expect(page.getByLabel("简历名称")).toHaveValue("工程师");
  await page.getByLabel("目标岗位").fill("后端开发");
  await click("保存简历");
  await click("另存新版本");
  await page.getByLabel("简历正文").fill("项目经历\n支付平台\n负责回调重试");
  await click("保存简历");
  await expect(page.getByLabel("切换版本")).toHaveValue("2");
  await page.reload();
  await page.getByRole("button", { name: /工程师.*后端开发/ }).click();
  await page.getByLabel("切换版本").selectOption("1");
  await expect(page.locator(".resumeText")).toContainText("订单平台");
  await snap("resume");
  await click("用此版本模拟");
  await expect(page.getByPlaceholder(/粘贴简历/)).toHaveValue(/订单平台/);
  await nav("记忆管理");
  await click("添加记忆");
  await page.getByLabel("记忆内容").fill("先问项目选型，再问失败恢复");
  await click("保存记忆");
  await click("暂停");
  await click("恢复");
  await expect(
    page.locator(".pill").filter({ hasText: "使用中" }),
  ).toBeVisible();
  await snap("memory");
  await click("遗忘");
  await expect(page.getByText("先问项目选型，再问失败恢复")).toHaveCount(0);
  await nav("MCP 与 Skill");
  const tool = page.locator(".manageRow").filter({ hasText: "read_job" });
  await tool.getByRole("button").click();
  await expect(tool.getByRole("button")).toHaveText("已停用");
  await page.reload();
  await tool.getByRole("button", { name: "已停用" }).click();
  await expect(tool.getByRole("button")).toHaveText("已启用");
  await snap("tools");
  await click("Skill 技能");
  await click("添加 Skill");
  await file.setInputFiles({
    name: "SKILL.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("追问指标基线"),
  });
  await expect(page.getByLabel("技能指令")).toHaveValue("追问指标基线");
  await page.getByLabel("生效阶段").selectOption("follow");
  await click("保存配置");
  await click("已启用");
  await expect(page.getByText("已停用")).toBeVisible();
  await click("删除SKILL.md");
  await expect(page.getByText("追问指标基线")).toHaveCount(0);
  await click("MCP 服务");
  await click("添加 MCP");
  await page.getByLabel("服务地址").fill("http://localhost");
  await click("连接并发现工具");
  await expect(page.getByRole("alert")).toContainText("无法发现");
  await click("关闭");
  await nav("简历管理");
  await page.getByRole("button", { name: /工程师.*后端开发/ }).click();
  await click("删除全部版本");
  await expect(page.getByText("尚未保存简历")).toBeVisible();
});
