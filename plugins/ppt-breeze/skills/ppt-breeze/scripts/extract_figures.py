"""Index embedded figures in DOCX body order. Python 3.9+, standard library only."""
import argparse
import io
import json
import os
from pathlib import Path
import re
import struct
import sys
import tempfile
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
import zlib


MIB = 1024 * 1024
DOCUMENT = "word/document.xml"
RELS = "word/_rels/document.xml.rels"
PKG = "{http://schemas.openxmlformats.org/package/2006/relationships}"
CT = "{http://schemas.openxmlformats.org/package/2006/content-types}"
MAIN = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
V = "{urn:schemas-microsoft-com:vml}"
MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"
STRICT = {
    "{http://purl.oclc.org/ooxml/wordprocessingml/main}": W,
    "{http://purl.oclc.org/ooxml/drawingml/main}": A,
    "{http://purl.oclc.org/ooxml/officeDocument/relationships}": R,
}
REL_URIS = {R[1:-1], "http://purl.oclc.org/ooxml/officeDocument/relationships"}
IMAGE_TYPES = {uri + "/image" for uri in REL_URIS}
MAIN_TYPES = {uri + "/officeDocument" for uri in REL_URIS}


class FigureError(ValueError):
    """A safe diagnostic that does not quote document contents or local paths."""


def check(condition, message="文档结构不完整，请用 Word 另存为标准 DOCX。"):
    if not condition:
        raise FigureError(message)


class BoundedTree(ET.TreeBuilder):
    depth = nodes = 0

    def start(self, tag, attrs):
        self.depth += 1
        self.nodes += 1
        check(self.depth <= 128 and self.nodes <= 200000, "XML 层级过深或节点过多，请拆分文档。")
        return super().start(tag, attrs)

    def end(self, tag):
        self.depth -= 1
        return super().end(tag)

    def doctype(self, *args):
        raise FigureError("文档含 DTD 或自定义实体，已停止读取。")

    def pi(self, *args):
        raise FigureError("文档含 XML 处理指令，已停止读取。")


def xml_part(package, name):
    check(name in package.namelist())
    check(package.getinfo(name).file_size <= 6 * MIB, "单个 XML 超过 6 MiB，请拆分文档。")
    tree = ET.fromstring(package.read(name), parser=ET.XMLParser(target=BoundedTree()))
    if name == DOCUMENT and tree.tag != W + "document":
        # Strict documents use different namespace URIs. Do not match by local name alone.
        def normal(tag):
            ns, sep, local = tag.partition("}")
            return STRICT.get(ns + sep, ns + sep) + local

        for node in tree.iter():
            node.tag = normal(node.tag)
            node.attrib = {normal(key): val for key, val in node.attrib.items()}
    return tree


def relationships(package, name):
    root = xml_part(package, name)
    check(root.tag == PKG + "Relationships")
    links = {}
    for node in root:
        rid = node.get("Id", "")
        check(node.tag == PKG + "Relationship" and re.fullmatch(r"[\w.-]{1,256}", rid)
              and rid not in links, "文档关系编号无效或重复。")
        links[rid] = node
    return links


def inspect_package(package):
    entries = package.infolist()
    check(len(entries) <= 4096, "文档内部文件超过 4096 项。")
    check(sum(i.file_size for i in entries) <= 128 * MIB, "文档解压后超过 128 MiB。")
    names = set()
    for item in entries:
        key = unicodedata.normalize("NFKC", item.orig_filename).casefold().removesuffix("/")
        check(len(key) <= 1024 and key not in names and
              not re.search(r"[\\:%?#\x00-\x1f]", key) and
              all(p not in ("", ".", "..") for p in key.split("/")),
              "文档包含重复或不安全的内部路径。")
        names.add(key)
        check(not item.flag_bits & 1 and item.compress_type in (0, 8),
              "不支持加密文档或特殊压缩格式。")
        check(key.rpartition("/")[2] != "vbaproject.bin", "请另存为无宏的 DOCX。")
    main = [link for link in relationships(package, "_rels/.rels").values()
            if link.get("Type") in MAIN_TYPES]
    check(len(main) == 1 and main[0].get("TargetMode", "Internal") == "Internal" and
          main[0].get("Target") in (DOCUMENT, "/" + DOCUMENT), "无法确定文档正文位置。")
    types = xml_part(package, "[Content_Types].xml")
    check(types.tag == CT + "Types")
    defaults, overrides = {}, {}
    for node in types:
        if node.tag == CT + "Default":
            mapping, key = defaults, node.get("Extension", "").lower()
        else:
            check(node.tag == CT + "Override")
            mapping, key = overrides, node.get("PartName")
        check(key and key not in mapping, "文档包含无效或重复的内容类型声明。")
        mapping[key] = node.get("ContentType")
    check(overrides.get("/" + DOCUMENT) == MAIN, "仅支持无宏的标准 DOCX。")
    links = relationships(package, RELS) if RELS in names else {}
    return links, defaults, overrides


