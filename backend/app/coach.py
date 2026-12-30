from dataclasses import dataclass


@dataclass(frozen=True)
class Feedback:
    finding: str
    suggestion: str
    evidence: str


class OfflineCoach:
    """Small deterministic adapter for the UI, never assigns a skill score."""

    version = "expression-demo-v1"

    def evaluate(self, answer: str) -> Feedback:
        evidence = answer[:100]
        if not any(marker in answer for marker in ("因为", "原因", "为了", "考虑到", "由于")):
            return Feedback(
                "没有检测到常见的原因说明词。",
                "试着补一句你为什么这样做，以及当时有哪些限制。如果已经解释过，可以保留原来的说法。",
                evidence,
            )
        if not any(marker in answer for marker in ("结果", "验证", "最终", "通过测试")):
            return Feedback(
                "检测到原因说明词，未检测到常见的结果说明词。",
                "可以补充你如何验证结果。没有可靠数据时，说明验证方法即可。",
                evidence,
            )
        return Feedback(
            "检测到原因和结果相关的表达。",
            "换一个约束条件，再说明你的方案需要怎样调整。",
            evidence,
        )
