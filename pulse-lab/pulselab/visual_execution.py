"""Plan a visual routine from the exact graph bytes captured for a job."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import PurePosixPath

from .visual_workspace import VisualWorkspace, parse_visual, source_link_path
from .workspace import TEXT_LIMIT, WorkspaceError, content_revision, format_json, mapping, string


@dataclass(frozen=True)
class VisualExecution:
    routine: dict
    files: dict[str, bytes]
    provenance: dict
    parameters: list[dict]


def lower_visual(routine: dict, graph: bytes) -> VisualExecution:
    source = string(routine.get("source"), "Visual program source")
    if not source.endswith(".pulse.json"):
        raise WorkspaceError("Choose a .pulse.json graph for a visual routine.")
    options = dict(mapping(routine.get("options", {}), "Visual routine options"))
    language = options.pop("language", None)
    options.pop("visual_observations", None)  # Checkpoint numbers belong to the captured graph.
    if language not in ("python", "rust", "mlir"):
        raise WorkspaceError("Choose python, rust, or mlir in Visual routine options.language.")
    if language == "mlir" and (options.get("concrete") or options.get("place_qudits", True) is False):
        raise WorkspaceError("A visual Pulse MLIR routine needs the compiler to place channels and schedule its operations.")
    try:
        emitted = VisualWorkspace.generate(language, parse_visual(graph.decode("utf-8")), target_options=options)
    except UnicodeDecodeError as exc:
        raise WorkspaceError("The visual program must be UTF-8.", "invalid_encoding") from exc
    except ValueError as exc:
        if isinstance(exc, WorkspaceError):
            raise
        raise WorkspaceError(str(exc), "visual_compile") from exc

    key = content_revision(source.encode("utf-8"))[:16]
    filename = PurePosixPath(emitted["suggested_path"]).name
    generated = f"pulse-lab-generated/{key}/{filename}"
    raw = emitted["text"].encode("utf-8")
    link = source_link_path(generated)
    provenance = {"path": source, "revision": content_revision(graph), "source": generated, "link": link}
    metadata = {
        "version": 1, "path": source, "revision": provenance["revision"], "source": generated,
        "source_revision": content_revision(raw), "language": language,
        "program": emitted["program"], "source_map": emitted["source_map"],
    }
    pinned = {generated: raw, link: format_json(metadata).encode("utf-8")}
    if any(len(data) > TEXT_LIMIT for data in pinned.values()):
        raise WorkspaceError("Generated code or its source map exceeds the 2 MiB limit.", "too_large")
    if language == "mlir" and "carriers" in options and options["carriers"] != emitted["carriers"]:
        raise WorkspaceError("The graph's physical channels determine its Pulse MLIR carrier bindings.")
    worker = {**routine, "kind": language, "source": generated, "entry": emitted["entry"],
              "options": {**emitted["routine_options"], **options}}
    return VisualExecution(worker, pinned, provenance, emitted["parameters"])