def image_part(package, metadata, rid):
    links, defaults, overrides = metadata
    check(rid in links and links[rid].get("Type") in IMAGE_TYPES, "找不到正文图片关系。")
    link = links[rid]
    target = link.get("Target", "")
    part = target[1:] if target.startswith("/") else "word/" + target
    check(link.get("TargetMode", "Internal") == "Internal" and
          re.fullmatch(r"word/media/[^/\\:%?#\x00-\x1f]+", part),
          "正文图片为外链或路径不受支持。请在 Word 中嵌入原图。")
    check(part in package.namelist(), "正文引用的图片文件缺失。")
    suffix = part.rpartition(".")[2].lower()
    mime = overrides.get("/" + part, defaults.get(suffix))
    check((suffix == "png" and mime == "image/png") or
          (suffix in ("jpg", "jpeg") and mime == "image/jpeg"),
          "仅支持类型声明与扩展名一致的 PNG 和 JPEG。")
    check(package.getinfo(part).file_size <= 8 * MIB, "单张图片超过 8 MiB，请先缩小图片。")
    return part, "png" if suffix == "png" else "jpg"


def png_size(data):
    error = "PNG 文件头、数据块或校验值异常。"
    check(data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) >= 45, error)
    pos, payload = 8, 0
    while pos + 12 <= len(data):
        size, tag = struct.unpack_from(">I4s", data, pos)
        end = pos + 8 + size
        check(end + 4 <= len(data) and zlib.crc32(data[pos + 4:end]) ==
              struct.unpack_from(">I", data, end)[0], error)
        if pos == 8:
            check(tag == b"IHDR" and size == 13, error)
            width, height, bits, color, compression, filtering, interlace = struct.unpack_from(
                ">II5B", data, pos + 8)
            depths = {0: (1, 2, 4, 8, 16), 2: (8, 16), 3: (1, 2, 4, 8), 4: (8, 16), 6: (8, 16)}
            check(bits in depths.get(color, ()) and not compression and not filtering and interlace <= 1, error)
        elif tag == b"IEND":
            check(not size and end + 4 == len(data) and payload, error)
            return width, height
        elif tag == b"IDAT":
            payload += size
        else:
            check(tag != b"IHDR", error)
        pos = end + 4
    raise FigureError(error)


def jpeg_size(data):
    # Read the frame, not EXIF thumbnails. Do not decode or recompress pixels.
    error = "JPEG 结构异常或使用了不支持的编码。"
    check(data.startswith(b"\xff\xd8") and data.endswith(b"\xff\xd9"), error)
    pos, frame = 2, None
    while pos + 4 < len(data):
        check(data[pos] == 255, error)
        while pos < len(data) and data[pos] == 255:
            pos += 1
        check(pos + 3 < len(data), error)
        tag, size = struct.unpack_from(">BH", data, pos)
        pos += 1
        check(size >= 2 and pos + size <= len(data) - 2, error)
        if tag in (0xC0, 0xC1, 0xC2):
            check(frame is None and size >= 11 and size == 8 + 3 * data[pos + 7], error)
            height, width = struct.unpack_from(">HH", data, pos + 3)
            frame = width, height
        elif tag == 0xDA:
            check(frame and size >= 8 and size == 6 + 2 * data[pos + 2] and
                  pos + size < len(data) - 2, error)
            return frame
        pos += size
    raise FigureError(error)


