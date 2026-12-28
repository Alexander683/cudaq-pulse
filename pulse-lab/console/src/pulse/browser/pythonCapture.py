# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Validate the browser authoring subset and run the pinned SDK bytecode tracer."""

import ast
import json
import math
import re
import sys
import types


RESERVED = {"_", "pulse", "float", "get_drive_line", "get_readout_line", "drive", "square", "gaussian",
            "wait", "sync", "range", "shift_phase", "shift_frequency", "readout", "probe", "acquire"}


def require(condition, node, message):
    if not condition:
        line = getattr(node, "lineno", 1)
        raise ValueError(f"Line {line}. {message}")


def named(node, name):
    return isinstance(node, ast.Name) and node.id == name


def attribute(node, name, member):
    return isinstance(node, ast.Attribute) and named(node.value, name) and node.attr == member


def call(node, name, length):
    return (isinstance(node, ast.Call) and named(node.func, name) and len(node.args) == length
            and not node.keywords)


def drive_call(node):
    if not isinstance(node, ast.Call) or not named(node.func, "drive") or len(node.args) != 2:
        return False
    line = node.args[0]
    return not node.keywords or (len(node.keywords) == 1 and node.keywords[0].arg == "tone" and
                                 isinstance(line, ast.Name) and attribute(node.keywords[0].value, line.id, "tone"))


def independent_readout(settings):
    message = "Choose an independent dispersive readout with an explicit frequency and zero depletion."
    if (not isinstance(settings, dict) or settings.get("kind") != "dispersive" or
            settings.keys() - {"kind", "frequency_hz", "dispersive_shift_hz", "linewidth_hz", "depletion_ns"} or
            type(settings.get("depletion_ns")) not in (int, float) or settings["depletion_ns"] != 0):
        raise ValueError(message)
    frequency = settings.get("frequency_hz")
    shift = settings.get("dispersive_shift_hz", 0)
    linewidth = settings.get("linewidth_hz", 1)
    if (type(frequency) not in (int, float) or not 0 < frequency <= 1e12 or
            type(shift) not in (int, float) or not abs(shift) <= 1e12 or
            type(linewidth) not in (int, float) or not 0 < linewidth <= 1e12):
        raise ValueError(message)
    return frequency


def independent_device(text):
    if text is None:
        return {"name": "Browser Python single-carrier simulator", "clock": 2, "layout": [0],
                "carriers": [{"frequency": 5e9, "scale": 1}]}
    device = json.loads(text)
    if (not isinstance(device, dict) or device.get("format") != "cudaq-pulse.system/1" or
            device.get("model") != {"kind": "transmon"} or
            device.keys() - {"format", "name", "clock_ghz", "model", "layout", "qudits", "attribution"}):
        raise ValueError("Choose a CUDA-Q Pulse system/1 profile with independent transmons and the default control system.")
    clock = device.get("clock_ghz")
    name = device.get("name")
    if (not isinstance(name, str) or not name.strip() or not isinstance(device.get("attribution", ""), str) or
            type(clock) not in (int, float) or not 0.001 <= clock <= 1000):
        raise ValueError("Give the Python device profile a name and a clock from 0.001 to 1,000 GHz.")
    rows = device.get("qudits")
    layout = device.get("layout")
    if not isinstance(rows, list) or not 1 <= len(rows) <= 2:
        raise ValueError("Choose a Python device profile with one or two physical carriers.")
    ids = list(range(len(rows)))
    if (not isinstance(layout, list) or not all(type(index) is int for index in layout) or sorted(layout) != ids):
        raise ValueError("Give the Python device profile an explicit layout containing every physical carrier once.")
    carriers = {}
    for row in rows:
        if (not isinstance(row, dict) or row.keys() - {"index", "frequency_hz", "drive", "t1_us", "t2_star_us", "readout"} or
                any(type(row.get(key, 0)) not in (int, float) or row.get(key, 0) != 0 for key in ("t1_us", "t2_star_us"))):
            raise ValueError("Browser Python capture supports independent, two-level carriers without relaxation or dephasing.")
        index = row.get("index")
        frequency = row.get("frequency_hz")
        drive = row.get("drive")
        if (type(index) is not int or index not in ids or index in carriers or
                type(frequency) not in (int, float) or not 0 < frequency <= 1e12 or
                not isinstance(drive, dict) or drive.keys() != {"kind", "amplitude_scale_rad_per_ns"} or
                drive.get("kind") != "drive"):
            raise ValueError("Use distinct physical indices from zero, positive frequencies and one independent drive per carrier.")
        scale = drive.get("amplitude_scale_rad_per_ns")
        if type(scale) not in (int, float) or not 0 < scale <= 1e6:
            raise ValueError("Give each Python carrier a positive drive scale of at most 1,000,000 rad/ns.")
        carriers[index] = {"frequency": frequency, "scale": scale}
        if "readout" in row:
            if len(rows) != 1:
                raise ValueError("Browser Python measurement uses one independent carrier and readout line.")
            carriers[index]["readout"] = independent_readout(row["readout"])
    return {"name": name.strip(), "clock": clock, "layout": layout, "carriers": [carriers[index] for index in ids]}


