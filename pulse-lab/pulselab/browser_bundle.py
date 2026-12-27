"""Export captured Pulse MLIR inputs for the browser C ABI simulator."""

from native.device_profile import FLOAT_FIELDS, profile_options

from .workspace import (
    FREQUENCY_IN_HZ, TEXT_LIMIT, TIME_IN_NS, WorkspaceError, axis_scale, axis_values, format_json, json_object,
)


WEB_OPTIONS = frozenset((*FLOAT_FIELDS,
    "clock_ghz", "carriers", "modes", "level_counts", "qudit_count", "schedule",
    "max_drives", "max_readouts", "readout_latency_cycles", "switch_penalty_cycles",
    "place_qudits", "concrete", "bindings", "population_level", "dt_ns", "sample_rate_ghz",
    "seed", "classical_handlers", "visual_observations", "target_profile",
)) - {"readout_depletion_ns"}
HOST_PHYSICS = ("static_zz", "exchange_couplings", "flux_tunings", "two_photon_couplings")
WEB_SCALES = {**FREQUENCY_IN_HZ, **TIME_IN_NS, "rad": 1, "cycles": 1}
CONCRETE_OPERATIONS = {"drive", "wait", "shift_frequency", "set_frequency", "shift_phase", "set_phase", "sync"}


def _browser_axes(axes):
    converted = []
    for axis in axes:
        name, label, unit = (axis[key] for key in ("name", "label", "unit"))
        if unit and WEB_SCALES.get(unit) != axis_scale(name, unit):
            label = f"{label} ({unit})"
            unit = ""
        values = axis_values(axis)
        if any(type(value) not in (float, int) for value in values):
            raise WorkspaceError("Browser Pulse MLIR expects numeric sweep bindings.", "unsupported_adapter")
        converted.append({"name": name, "label": label, "unit": unit,
                          "type": axis["type"], "spacing": "values", "values": values})
    return converted


def _source_text(captured, path):
    raw = captured[path]
    if len(raw) > TEXT_LIMIT:
        raise WorkspaceError("A browser experiment file can contain at most 2 MiB.", "too_large")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError as error:
        raise WorkspaceError("Browser export requires Pulse MLIR assembly encoded in UTF-8.", "invalid_encoding") from error


def export_browser_bundle(plan, captured):
    recipe = plan["recipe"]
    routine = plan.get("lowered_routine", recipe["routine"])
    path = routine["source"]
    if routine["kind"] not in ("mlir", "native") or not path.lower().endswith(".mlir"):
        raise WorkspaceError("Choose a simulator run with captured Pulse MLIR assembly.", "unsupported_adapter")
    source = _source_text(captured, path)
    configured = routine.get("options", {})
    profile_path = configured.get("target_profile")
    target = _source_text(captured, profile_path) if profile_path else None
    derived = profile_options(json_object(target, "captured device profile"), configured) if configured.get("use_target_profile") else {}
    settings = {**derived, **configured}
    unavailable = [name for name in HOST_PHYSICS if settings.get(name)]
    if unavailable:
        raise WorkspaceError("The browser simulator does not support these captured model settings: " + ", ".join(unavailable), "unsupported_adapter")
    options = {key: settings[key] for key in sorted(WEB_OPTIONS) if key in settings}
    if options.get("dt_ns", 0.025) <= 0:
        raise WorkspaceError("Browser simulation requires a positive simulation step.", "unsupported_adapter")
    seed = options.get("seed")
    if seed is not None and (type(seed) is not int or not 0 <= seed <= 2**53 - 1):
        raise WorkspaceError("The recorded seed exceeds the browser's safe integer range.", "unsupported_adapter")
    if controller := settings.get("controller"):
        if "controller" in controller:
            options["controller"] = {"controller": controller["controller"]}
        if options.get("sample_rate_ghz") is None and "sample_rate_ghz" in controller:
            options["sample_rate_ghz"] = controller["sample_rate_ghz"]
    if options.get("sample_rate_ghz") is None:
        options.pop("sample_rate_ghz", None)
    bundle = {
        "format": "cudaq-pulse.lab.experiment/1",
        "source": source,
        "recipe": {
            "version": 1, "name": recipe["name"], "target": recipe["target"], "backend": "simulator",
            "shots": plan["execution"]["shots"], "axes": _browser_axes(recipe["axes"]),
            "parameters": recipe.get("parameters", {}),
            "routine": {"kind": "mlir", "source": path, "entry": routine.get("entry") or "main", "options": options},
        },
    }
    if target:
        bundle["target"] = target
    if len(format_json(bundle).encode("utf-8")) > 5 * 1024 * 1024:
        raise WorkspaceError("The recorded inputs exceed the 5 MiB browser bundle limit.", "too_large")
    return bundle


def _point_profile(captured, options, field):
    path = options.get(field)
    if not path:
        raise WorkspaceError("Browser point export requires a captured device profile.", "unsupported_adapter")
    return path, json_object(_source_text(captured, path), "captured device profile")


