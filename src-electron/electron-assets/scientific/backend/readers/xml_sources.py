"""Bounded XML parsing and local companion resolution shared by product readers."""

from pathlib import Path
from typing import Final
from urllib.parse import unquote, urlsplit

from lxml import etree


MAX_XML_BYTES: Final = 50 * 1024 * 1024


def read_xml(
    file: Path, limit: int = MAX_XML_BYTES, format_name: str = "SAFE"
) -> etree._ElementTree:
    """Parse bounded local XML without DTDs, network access, or entity expansion.

    Args:
        file: Local file being inspected.
        limit: Maximum permitted XML file size in bytes.
        format_name: Product family name used in input diagnostics.
    """

    if not file.is_file() or file.stat().st_size > limit:
        raise ValueError(
            f"Missing or oversized {format_name} XML file: {file.name}"
        )

    parser = etree.XMLParser(
        resolve_entities=False, no_network=True, load_dtd=False
    )
    tree = etree.parse(str(file), parser)

    if tree.docinfo.doctype:
        raise ValueError(
            f"{format_name} XML must not contain a document type declaration"
        )

    return tree


def referenced_file(root: Path, href: str, format_name: str = "SAFE") -> Path:
    """Resolve manifest references within their product, rejecting remote/escaped paths.

    Args:
        root: Owning local product directory.
        href: Manifest reference to a local product file.
        format_name: Product family name used in reference diagnostics.
    """

    address = urlsplit(href)
    if address.scheme or address.netloc or address.query or address.fragment:
        raise ValueError(
            f"{format_name} references must be local product files"
        )

    name = unquote(address.path).replace("\\", "/")
    if not name or name.startswith("/") or ":" in name or "\0" in name:
        raise ValueError(f"Unsafe {format_name} file reference")

    file = (root / name).resolve()
    if not file.is_relative_to(root):
        raise ValueError(
            f"{format_name} file reference escapes the product directory"
        )

    return file


def value(root: etree._Element, path: str) -> str:
    """Read a direct XML path independent of namespace prefixes.

    Args:
        root: Product or component XML element.
        path: Slash-separated direct child element names.
    """

    query = _element_path(path)

    return str(root.xpath(f"string({query})")).strip()


def _element_path(path: str) -> str:
    """Build a namespace-independent XPath for a direct child path.

    Args:
        path: Slash-separated direct child element names.
    """

    return "/".join(f"*[local-name()='{part}']" for part in path.split("/"))
