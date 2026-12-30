import json
import logging
from logging.handlers import RotatingFileHandler

from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import SpanProcessor, TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.trace import format_span_id, format_trace_id

from .config import Settings


class LocalSpans(SpanProcessor):
    """A local allowlist. Never serialize request data, span events or exceptions."""

    def __init__(self, cfg: Settings):
        cfg.log_dir.mkdir(exist_ok=True, parents=True)
        self.log = logging.Logger("interview", cfg.log_level)
        self.handler = RotatingFileHandler(
            cfg.log_dir / "events.jsonl", maxBytes=2_000_000, backupCount=3, encoding="utf-8"
        )
        self.log.addHandler(self.handler)

    def on_end(self, span):
        if span.context is None or span.start_time is None or span.end_time is None:
            return
        failed = not span.status.is_ok
        attrs = span.attributes
        event = {
            "timestamp_ns": span.start_time,
            "event": span.name,
            "level": "ERROR" if failed else "INFO",
            "trace_id": format_trace_id(span.context.trace_id),
            "span_id": format_span_id(span.context.span_id),
            "parent_id": format_span_id(span.parent.span_id) if span.parent else None,
            "elapsed_ms": round((span.end_time - span.start_time) / 1e6, 2),
            **{
                k: attrs[k]
                for k in ("http.status_code", "route", "policy_version", "error_type")
                if k in attrs
            },
        }
        self.log.log(logging.ERROR if failed else logging.INFO, json.dumps(event))

    def shutdown(self):
        self.handler.close()


def provider(cfg: Settings):
    sdk = TracerProvider(
        resource=Resource({"service.name": "interview-api"}), shutdown_on_exit=False
    )
    sdk.add_span_processor(LocalSpans(cfg))
    if cfg.otel_traces_exporter == "otlp":
        if cfg.app_env == "test" or not cfg.otel_exporter_otlp_endpoint.startswith("https://"):
            raise ValueError("OTLP requires an explicitly configured HTTPS endpoint outside tests")
        from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter

        exporter = OTLPSpanExporter(endpoint=cfg.otel_exporter_otlp_endpoint, timeout=3)
        sdk.add_span_processor(
            BatchSpanProcessor(exporter, max_queue_size=128, max_export_batch_size=32)
        )
    return sdk
