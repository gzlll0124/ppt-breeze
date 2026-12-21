"""Offline DOCX fixtures. Run with python -B -X utf8 tests/test_extract_figures.py."""
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import extract_figures as ef


def png(width=2, height=3):
    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data +
                struct.pack(">I", zlib.crc32(tag + data)))

    header = struct.pack(">II5B", width, height, 8, 0, 0, 0, 0)
    pixels = zlib.compress((b"\0" + b"\x7f" * width) * height)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", pixels) + chunk(b"IEND", b"")


def jpeg():
    # One constant grayscale block. Both Huffman tables have a single one-bit code.
    def segment(tag, data):
        return struct.pack(">BBH", 255, tag, 2 + len(data)) + data

    table = bytes([1]) + bytes(16)
    return (b"\xff\xd8" + segment(0xDB, bytes([0]) + b"\x01" * 64) +
            segment(0xC0, bytes([8, 0, 2, 0, 4, 1, 1, 0x11, 0])) +
            segment(0xC4, b"\x00" + table + b"\x10" + table) +
            segment(0xDA, bytes([1, 1, 0, 0, 63, 0])) + b"\x3f\xff\xd9")


def drawing(rid):
    return f'<w:r><w:drawing><a:blip r:embed="{rid}"/></w:drawing></w:r>'


def para(children):
    return f"<w:p>{children}</w:p>"


def text(value):
    return para(f"<w:r><w:t>{value}</w:t></w:r>")


def fixture(body=None):
    body = para(drawing("r2")) if body is None else body
    word, drawing_ns, relations, vml, mc, package, types = (
        ns[1:-1] for ns in (ef.W, ef.A, ef.R, ef.V, ef.MC, ef.PKG, ef.CT))
    return {
        "[Content_Types].xml": f"""<Types xmlns="{types}">
          <Default Extension="png" ContentType="image/png"/>
          <Default Extension="jpeg" ContentType="image/jpeg"/>
          <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
          <Override PartName="/word/document.xml" ContentType="{ef.MAIN}"/>
        </Types>""",
        "_rels/.rels": f"""<Relationships xmlns="{package}">
          <Relationship Id="r1" Type="{relations}/officeDocument" Target="word/document.xml"/>
        </Relationships>""",
        ef.DOCUMENT: f"""<w:document xmlns:w="{word}" xmlns:a="{drawing_ns}" xmlns:r="{relations}"
            xmlns:v="{vml}" xmlns:mc="{mc}"><w:body>{body}</w:body></w:document>""",
        ef.RELS: f"""<Relationships xmlns="{package}">
          <Relationship Id="r1" Type="{relations}/image" Target="/word/media/甲.jpeg"/>
          <Relationship Id="r2" Type="{relations}/image" Target="media/乙.png"/>
          <Relationship Id="r3" Type="{relations}/hyperlink" TargetMode="External"
                        Target="https://example.invalid/ignored"/>
        </Relationships>""",
        "word/media/甲.jpeg": jpeg(),
        "word/media/乙.png": png(),
        "word/media/orphan.png": b"never read",
    }