def _rust_options(captured, configured, carrier):
    profile_path, profile = _point_profile(captured, configured, "target_json")
    if configured.get("modes") != [carrier] or configured.get("population_qudit", carrier) != carrier:
        raise WorkspaceError("Browser point export requires one explicit Rust simulation carrier.", "unsupported_adapter")
    levels = configured.get("level_counts", [])
    if carrier >= len(levels) or not 1 <= levels[carrier] <= 81:
        raise WorkspaceError("Set the recorded Rust simulation level count explicitly.", "unsupported_adapter")
    settings = {**configured, "clock_ghz": profile.get("clock_ghz"), "carriers": [carrier]}
    if configured.get("latency_branching"):
        raise WorkspaceError("Browser point export requires fixed classical timing.", "unsupported_adapter")
    return settings, profile_path


def _python_options(captured, configured, carrier):
    profile_path, profile = _point_profile(captured, configured, "system_file")
    simulation = configured.get("simulation", {})
    if not isinstance(simulation, dict):
        raise WorkspaceError("Choose a recorded Python simulation settings object.", "unsupported_adapter")
    defaults = {"backend": "cpu", "integrator": "rk4", "dephasing": "t2_star", "readout": "ideal",
                "latency_branching": False, "branches": "all", "iq": False}
    unsupported = set(simulation) - {*defaults, "levels", "dt_ns", "seed", "shots_count"}
    if (configured.get("mode", "kernel") != "kernel" or unsupported or
            any(simulation.get(key, value) != value for key, value in defaults.items())):
        raise WorkspaceError("Browser point export requires the Python CPU simulator's default state and ideal readout.", "unsupported_adapter")
    levels = simulation.get("levels")
    if type(levels) is not int or not 1 <= levels <= 81 or not simulation.get("dt_ns"):
        raise WorkspaceError("Set Python simulation.levels and simulation.dt_ns explicitly for browser point export.", "unsupported_adapter")
    qudit = next((row for row in profile.get("qudits", []) if row.get("index") == carrier), {})
    scale = (qudit.get("drive") or {}).get("amplitude_scale_rad_per_ns")
    model = profile.get("model")
    if (not isinstance(model, dict) or model.get("kind") != "transmon" or type(scale) not in (int, float)
            or configured.get("metric_qudit", carrier) != carrier):
        raise WorkspaceError("Browser point export requires a captured transmon with an explicit drive scale.", "unsupported_adapter")
    if any(profile.get(key) for key in ("couplings", "residual_zz", "drift", "flux_tunings")):
        raise WorkspaceError("Browser Python point export requires a transmon profile without interactions or drift.", "unsupported_adapter")
    used = {**configured, "carriers": [carrier], "modes": [carrier]}
    settings = profile_options(profile, used)
    # The scheduled input retains the compiled frame frequency.
    settings.pop("qudit_frequency_hz", None)
    settings["level_counts"][carrier] = levels
    return {**settings, "carriers": [carrier], "modes": [carrier], "dt_ns": simulation["dt_ns"],
            "population_level": configured.get("metric_level", 1), "seed": simulation.get("seed")}, profile_path


def export_browser_point(plan, captured, point, source):
    recipe = plan["recipe"]
    routine = plan.get("lowered_routine", recipe["routine"])
    configured = routine.get("options", {})
    if routine["kind"] not in ("rust", "python"):
        raise WorkspaceError("Choose a recorded Python or Rust compiled point.", "unsupported_adapter")
    if any(configured.get(key) for key in (*HOST_PHYSICS, "control_composition", "classical_handlers", "visual_observations")):
        raise WorkspaceError("Browser point export requires a single-carrier routine with independent model settings.", "unsupported_adapter")
    schedule = point.get("schedule") or {}
    events = schedule.get("events", [])
    carriers = {event.get("qudit") for event in events if type(event.get("qudit")) is int}
    operations = {str(event.get("operation", event.get("kind"))).rsplit(".", 1)[-1] for event in events}
    if (schedule.get("truncated") or len(carriers) != 1 or not operations or operations - CONCRETE_OPERATIONS
            or point.get("measurements") or "@main()" not in source):
        raise WorkspaceError("Browser point export supports a resolved single-carrier drive or wait schedule.", "unsupported_adapter")
    carrier, = carriers
    resolve = _rust_options if routine["kind"] == "rust" else _python_options
    settings, profile = resolve(captured, configured, carrier)
    if settings.get("clock_ghz") != schedule.get("clock_ghz"):
        raise WorkspaceError("The recorded point clock must match the captured device.", "unsupported_adapter")
    recipe = {**recipe, "name": f"{recipe['name']} · Point {point['index'] + 1}", "axes": [], "parameters": {},
              "routine": {"kind": "mlir", "source": "recorded-point.mlir", "entry": "main",
                          "options": {**settings, "target_profile": profile, "concrete": True}}}
    point_plan = {"recipe": recipe, "execution": {"shots": 1}}
    return export_browser_bundle(point_plan, {**captured, "recorded-point.mlir": source.encode("utf-8")})
