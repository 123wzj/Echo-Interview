"""Local-only file ingestion, speaker grouping and source anchors."""

import re
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from fastapi import HTTPException, UploadFile


def read_document(file: UploadFile) -> str:
    suffix = Path(file.filename or "").suffix.lower()
    raw = file.file.read(8_388_609)
    if len(raw) > 8_388_608:
        raise HTTPException(413, "单个文档不得超过 8 MiB。")
    try:
        if suffix == ".pdf":
            from pypdf import PdfReader

            reader = PdfReader(BytesIO(raw))
            if reader.is_encrypted:
                raise HTTPException(422, "PDF 已加密，请解密后导入。")
            if len(reader.pages) > 100:
                raise HTTPException(413, "PDF 最多 100 页。")
            pages = [(page.extract_text() or "").strip() for page in reader.pages]
            text = "\n\n".join(f"【第 {i} 页】\n{x}" for i, x in enumerate(pages, 1) if x)
        elif suffix == ".docx":
            from docx import Document
            from docx.table import Table

            with ZipFile(BytesIO(raw)) as archive:
                if sum(f.file_size for f in archive.infolist()) > 32_000_000:
                    raise HTTPException(413, "文档解压后过大，请拆分。")
            doc = Document(BytesIO(raw))
            lines = []
            for block in doc.iter_inner_content():
                if isinstance(block, Table):
                    for row in block.rows:
                        cells = [c.text for c in row.cells]
                        if len(cells) == 2 and cells[0].strip() not in ("题目", "问题"):
                            lines.extend(["问：" + cells[0], "答：" + cells[1]])
                        else:
                            lines.append(" ".join(cells))
                else:
                    lines.append(block.text)
            text = "\n".join(lines)
        elif suffix in (".md", ".markdown", ".txt"):
            try:
                text = raw.decode("utf-8-sig")
            except UnicodeDecodeError:
                text = raw.decode("gb18030")
            if "\0" in text:
                raise ValueError
        else:
            raise HTTPException(415, "支持 PDF、DOCX、Markdown 和 TXT。")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(422, "文件无法读取，请检查格式或粘贴原文。") from None
    if not text.strip():
        raise HTTPException(422, "未找到文字。扫描件请先 OCR，或直接粘贴内容。")
    if len(text) > 80000:
        raise HTTPException(413, "文档超过 8 万字，请拆分后导入。")
    return text.strip()


def redact(text: str) -> str:
    text = re.sub(r"[\w.+-]+@[\w.-]+|\b1\d{10}\b|https?://\S+", "[已隐藏]", text)
    return re.sub(r"(?m)^(姓名|电话|地址|联系方式|身份证|微信|邮箱)\s*[:：].*$", "[已隐藏]", text)


def projects(text: str) -> list[str]:
    candidates = []
    lines = [x.strip(" \t#*-•") for x in redact(text).splitlines()]
    in_section = False
    for x in lines:
        if not x or x.startswith(("【", "[已隐藏]")):
            continue
        if x in ("项目经历", "实践经历", "项目经验", "个人项目", "项目经验：", "项目经历："):
            in_section = True
            continue
        if x in ("教育背景", "工作经历", "技能", "专业技能", "自我评价"):
            in_section = False
        label = re.match(
            r"^(?:项目(?:名称|[一二三四五六\d])?|Project\s*\d*)\s*[:：]\s*(.+)", x, re.I
        )
        if (
            label
            or (
                in_section
                and len(x) < 46
                and not re.match(
                    "负责|使用|基于|实现|技术栈|职责|工作|参与|优化|设计|开发|主导|描述|成果|项目描述",
                    x,
                )
                and not re.search("[。，；]", x)
            )
            or not re.match("负责|使用|基于|实现|技术栈|职责|工作|参与|优化|设计|开发|主导", x)
            and re.search(
                r"(系统|平台|助手|工具|服务|引擎|商城|项目|客户端|小程序)(?:[（( ｜|]|$)", x
            )
        ):
            title = (label[1] if label else x).strip()[:55]
            if title and title not in candidates:
                candidates.append(title)
    if not candidates:
        candidates = [x[:60] for x in lines if re.search("负责|实现|项目|开发|设计|优化", x)][:2]
    return list(dict.fromkeys(candidates))[:8]


def result_from(text: str) -> str:
    match = re.search(
        r"(?:面试结果|面试结论|最终结果|结果)\s*[:：]\s*(未通过|通过|待定|未知)", text
    )
    if match:
        return match[1]
    stage = re.search(r"(?m)^\s*(未通过|通过)(?:[一二三四五终初]面|面试)\s*[。!！]?$", text)
    return stage[1] if stage else "未知"


def parse(text: str) -> list[dict]:
    items = []
    item = None
    field = ""
    lines = text.splitlines()
    for n, line in enumerate(lines, 1):
        if re.match(
            r"^(【|面试结果|最终结果|面试结论|结果[:：]|公司[:：]|时间[:：]|(?:未通过|通过)(?:[一二三四五终初]面|面试)\s*[。!！]?$)",
            line.strip(" #*"),
        ):
            continue
        for part in re.split(
            r"(?<=[？?。！\s])(?=(?:答|回答|A\d*|我|候选人|追问|面试官)\s*[:：])", line
        ):
            s = re.sub(r"^[\s*#>•-]+", "", part.replace("**", "")).strip()
            if not s:
                continue
            tag = re.match(
                r"^(?:\[\d+:\d+(?::\d+)?\]\s*)?(面试官(?:\d+)?|问|问题\s*\d*|Q\s*\d*|追问(?:\d+)?|候选人|应聘者|我|答|回答|补答|A\s*\d*|面试官反馈|点评|参考答案|反问)\s*[:：、.]\s*(.*)$",
                s,
                re.I,
            )
            numbered = re.match(r"^(?:第\s*\d+\s*题|[Qq]?\d{1,3})\s*[.、)）:：]\s*(.+)", s)
            role = tag[1].lower() if tag else ""
            body = tag[2].strip() if tag else s
            if role in ("面试官反馈", "点评", "参考答案", "反问"):
                field = "note"
            elif role.startswith("追问") or (
                role.startswith("面试官")
                and body.startswith(("追问", "那", "如果", "具体", "为什么这样", "还有呢"))
                and item
            ):
                field = "follow"
            elif role.startswith(("答", "a", "候选", "应聘", "我", "回答", "补答")):
                field = "answer"
            elif (
                tag
                or (
                    numbered
                    and (
                        field != "answer"
                        or s.endswith(("？", "?"))
                        or s.lower().startswith("q")
                        or (
                            n < len(lines)
                            and re.match(r"^\s*(答|回答|我|A\d*|候选人)\s*[:：]", lines[n], re.I)
                        )
                    )
                )
                or s.endswith(("？", "?"))
            ):
                if not tag and numbered:
                    body = numbered[1]
                item = {
                    "prompt": body,
                    "answer": "",
                    "follow": "",
                    "line": n,
                    "note": "",
                    "uncertain": False,
                }
                items.append(item)
                field = "prompt"
                continue
            elif not item:
                continue
            elif field == "prompt":
                field = "answer"
                item["uncertain"] = True
            if item and field:
                item[field] = (item[field] + "\n" + body).strip()
    return items
