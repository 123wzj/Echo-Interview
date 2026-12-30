import httpx

from tools.aicr import review


def test_no_key_or_sensitive_material_never_leaves():
    def fail(*args, **kwargs):
        raise AssertionError("Unexpected model call")

    assert "Skipped" in review("source", {}, fail)
    assert "No diff" in review("example", {"SILICONFLOW_API_KEY": "example"}, fail)
    assert "No diff" in review('password="example-only"', {}, fail)


def test_advisory_output():
    def reply(url, **kw):
        assert url == "https://model.invalid/v1/chat/completions"
        assert kw["json"]["model"] == "test-model"
        assert len(kw["json"]["messages"][1]["content"]) == 12000
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"message": {"content": "test-credential\u001b"}}]},
        )

    result = review(
        "a" * 13000,
        {
            "LLM_API_KEY": "test-credential",
            "LLM_MODEL": "test-model",
            "LLM_BASE_URL": "https://model.invalid/v1",
        },
        reply,
    )
    assert "Partial" in result and "test-credential" not in result and "\u001b" not in result
