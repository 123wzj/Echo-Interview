import { expect, test } from "vitest";
import { traceparent, filterItems } from "./api";

test("creates an independent W3C context per request", () => {
  expect(traceparent()).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  expect(traceparent()).not.toEqual(traceparent());
});
test("search by title or prompt", () => {
  const items = [{ title: "后端开发", prompt: "Redis 如何重试" }];
  expect(filterItems(items, " redis ")).toEqual(items);
  expect(filterItems(items, "开发")).toEqual(items);
  expect(filterItems(items, "设计")).toEqual([]);
});