def literal(node):
    if isinstance(node, ast.Constant) and type(node.value) in (int, float):
        return node.value
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
        value = node.operand
        if isinstance(value, ast.Constant) and type(value.value) in (int, float):
            return -value.value if isinstance(node.op, ast.USub) else value.value
    return None


def bounded(node, maximum, label):
    value = literal(node)
    require(type(value) is int and 1 <= value <= maximum, node, f"Use a literal {label} from 1 to {maximum}.")
    return value


def waveform_cycles(waveform, bindings, square_only=False):
    square = call(waveform, "square", 2)
    if square_only:
        require(square, waveform, "Use square(cycles, amplitude) here.")
    else:
        require(square or call(waveform, "gaussian", 3), waveform,
                "Use square(cycles, amplitude) or gaussian(cycles, amplitude, sigma_cycles).")
    duration, amplitude, *shape = waveform.args
    number(amplitude, bindings, 1e6, "amplitude")
    if shape:
        sigma = literal(shape[0])
        require(sigma is not None and 0 < sigma <= 4096, shape[0], "Use a literal Gaussian sigma greater than zero and at most 4,096 cycles.")
    return bounded(duration, 4096, "waveform duration in cycles")


def number(node, bindings, maximum, label):
    value = bindings.get(node.id) if isinstance(node, ast.Name) else literal(node)
    require(value is not None and abs(value) <= maximum and math.isfinite(value), node,
            f"Use a finite literal or declared float parameter for {label} with magnitude at most {maximum:g}.")
    return value


def symbol(name, node, forbidden):
    valid = re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,79}", name) and not name.startswith("__") and name not in forbidden
    require(valid, node, "Choose a distinct name that does not shadow a pulse operation.")


def parameters(kernel, carrier_count):
    args = kernel.args
    qudit_count = len(args.args) - len(args.defaults)
    require(not (args.posonlyargs or args.vararg or args.kwonlyargs or args.kwarg or kernel.type_params or kernel.returns)
            and 1 <= qudit_count <= 2 and len(args.defaults) <= 8,
            kernel, "Use one or two leading qudit parameters followed by up to eight float parameters with numeric defaults.")
    carriers = "1 carrier" if carrier_count == 1 else f"{carrier_count} carriers"
    require(qudit_count == carrier_count, kernel, f"The selected Python device has {carriers}. Match its carrier count to the kernel's leading qudits.")
    qudits, bindings = args.args[:qudit_count], args.args[qudit_count:]
    reserved = RESERVED | {kernel.name}
    for qudit in qudits:
        symbol(qudit.arg, qudit, reserved)
        require((qudit_count == 1 and qudit.annotation is None) or attribute(qudit.annotation, "pulse", "Qudit"),
                qudit, "Annotate each qudit as pulse.Qudit.")
        reserved.add(qudit.arg)
    values = {}
    for binding, default in zip(bindings, args.defaults, strict=True):
        symbol(binding.arg, binding, reserved | values.keys())
        require(named(binding.annotation, "float"), binding, "Annotate this parameter as float.")
        value = number(default, {}, 1e12, "the parameter default")
        values[binding.arg] = float(value)
    return [qudit.arg for qudit in qudits], values, reserved


