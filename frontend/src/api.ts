export type Draft = {
  title: string;
  prompt: string;
  answer: string;
  kind: "review" | "practice";
  use_ai?: boolean;
};
export type Review = Draft & {
  id: string;
  created_at: string;
  evidence: string;
  finding: string;
  suggestion: string;
  trace_id: string;
  policy_version: string;
};

export function randomId() {
  return crypto.randomUUID();
}

export function traceparent() {
  const hex = () => randomId().replaceAll("-", "");
  return "00-" + hex() + "-" + hex().slice(0, 16) + "-01";
}

export function api(): Promise<Review[]>;
export function api(
  method: "POST",
  body: Draft & { request_id: string },
): Promise<Review>;
export function api(
  method: "DELETE",
  body: undefined,
  id: string,
): Promise<void>;
export async function api(
  method = "GET",
  body?: Draft & { request_id: string },
  id = "",
): Promise<Review[] | Review | void> {
  const res = await fetch(
    "/api/reviews" + (id ? "/" + encodeURIComponent(id) : ""),
    {
      method,
      headers: {
        "Content-Type": "application/json",
        traceparent: traceparent(),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  );
  if (!res.ok)
    throw new Error(
      (res.status === 502
        ? "模型请求失败，请检查配置或切换到离线模式。"
        : "请求未完成，请检查本地服务。") +
        "追踪编号 " +
        (res.headers.get("X-Trace-Id") ?? "不可用"),
    );
  return res.status === 204 ? undefined : res.json();
}

export function filterItems<T extends Pick<Draft, "title" | "prompt">>(
  items: T[],
  query: string,
) {
  const key = query.trim().toLowerCase();
  return items.filter((r) =>
    (r.title + " " + r.prompt).toLowerCase().includes(key),
  );
}
