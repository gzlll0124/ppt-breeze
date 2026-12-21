"""Optional, read-only PDF text intake for ppt-breeze. Requires Python 3.9+ and pypdf."""
import argparse
from pathlib import Path
import re
import sys


def selection(spec, n):
    if not spec:
        if n > 120:
            raise ValueError("请用 --pages 选读不超过 120 页。")
        return range(1, n + 1)
    chosen = set()
    for part in spec.replace("，", ",").split(","):
        hit = re.fullmatch(r"(\d+)(?:-(\d+))?", part.strip())
        if not hit:
            raise ValueError("页码示例为 --pages 1,3-5")
        start, stop = int(hit[1]), int(hit[2] or hit[1])
        if not 1 <= start <= stop <= n or stop - start >= 120:
            raise ValueError("所选页码超出范围。")
        chosen.update(range(start, stop + 1))
        if len(chosen) > 120:
            raise ValueError("每次最多选读 120 页。")
    return sorted(chosen)


def main():
    parser = argparse.ArgumentParser(description="Read a PDF text layer into a page-numbered Markdown file.")
    parser.add_argument("file", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--pages")
    args = parser.parse_args()
    try:
        from pypdf import PdfReader
    except ImportError:
        raise SystemExit("提取 PDF 文字层需要 pypdf。请运行 python -m pip install pypdf 后重试。")
    if args.file.stat().st_size > 25 * 1024 * 1024:
        raise ValueError("请分章节导入小于 25 MiB 的文件。")
    result, missing, total = [], [], 0
    with args.file.open("rb") as fh:
        doc = PdfReader(fh)
        if doc.is_encrypted:
            raise ValueError("不从加密文档提取内容。请提供可使用的文字。")
        for i in selection(args.pages, len(doc.pages)):
            part = (doc.pages[i - 1].extract_text() or "").strip()
            if not part:
                missing.append(str(i))
                continue
            # Keep literal source text from being parsed as a ppt-breeze directive.
            part = re.sub(r"(?m)^[ \t]*(?=[#@]|---|\*\*\*)", "· ", part)
            page = f"## 第 {i} 页\n{part}\n@source PDF 第 {i} 页"
            total += len(page) + 2
            if total > 120000:
                raise ValueError("提取内容超过 12 万字符，请使用 --pages 分批选读。")
            result.append(page)
    if not result:
        raise ValueError("未找到文字层。扫描件须先做文字识别。")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8", newline="\n") as f:
        f.write("\n\n".join(result) + "\n")
    print(f"已提取 {len(result)} 页。请在原 PDF 中核对公式、双栏顺序、单位和图表。")
    if missing:
        print("未读到文字的原始页码", ", ".join(missing))


if __name__ == "__main__":
    try:
        main()
    except FileExistsError:
        sys.exit("目标已存在，请另选输出路径。")
    except (OSError, ValueError) as e:
        sys.exit(str(e))
    except Exception:
        sys.exit("无法完整读取该文档，未生成可用稿件。请核对格式或另存选定页。")