def sequence(statements, ports, bindings, readouts, depth=0):
    driven = set()
    events = cycles = 0
    for stmt in statements:
        if isinstance(stmt, ast.For):
            require(depth < 3 and named(stmt.target, "_") and not stmt.orelse and call(stmt.iter, "range", 1),
                    stmt, "Repeat with 'for _ in range(count)' and at most three nested loops.")
            count = bounded(stmt.iter.args[0], 128, "loop count")
            inner_driven, inner_events, inner_cycles = sequence(stmt.body, ports, bindings, readouts, depth + 1)
            driven.update(inner_driven)
            events += count * inner_events
            cycles += count * inner_cycles
        elif isinstance(stmt, ast.Expr) and drive_call(stmt.value):
            line, waveform = stmt.value.args
            require(isinstance(line, ast.Name) and line.id in ports, line, "Drive a declared drive line.")
            cycles += waveform_cycles(waveform, bindings)
            driven.add(line.id)
            events += 1
        elif isinstance(stmt, ast.Expr) and call(stmt.value, "wait", 2):
            line, duration = stmt.value.args
            require(isinstance(line, ast.Name) and line.id in ports, line, "Wait on a declared drive line.")
            cycles += bounded(duration, 4096, "wait in cycles")
            events += 1
        elif isinstance(stmt, ast.Expr) and call(stmt.value, "sync", 2):
            lines = {arg.id for arg in stmt.value.args if isinstance(arg, ast.Name)}
            require(depth == 0 and len(lines & ports) == 1 and len(lines & readouts) == 1,
                    stmt, "Use sync(drive_line, readout_line) outside loops.")
            events += 1
        elif isinstance(stmt, ast.Expr) and (call(stmt.value, "shift_phase", 2) or call(stmt.value, "shift_frequency", 2)):
            tone, delta = stmt.value.args
            require(isinstance(tone, ast.Attribute) and tone.attr == "tone" and
                    isinstance(tone.value, ast.Name) and tone.value.id in ports,
                    tone, "Shift a declared drive line's default tone.")
            if stmt.value.func.id == "shift_phase":
                number(delta, bindings, 1e6, "phase in radians")
            else:
                number(delta, bindings, 1e12, "frequency shift in Hz")
            events += 1
        else:
            require(False, stmt, "Use drives, waits, synchronization, default-tone shifts or bounded for-range loops before the terminal measurement. Use the native Pulse Lab for feedback and other operations.")
        require(events <= 256 and cycles <= 65536, stmt, "Use at most 256 expanded operations and 65,536 cycles.")
    return driven, events, cycles


def line_allocations(statements, qudits, bindings, reserved, device):
    drives, readouts = set(), set()
    binding_names = set(bindings)
    remaining = set(qudits)
    index = 0
    for assignment in statements:
        if not isinstance(assignment, ast.Assign):
            break
        drive = call(assignment.value, "get_drive_line", 1)
        if not drive and not call(assignment.value, "get_readout_line", 1):
            break
        require(len(assignment.targets) == 1 and isinstance(assignment.targets[0], ast.Name), assignment,
                "Assign each drive or readout line to a distinct name.")
        qudit = assignment.value.args[0]
        if drive:
            require(isinstance(qudit, ast.Name) and qudit.id in remaining, assignment,
                    "Assign one drive line per declared qudit.")
            remaining.remove(qudit.id)
        else:
            require(not readouts and len(qudits) == 1 and named(qudit, qudits[0]) and
                    "readout" in device["carriers"][0], assignment,
                    "Choose a saved single-carrier device with a supported dispersive readout.")
        port = assignment.targets[0].id
        symbol(port, assignment, reserved | binding_names | drives | readouts)
        (drives if drive else readouts).add(port)
        index += 1
    require(not remaining, statements[0] if statements else None,
            "Start by assigning one drive line per qudit, for example port = get_drive_line(q).")
    return drives, readouts, statements[index:]