class Figures(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.doc = self.root / "输入.docx"
        self.out = self.root / "图像 索引"

    def write_doc(self, members):
        with zipfile.ZipFile(self.doc, "w", zipfile.ZIP_DEFLATED) as archive:
            for name, data in members.items():
                archive.writestr(name, data)

    def rejected(self, members, message):
        self.write_doc(members)
        with self.assertRaisesRegex(ef.FigureError, message):
            ef.extract_figures(self.doc, self.out)
        self.assertEqual(list(self.root.iterdir()), [self.doc])

    def cli(self):
        return subprocess.run([sys.executable, "-B", "-X", "utf8", ef.__file__, self.doc, self.out],
                              capture_output=True, encoding="utf-8", timeout=10)

    def test_order_context_and_original_bytes(self):
        body = (text("前文") + para("") + para(drawing("r2") + drawing("r1")) +
                "<w:tbl><w:tr><w:tc>" + text("项目") + "</w:tc><w:tc>" +
                para("<w:r><w:t>同段</w:t></w:r>" + drawing("r2")) +
                "</w:tc></w:tr></w:tbl>" + text("后文"))
        members = fixture(body)
        self.write_doc(members)
        original = self.doc.read_bytes()
        result = self.cli()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.doc.read_bytes(), original)
        index = json.loads((self.out / "anchors.json").read_text("utf-8"))
        self.assertEqual((index["paragraph_count"], index["unique_parts"]), (6, 2))
        rows = index["anchors"]
        self.assertEqual([r["file"] for r in rows],
                         ["figures/001.png", "figures/002.jpg", "figures/003.png"])
        self.assertEqual([r["paragraph"] for r in rows], [3, 3, 5])
        self.assertEqual([r["first_use"] for r in rows], [1, 2, 1])
        self.assertEqual([r["rid"] for r in rows], ["r2", "r1", "r2"])
        self.assertEqual([(r["width"], r["height"]) for r in rows], [(2, 3), (4, 2), (2, 3)])
        self.assertIsNone(rows[0]["cell"])
        self.assertEqual(rows[2]["cell"], {"table": 1, "row": 1, "column": 2})
        self.assertEqual((rows[0]["before"], rows[0]["text"], rows[0]["after"]), ("前文", "", "项目"))
        self.assertEqual((rows[2]["before"], rows[2]["text"], rows[2]["after"]), ("项目", "同段", "后文"))
        self.assertEqual(len(list((self.out / "figures").iterdir())), 3)
        for row in rows:
            self.assertEqual((self.out / row["file"]).read_bytes(), members[row["part"]])
        md = (self.out / "index.md").read_text("utf-8")
        self.assertIn("表 1 第 1 行第 2 格", md)
        self.assertIn("[图 002](figures/002.jpg)", md)
        self.assertNotIn("example.invalid", md)

    def test_strict_namespace_and_vml_fallback_only_once(self):
        vml = '<w:r><w:pict><v:imagedata r:id="r1"/></w:pict></w:r>'
        members = fixture(para("<mc:AlternateContent><mc:Choice>" + drawing("r2") +
                               "</mc:Choice><mc:Fallback>" + vml +
                               "</mc:Fallback></mc:AlternateContent>" + vml))
        for key in ("_rels/.rels", ef.RELS, ef.DOCUMENT):
            for strict, normal in ef.STRICT.items():
                members[key] = members[key].replace(normal[1:-1], strict[1:-1])
        self.write_doc(members)
        rows = ef.extract_figures(self.doc, self.out)["anchors"]
        self.assertEqual([r["rid"] for r in rows], ["r2", "r1"])

    def test_field_codes_deleted_material_and_markup(self):
        body = (text("前" * 200) + para('<w:instrText>不要执行</w:instrText><w:del>' +
                drawing("r1") + '</w:del><w:txbxContent>' + para(drawing("r1")) +
                '</w:txbxContent><w:t>`![图](file) &amp; @source</w:t>' + drawing("r2")))
        self.write_doc(fixture(body))
        rows = ef.extract_figures(self.doc, self.out)["anchors"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(len(rows[0]["before"]), 180)
        self.assertEqual(rows[0]["text"], "`![图](file) & @source")
        self.assertIn("`` `![图](file) & @source ``", (self.out / "index.md").read_text("utf-8"))

    def test_external_missing_and_misdirected_relationships(self):
        for target in ("../outside.png", "//server/file.png", "https://example.invalid/image.png",
                       "media/%2e%2e/file.png", "media/file.png\" TargetMode=\"External"):
            with self.subTest(target=target):
                members = fixture()
                members[ef.RELS] = members[ef.RELS].replace("media/乙.png", target)
                self.rejected(members, "外链|路径")
        self.rejected(fixture(para('<a:blip r:link="r1"/>')), "外链")
        self.rejected(fixture(para(drawing("r3"))), "关系")
        self.rejected(fixture(para(drawing("r4"))), "关系")
        members = fixture()
        del members["word/media/乙.png"]
        self.rejected(members, "缺失")
        members = fixture()
        members[ef.RELS] = members[ef.RELS].replace('Id="r1"', 'Id="r2"')
        self.rejected(members, "重复")

    def test_unsafe_zip_and_macro(self):
        for name in ("../x", "word/media/../x", "C:/x", "/x", "word/%2fx",
                     "WORD/DOCUMENT.XML", "word/vbaProject.bin"):
            with self.subTest(name=name):
                self.rejected({**fixture(), name: b""}, "路径|宏")
        # zipfile normalizes separators on Windows while writing. Preserve the
        # unsafe spelling in both headers so the reader sees an actual backslash.
        self.write_doc({**fixture(), "word~x": b""})
        self.doc.write_bytes(self.doc.read_bytes().replace(b"word~x", b"word\\x"))
        with self.assertRaisesRegex(ef.FigureError, "路径"):
            ef.extract_figures(self.doc, self.out)
        self.assertFalse(self.out.exists())

    def test_doctype_utf8_utf16_and_processing_instruction(self):
        for key in (ef.DOCUMENT, ef.RELS, "_rels/.rels", "[Content_Types].xml"):
            for encoding in ("utf-8", "utf-16"):
                members = fixture()
                members[key] = ('<!DOCTYPE root [<!ENTITY a "unsafe">]>' + members[key]).encode(encoding)
                self.rejected(members, "DTD")
        members = fixture()
        members[ef.DOCUMENT] = "<?test instruction?>" + members[ef.DOCUMENT]
        self.rejected(members, "处理指令")

    def test_document_root_media_types_and_nesting(self):
        members = fixture()
        members["_rels/.rels"] = members["_rels/.rels"].replace(ef.DOCUMENT, "word/other.xml")
        self.rejected(members, "正文位置")
        members = fixture()
        members["[Content_Types].xml"] = members["[Content_Types].xml"].replace("image/png", "image/gif")
        self.rejected(members, "扩展名")
        self.rejected(fixture("<w:ins>" * 130 + para(drawing("r2")) + "</w:ins>" * 130), "层级")

    def test_bad_image_or_limit_never_publishes_partial_output(self):
        for data, reason in ((jpeg(), "PNG"), (png()[:-2], "PNG"), (png(20000, 1), "像素"),
                             (b"0" * (8 * ef.MIB + 1), "8 MiB")):
            members = fixture(para(drawing("r1") + drawing("r2")))
            members["word/media/乙.png"] = data
            self.rejected(members, reason)
        members = fixture(para(drawing("r1")))
        members["word/media/甲.jpeg"] = b"\xff\xd8\xff\xd9"
        self.rejected(members, "JPEG")
        self.rejected(fixture(text("无图")), "没有")
        self.rejected(fixture(para(drawing("r2") * 501)), "500")

    def test_existing_target_and_write_error(self):
        self.write_doc(fixture())
        with patch.object(ef, "markdown", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                ef.extract_figures(self.doc, self.out)
        self.assertEqual(list(self.root.iterdir()), [self.doc])
        self.out.mkdir()
        marker = self.out / "保留"
        marker.write_bytes(b"original")
        result = self.cli()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("已存在", result.stderr)
        self.assertEqual(marker.read_bytes(), b"original")
        self.assertEqual(list(self.out.iterdir()), [marker])


if __name__ == "__main__":
    unittest.main()