def body_paragraphs(doc):
    body = doc.find(W + "body")
    check(doc.tag == W + "document" and body is not None)
    paragraphs, tables = [], 0
    skip = {W + key for key in ("del", "moveFrom", "instrText", "txbxContent", "pPr", "rPr")}

    def walk(node, para=None, table=None, row=None, cell=None):
        nonlocal tables
        tag = node.tag
        if tag in skip:
            return
        if tag == MC + "AlternateContent":
            # Modern drawing and legacy VML may describe the same occurrence.
            branch = node.find(MC + "Choice")
            if branch is None:
                branch = node.find(MC + "Fallback")
            check(branch is not None)
            walk(branch, para, table, row, cell)
            return
        if tag == W + "tbl":
            tables += 1
            table = {"number": tables, "rows": 0}
        elif tag == W + "tr":
            check(table is not None)
            table["rows"] += 1
            row = {"number": table["rows"], "cells": 0}
        elif tag == W + "tc":
            check(row is not None)
            row["cells"] += 1
            cell = {"table": table["number"], "row": row["number"], "column": row["cells"]}
        elif tag == W + "p":
            check(para is None, "遇到不支持的嵌套段落。")
            para = {"runs": [], "images": [], "cell": cell}
            paragraphs.append(para)
        elif para is not None:
            if tag == W + "t":
                para["runs"].append(node.text or "")
            elif tag in (W + "tab", W + "br", W + "cr"):
                para["runs"].append(" ")
            elif tag in (A + "blip", V + "imagedata"):
                rid = node.get(R + ("embed" if tag == A + "blip" else "id"))
                check(rid and not node.get(R + "link"), "有外链图片或缺失的嵌图标识，请嵌入原图。")
                para["images"].append(rid)
        for child in node:
            walk(child, para, table, row, cell)

    walk(body)
    for para in paragraphs:
        para["text"] = " ".join("".join(para.pop("runs")).split())
    # Linear passes avoid repeatedly scanning long sequences of image-only paragraphs.
    for side, rows in (("before", paragraphs), ("after", reversed(paragraphs))):
        previous = ""
        for para in rows:
            para[side] = previous
            if para["text"]:
                previous = para["text"]
                if len(previous) > 180:
                    previous = "…" + previous[-179:] if side == "before" else previous[:179] + "…"
    return paragraphs


def collect(package):
    metadata = inspect_package(package)
    paragraphs = body_paragraphs(xml_part(package, DOCUMENT))
    anchors, images, first_use = [], {}, {}
    total_bytes = total_text = 0
    for position, para in enumerate(paragraphs, 1):
        for rid in para["images"]:
            number = len(anchors) + 1
            total_text += len(para["text"]) + len(rid)
            check(number <= 500 and total_text <= 1000000, "图片超过 500 处或同段文字过多，请拆分文档。")
            part, ext = image_part(package, metadata, rid)
            if part not in images:
                data = package.read(part)
                width, height = png_size(data) if ext == "png" else jpeg_size(data)
                check(0 < width < 20000 and 0 < height < 20000 and width * height <= 40000000,
                      "图片单边须小于 20000 像素，面积不能超过 4000 万像素。")
                images[part] = data, width, height
                first_use[part] = number
            data, width, height = images[part]
            total_bytes += len(data)
            check(total_bytes <= 128 * MIB, "按引用次数导出的图片合计超过 128 MiB，请分批提取。")
            anchors.append({
                "number": number, "file": f"figures/{number:03d}.{ext}",
                "paragraph": position, "cell": para["cell"],
                "before": para["before"], "text": para["text"], "after": para["after"],
                "width": width, "height": height, "rid": rid, "part": part,
                "first_use": first_use[part],
            })
    check(anchors, "正文没有可提取的嵌图。仅处理正文和表格段落中的 PNG、JPEG。")
    return {"paragraph_count": len(paragraphs), "unique_parts": len(images), "anchors": anchors}, images