def terminal_measurement(statements, readouts, bindings, reserved):
    if not readouts:
        return statements, None, 0, 0
    last = statements[-1] if statements else None
    if isinstance(last, ast.Expr) and call(last.value, "readout", 2):
        line, waveform = last.value.args
        require(isinstance(line, ast.Name) and line.id in readouts, line, "Use the declared readout line.")
        return statements[:-1], "readout", 1, waveform_cycles(waveform, bindings, square_only=True)
    message = "End with readout(line, square(...)) or a named probe followed by one acquire. Use the native Lab for measurement feedback."
    require(isinstance(last, ast.Expr) and (call(last.value, "acquire", 3) or call(last.value, "acquire", 4)) and
            len(statements) >= 2, last, message)
    prepared = statements[-2]
    probe, offset, weights, *levels = last.value.args
    require(isinstance(prepared, ast.Assign) and len(prepared.targets) == 1 and
            isinstance(prepared.targets[0], ast.Name) and call(prepared.value, "probe", 2) and
            named(probe, prepared.targets[0].id), prepared, message)
    symbol(probe.id, prepared, reserved)
    line, waveform = prepared.value.args
    require(isinstance(line, ast.Name) and line.id in readouts, line, "Use the declared readout line for the probe.")
    pulse_cycles = waveform_cycles(waveform, bindings, square_only=True)
    window_cycles = waveform_cycles(weights, {}, square_only=True)
    start = literal(offset)
    require(type(start) is int and 0 <= start <= pulse_cycles - window_cycles, offset,
            "Use a literal acquisition offset and keep the integration window within the probe pulse.")
    if levels:
        rows = levels[0]
        require(isinstance(rows, (ast.Tuple, ast.List)) and len(rows.elts) == 2 and
                all(isinstance(row, (ast.Tuple, ast.List)) and len(row.elts) == 3 for row in rows.elts),
                rows, "Use two discriminator rows of three real literals.")
        for row in rows.elts:
            for coefficient in row.elts:
                number(coefficient, {}, 1e6, "a discriminator coefficient")
    return statements[:-2], "acquire", 2, pulse_cycles


def validate(source, device):
    tree = ast.parse(source, filename="<Pulse Lab editor>")
    body = tree.body[1:] if ast.get_docstring(tree) is not None else tree.body
    require(len(body) == 2 and isinstance(body[0], ast.Import) and
            [(item.name, item.asname) for item in body[0].names] == [("cudaq_pulse", "pulse")] and
            isinstance(body[1], ast.FunctionDef), tree, "Start with 'import cudaq_pulse as pulse' and define one pulse kernel.")
    kernel = body[1]
    symbol(kernel.name, kernel, RESERVED)
    require(len(kernel.decorator_list) == 1, kernel, "Use one @pulse.kernel decorator.")
    decorator = kernel.decorator_list[0]
    require(attribute(decorator, "pulse", "kernel") or
            (isinstance(decorator, ast.Call) and attribute(decorator.func, "pulse", "kernel") and not decorator.args and
             len(decorator.keywords) == 1 and decorator.keywords[0].arg == "schedule" and
             isinstance(decorator.keywords[0].value, ast.Constant) and decorator.keywords[0].value.value == "asap"),
            decorator, "Use @pulse.kernel or @pulse.kernel(schedule='asap').")
    qudits, bindings, reserved = parameters(kernel, len(device["layout"]))
    statements = kernel.body[1:] if ast.get_docstring(kernel) is not None else kernel.body
    ports, readouts, statements = line_allocations(statements, qudits, bindings, reserved, device)
    body, measurement, measurement_events, measurement_cycles = terminal_measurement(
        statements, readouts, bindings, reserved | bindings.keys() | ports | readouts)
    driven, events, cycles = sequence(body, ports, bindings, readouts)
    require(driven == ports, kernel, "Add a drive on each declared line.")
    require(events + measurement_events <= 256 and cycles + measurement_cycles <= 65536,
            kernel, "Use at most 256 expanded operations and 65,536 cycles.")
    return tree, kernel.name, bindings, measurement


def identity_keys(mapping, first, second):
    """Match the SDK's native lookup of the first distinct keys by identity."""
    unset = object()
    first_key = second_key = unset
    for key, value in mapping.items():
        if first_key is unset and value is first:
            first_key = key
            if second_key is not unset:
                break
        elif second_key is unset and value is second:
            second_key = key
            if first_key is not unset:
                break
    return (None if first_key is unset else first_key, None if second_key is unset else second_key)


def unsupported(name):
    def missing(*args, **kwargs):
        raise NotImplementedError(f"The browser capture requires native Pulse Lab for {name}.")
    return missing


def install_frontend_bridge():
    native = types.ModuleType("cudaq_pulse._native._cudaq_pulse_native")
    exports = {
        "PackedValueError": type("PackedValueError", (ValueError,), {}),
        "identity_keys": identity_keys,
        # The worker defines SDK types internally and never exposes them to user code.
        "freeze_type": lambda cls: None,
        "take_coupling_lines": unsupported("coupling lines"),
        "controller_new": unsupported("controller construction"),
        "take_coupling_lines_init": unsupported("coupling line initialization"),
        "infer_list_lengths": unsupported("classical list inference"),
        "PulseModuleBuilder": unsupported("the native module builder"),
    }
    native.__dict__.update(exports)
    native.__all__ = list(exports)
    sys.modules[native.__name__] = native


def capture(source, device_text=None):
    try:
        device = independent_device(device_text)
        tree, name, bindings, measurement = validate(source, device)
        install_frontend_bridge()
        import cudaq_pulse as pulse
        from cudaq_pulse.kernel.bytecode_bridge import _trace_kernel_with_builder
        from cudaq_pulse.kernel.ir_builder import Parameter
        from cudaq_pulse.kernel.packed_ir_builder import PackedIRBuilder

        # Emit the user's original code using CPython and the SDK's own recorder.
        namespace = {"__name__": "pulse_lab_editor"}
        exec(compile(tree, "<Pulse Lab editor>", "exec"), namespace)
        handle = types.SimpleNamespace(fingerprint="pulse-lab-browser-independent-carriers")
        qudits = tuple(pulse.Qudit(handle, physical, logical) for logical, physical in enumerate(device["layout"]))
        builder = PackedIRBuilder(name=name, clock_ghz=device["clock"])
        builder.unroll_threshold = 8
        params = tuple(Parameter(param, index, "f64") for index, param in enumerate(bindings))
        _trace_kernel_with_builder(namespace[name].__wrapped__, builder, (*qudits, *params))
        words = builder.get_buffer()
        if builder.qudit_count != len(qudits) or not 0 < len(words) <= 16384:
            raise ValueError("The browser recording must match the selected carriers and contain at most 16,384 packed words.")
        return json.dumps({"name": name, "parameters": bindings, "words": list(map(str, words)), "device": device,
                           "measurement": measurement})
    except SyntaxError as reason:
        return json.dumps({"error": f"Line {reason.lineno or 1}. {reason.msg}"})
    except Exception as reason:
        return json.dumps({"error": str(reason) or type(reason).__name__})