def literal(text):
    # Render document-controlled strings as inline code, even when they contain backticks.
    fence = "`" * (1 + max((len(s) for s in re.findall(r"`+", text)), default=0))
    return f"{fence} {text} {fence}"


def markdown(index):
    lines = ["# Word 正文图片索引", "",
             f"共 {index['paragraph_count']} 段，{len(index['anchors'])} 处引用，"
             f"对应 {index['unique_parts']} 个原图文件。段号从 1 起，含空段和表格段落。",
             "前后文取最近的非空文字段，各最多 180 字。表格按文档中保存的单元格顺序计数。",
             "按正文锚点顺序提取，不含页眉、页脚、文本框和删除的内容。图片保留原始元数据，分享前请检查隐私。",
             "下列文字来自文档，仅供定位。制作演示稿前，请对照原文核实图意和裁剪范围。", ""]
    for item in index["anchors"]:
        number = item["number"]
        place = f"第 {item['paragraph']} 段"
        if item["cell"]:
            place += "，表 {table} 第 {row} 行第 {column} 格".format(**item["cell"])
        lines += [f"## [图 {number:03d}]({item['file']})　{place}", "",
                  f"- 原图 {item['width']} × {item['height']} 像素，"
                  f"关系 {literal(item['rid'])}，文件 {literal(item['part'])}"]
        if item["first_use"] != number:
            lines.append(f"- 与图 {item['first_use']:03d} 引用相同文件")
        for key, label in (("before", "前文"), ("text", "同段"), ("after", "后文")):
            if item[key]:
                lines.append(f"- {label}　{literal(item[key])}")
        lines.append("")
    return "\n".join(lines)


def extract_figures(source, destination):
    source, destination = Path(source), Path(destination)
    check(not os.path.lexists(destination), "目标已存在，请指定新目录。")
    check(destination.parent.is_dir(), "请先创建输出目录的上级目录。")
    check(source.suffix.lower() == ".docx" and source.is_file(), "请选择本地 DOCX 文件。")
    with source.open("rb") as stream:
        raw = stream.read(25 * MIB + 1)
    check(len(raw) <= 25 * MIB, "文件超过 25 MiB，请先拆分文档。")
    check(raw.startswith(b"PK\x03\x04") and raw.count(b"PK\x01\x02") <= 4096,
          "文件格式异常、已加密或内部文件超过 4096 项。")
    with zipfile.ZipFile(io.BytesIO(raw)) as package:
        index, images = collect(package)
    # Publish only after all parts and both indexes have been written successfully.
    with tempfile.TemporaryDirectory(dir=destination.parent, prefix=".figures-") as temp:
        stage = Path(temp)
        (stage / "figures").mkdir()
        for item in index["anchors"]:
            (stage / item["file"]).write_bytes(images[item["part"]][0])
        (stage / "anchors.json").write_text(
            json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        (stage / "index.md").write_text(markdown(index), encoding="utf-8")
        check(not os.path.lexists(destination), "目标已存在，请指定新目录。")
        stage.rename(destination)
    return index


def main():
    parser = argparse.ArgumentParser(description="按 Word 正文段落顺序提取 PNG、JPEG 嵌图并生成索引。")
    parser.add_argument("docx", help="本地 DOCX 文件，最多 25 MiB")
    parser.add_argument("newdir", help="尚不存在的目录，上级目录须已存在")
    args = parser.parse_args()
    try:
        result = extract_figures(args.docx, args.newdir)
    except FigureError as error:
        sys.exit(str(error))
    except OSError:
        sys.exit("无法读写文件，请检查路径、权限和磁盘空间。")
    except (ValueError, LookupError, ET.ParseError, zipfile.BadZipFile,
            RuntimeError, zlib.error, EOFError, struct.error, OverflowError):
        sys.exit("文档损坏或编码不支持，请用 Word 另存一份 DOCX。")
    print(f"已提取 {len(result['anchors'])} 处嵌图。请查看 index.md 和 anchors.json，分享前核对图片元数据。")


if __name__ == "__main__":
    main()
