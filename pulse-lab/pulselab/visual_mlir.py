"""Lower a validated visual program to Pulse MLIR for the shared C ABI."""

from __future__ import annotations

from fractions import Fraction
import json
import math

from .visual_program import FRAME_METHODS, SHAPES, constant


LINE_TYPES = {
    "drive": "!pulse.drive_line",
    "readout": "!pulse.readout_line",
    "coupling": "!pulse.coupling_line",
}
WAVE = "!pulse.waveform"
TONE = "!pulse.tone"
MEASUREMENT = "!pulse.measurement"
PROBE = "!pulse.probe"
QUDIT = "!pulse.qudit"
DURATION = "!pulse.duration"


class MlirSource:
    def __init__(self, program, options):
        self.program = program
        self.options = options
        clock = options.get("clock_ghz", 2.0)
        if type(clock) not in (int, float) or not math.isfinite(clock) or not 0 < clock <= 1000:
            raise ValueError("Pulse MLIR lowering needs a positive clock rate of at most 1,000 GHz.")
        self.clock = round(1_000_000 / clock)
        self.clock_ghz = 1_000_000 / self.clock
        if not math.isclose(self.clock_ghz, clock, rel_tol=1e-12):
            raise ValueError("The clock rate must correspond to an integral number of femtoseconds per cycle.")
        if not program.carriers:
            raise ValueError("Add a physical carrier before generating Pulse MLIR.")
        self.params = {name: data for name, data in program.parameters.items() if name in program.uses}
        self.qudits = {carrier: f"%carrier_{index}" for index, carrier in enumerate(program.carriers)}
        self.arguments = {name: f"%parameter_{index}" for index, name in enumerate(self.params)}
        self.lines = []
        self.depth = 2
        self.source_map = {}
        self.observations = {name: index for index, name in enumerate(program.observations)}
        self.counter = 0

    def line(self, statement):
        self.lines.append("  " * self.depth + statement)

    def fresh(self):
        self.counter += 1
        return f"%lab_v{self.counter}"

    def value(self, expression):
        name = self.fresh()
        self.line(f"{name} = {expression}")
        return name

    def scalar(self, value):
        if isinstance(value, str):
            argument = self.arguments[value]
            if self.params[value]["type"] == "integer":
                return self.value(f"arith.sitofp {argument} : i64 to f64")
            return argument
        if not isinstance(value, dict):
            return self.value(f"arith.constant {float(value):.17e} : f64")
        known = constant(value)
        if known is not None:
            return self.scalar(known)
        op = value["op"]
        if op == "neg":
            return self.value(f"arith.negf {self.scalar(value['value'])} : f64")
        left = self.scalar(value["left"])
        right = self.scalar(value["right"])
        operator = {"+": "addf", "-": "subf", "*": "mulf", "/": "divf"}[op]
        return self.value(f"arith.{operator} {left}, {right} : f64")

    def integer(self, value, bits=64):
        return self.value(f"arith.constant {value} : i{bits}")

    def integer_operand(self, value):
        known = constant(value)
        if known is not None:
            if int(known) != known or not -(2**63) <= known < 2**63:
                raise ValueError("Use a signed integer number of cycles.")
            return self.integer(int(known))
        if isinstance(value, str) and self.params[value]["type"] == "integer":
            return self.arguments[value]
        if isinstance(value, dict):
            op = value["op"]
            if op == "neg":
                return self.value(f"arith.subi {self.integer(0)}, {self.integer_operand(value['value'])} : i64")
            if op in ("+", "-", "*"):
                left = self.integer_operand(value["left"])
                right = self.integer_operand(value["right"])
                instruction = {"+": "addi", "-": "subi", "*": "muli"}[op]
                return self.value(f"arith.{instruction} {left}, {right} : i64")
        raise ValueError("Acquisition offsets need an integer-cycle value or integer parameter expression.")

    def ticks(self, ns):
        known = constant(ns)
        if known is not None:
            time = math.floor(known * self.clock_ghz + 0.5)
            if not 0 < time < 2**63:
                raise ValueError("Duration must occupy at least one cycle and fit in a signed 64-bit integer.")
            return self.integer(time)
        duration = self.scalar(ns)
        clock = self.scalar(self.clock_ghz)
        half = self.scalar(0.5)
        scaled = self.value(f"arith.mulf {duration}, {clock} : f64")
        rounded = self.value(f"arith.addf {scaled}, {half} : f64")
        return self.value(f"arith.fptosi {rounded} : f64 to i64")

    def clock_scalar(self, ns):
        known = constant(ns)
        if known is not None:
            return self.scalar(known * self.clock_ghz)
        amount = self.scalar(ns)
        clock = self.scalar(self.clock_ghz)
        return self.value(f"arith.mulf {amount}, {clock} : f64")

    def gaussian_square_edge(self, row):
        duration = math.floor(constant(row["duration_ns"]) * self.clock_ghz + 0.5)
        width = math.floor(constant(row["width_ns"]) * self.clock_ghz + 0.5)
        edges = duration - width
        if edges < 2 or edges % 2:
            raise ValueError("Gaussian-square rise and fall must occupy equal positive numbers of controller cycles.")
        return self.integer(edges // 2)

    def waveform(self, shape, row):
        if shape == "samples":
            samples = ", ".join(f"{float(sample):.17e}" for sample in row["samples"])
            rate = row.get("sample_rate_ghz")
            rate_attr = ""
            if rate:
                ratio = Fraction(str(rate)) * Fraction(self.clock, 1_000_000)
                if not all(0 < part < 2**63 for part in (ratio.numerator, ratio.denominator)):
                    raise ValueError("The sample rate cannot be represented as a controller-clock ratio.")
                if (len(row["samples"]) * ratio.denominator) % ratio.numerator:
                    raise ValueError("The samples must span a whole number of controller cycles.")
                rate_attr = f" {{rate = array<i64: {ratio.numerator}, {ratio.denominator}>}}"
            return self.value(f"pulse.custom_samples [{samples}]{rate_attr} : {WAVE}")
        values = [self.ticks(row["duration_ns"]), self.scalar(row["amplitude"])]
        types = ["i64", "f64"]
        fields = {
            "square": [("f64", lambda: self.scalar(0))],
            "cosine": [],
            "gaussian": [("f64", lambda: self.clock_scalar(row["sigma_ns"]))],
            "tanh_ramp": [("f64", lambda: self.clock_scalar(row["sigma_ns"]))],
            "drag": [("f64", lambda: self.clock_scalar(row["sigma_ns"])),
                     ("f64", lambda: self.clock_scalar(row["beta_ns"]))],
            "gaussian_square": [("f64", lambda: self.clock_scalar(row["sigma_ns"])),
                                ("i64", lambda: self.gaussian_square_edge(row))],
        }
        for typ, produce in fields[shape]:
            types.append(typ)
            values.append(produce())
        return self.value(f"pulse.{shape} {', '.join(values)} : {', '.join(types)} -> {WAVE}")

    def combine(self, row, operands):
        action = row["action"]
        left = operands[row["left"]]
        if action == "scale":
            real = self.scalar(row["gain"])
            if constant(row["gain_q"]) == 0:
                return self.value(f"pulse.scale {left}, {real} : {WAVE}, f64 -> {WAVE}")
            imaginary = self.scalar(row["gain_q"])
            gain = self.value(f"complex.create {real}, {imaginary} : complex<f64>")
            return self.value(f"pulse.scale {left}, {gain} : {WAVE}, complex<f64> -> {WAVE}")
        if action in ("negate", "derivative"):
            name = "neg" if action == "negate" else action
            return self.value(f"pulse.{name} {left} : {WAVE}")
        name = {"add": "add", "subtract": "sub", "multiply": "mul"}[action]
        return self.value(f"pulse.{name} {left}, {operands[row['right']]} : {WAVE}")

    def line_type(self, name):
        return LINE_TYPES[self.program.channels[name]["kind"]]

    def sync(self, names, lanes):
        if len(names) < 2:
            return
        group = self.fresh()
        inputs = ", ".join(lanes[name][0] for name in names)
        types = ", ".join(self.line_type(name) for name in names)
        self.line(f"{group}:{len(names)} = pulse.sync {inputs} : {types} -> {types}")
        for index, name in enumerate(names):
            lanes[name] = (f"{group}#{index}", lanes[name][1])

    def change_frame(self, row, line, tone):
        val = row["hz"] if "hz" in row else row["radians"]
        operation = FRAME_METHODS[row["kind"]]
        return line, self.value(f"pulse.{operation} {tone}, {self.scalar(val)} : {TONE}, f64 -> {TONE}")

    def play(self, row, wave, lanes):
        name = row["channel"]
        line, tone = lanes[name]
        typ = self.line_type(name)
        if typ == LINE_TYPES["coupling"]:
            updated = self.value(f"pulse.drive_baseband {line}, {wave} : {typ}, {WAVE} -> {typ}")
            lanes[name] = (updated, None)
        else:
            updated, frame = self.fresh(), self.fresh()
            self.line(f"{updated}, {frame} = pulse.drive {line}, {wave}, {tone} : {typ}, {WAVE}, {TONE} -> {typ}, {TONE}")
            lanes[name] = (updated, frame)

    def wait(self, row, lanes):
        name = row["channel"]
        line, tone = lanes[name]
        length = self.ticks(row["duration_ns"])
        time = self.value(f"pulse.duration_from_int {length} : (i64) -> {DURATION}")
        typ = self.line_type(name)
        limits = ""
        if constant(row["duration_ns"]) is None:
            limits = " {pulse.variable_wait, pulse.min_cycles = 1 : i64}"
        updated = self.value(f"pulse.wait {line}, {time}{limits} : ({typ}, {DURATION}) -> {typ}")
        lanes[name] = (updated, tone)

    def readout(self, row, lanes, values):
        if not row.get("waveform"):
            raise ValueError("Select an explicit readout envelope for the direct Pulse MLIR routine.")
        name = row["channel"]
        line, tone = lanes[name]
        updated, frame, outcome = self.fresh(), self.fresh(), self.fresh()
        typ = self.line_type(name)
        op, flavor, result = ("probe", "", PROBE) if row["kind"] == "probe" else ("readout", ", iq", MEASUREMENT)
        self.line(f"{updated}, {frame}, {outcome} = pulse.{op} {line}, {values[row['waveform']]}, {tone}{flavor}"
                  f" : {typ}, {WAVE}, {TONE} -> {typ}, {TONE}, {result}")
        lanes[name] = (updated, frame)
        values[row["result"]] = outcome

    def acquire(self, row, values):
        weights = values[row["weights"]]
        if row.get("weights_q"):
            quadrature = values[row["weights_q"]]
            zero, one = self.scalar(0), self.scalar(1)
            imag = self.value(f"complex.create {zero}, {one} : complex<f64>")
            shifted = self.value(f"pulse.scale {quadrature}, {imag} : {WAVE}, complex<f64> -> {WAVE}")
            weights = self.value(f"pulse.add {weights}, {shifted} : {WAVE}")
        offset = self.integer_operand(row["offset_cycles"])
        levels = ", ".join(self.scalar(coefficient) for level in row["levels"] for coefficient in level)
        values[row["result"]] = self.value(f"pulse.acquire {values[row['probe']]}, {offset}, {weights}, "
                                            f"levels({levels}) : i64 -> {MEASUREMENT}")

    def expectation(self, row, lanes):
        carrier = row["carrier"]
        names = [name for name, channel in self.program.channels.items() if channel.get("carrier") == carrier]
        if not names:
            raise ValueError("Add a drive or readout channel for this carrier's observation time.")
        number = self.observations[row["metric"]]
        label = json.dumps(f"{row['metric']}__{number}", ensure_ascii=True)
        operands = ", ".join(lanes[name][0] for name in names)
        types = ", ".join(self.line_type(name) for name in names)
        outputs = [self.fresh() for _ in names]
        self.line(f"{', '.join(outputs)} = simulation.expectation {operands} "
                  f"{{number = {number} : i64, operator_name = {label}}} : {types} -> {types}")
        for name, output in zip(names, outputs, strict=True):
            lanes[name] = (output, lanes[name][1])

    def boolean(self, expression, values):
        operator, argument = next(iter(expression.items()))
        if operator == "measurement":
            return self.value(f"pulse.is_set {values[argument]} : {MEASUREMENT} -> i1")
        if operator == "not":
            operand = self.boolean(argument, values)
            return self.value(f"arith.xori {operand}, {self.integer(1, 1)} : i1")
        first, *following = argument
        combined = self.boolean(first, values)
        name = "andi" if operator == "all" else "ori"
        for element in following:
            right = self.boolean(element, values)
            combined = self.value(f"arith.{name} {combined}, {right} : i1")
        return combined

    def lane_values(self, names, lanes):
        return [(value, typ) for name in names for value, typ in
                zip(lanes[name], (self.line_type(name), TONE)) if value is not None]

    def yield_lanes(self, names, lanes):
        items = self.lane_values(names, lanes)
        if items:
            values, types = zip(*items)
            self.line(f"scf.yield {', '.join(values)} : {', '.join(types)}")

    def replace_lanes(self, names, lanes, outputs):
        values = iter(outputs)
        for name in names:
            lanes[name] = (next(values), next(values) if lanes[name][1] is not None else None)

    def branch(self, row, lanes, values):
        if row["kind"] == "conditional_logic":
            expression = row["expression"]
        else:
            expression = {"measurement": row["condition"]}
            if row["negate"]:
                expression = {"not": expression}
        condition = self.boolean(expression, values)
        names = self.program.touched_channels(row["body"] + row["else_body"])
        types = ", ".join(typ for _, typ in self.lane_values(names, lanes))
        if names:
            result = self.fresh()
            count = len(self.lane_values(names, lanes))
            self.line(f"{result}:{count} = scf.if {condition} -> ({types}) {{")
        else:
            self.line(f"scf.if {condition} {{")
        for index, region in enumerate((row["body"], row["else_body"])):
            if index:
                self.line("} else {")
            arm = dict(lanes)
            self.depth += 1
            self.region(region, arm, dict(values))
            self.yield_lanes(names, arm)
            self.depth -= 1
        self.line("}")
        if names:
            self.replace_lanes(names, lanes, (f"{result}#{i}" for i in range(count)))

    def repeat(self, row, lanes, values):
        if row.get("carry"):
            raise ValueError("Use a Python or Rust lowering to carry the last measurement out of a repeat.")
        body = row["body"]
        periods = [op for op in body if op["kind"] == "round_period"]
        if len(periods) > 1 or periods and constant(periods[0]["duration_ns"]) is None:
            raise ValueError("A direct Pulse MLIR repeat takes one fixed round period.")
        period = ""
        if periods:
            duration = math.floor(constant(periods[0]["duration_ns"]) * self.clock_ghz + 0.5)
            if not 0 < duration < 2**63:
                raise ValueError("Round period must occupy at least one controller cycle.")
            period = f" {{pulse.period_cycles = {duration} : i64}}"
            body = [op for op in body if op["kind"] != "round_period"]
        names = self.program.touched_channels(body)
        items = self.lane_values(names, lanes)
        cross = [self.fresh() for _ in items]
        index = self.fresh()
        start = self.value("arith.constant 0 : index")
        limit = self.value(f"arith.constant {row['count']} : index")
        step = self.value("arith.constant 1 : index")
        loop = f"scf.for {index} = {start} to {limit} step {step}"
        local = dict(lanes)
        if items:
            result = self.fresh()
            inputs = ", ".join(f"{argument} = {value}" for argument, (value, _) in zip(cross, items, strict=True))
            types = ", ".join(typ for _, typ in items)
            loop = f"{result}:{len(items)} = {loop} iter_args({inputs}) -> ({types})"
            self.replace_lanes(names, local, cross)
        self.line(f"{loop} {{")
        self.depth += 1
        self.region(body, local, dict(values))
        self.yield_lanes(names, local)
        self.depth -= 1
        self.line("}" + period)
        if items:
            self.replace_lanes(names, lanes, (f"{result}#{i}" for i in range(len(items))))

    def region(self, operations, lanes, values):
        for row in operations:
            start_line = len(self.lines) + 1
            self.line(f"// Pulse Lab: {row['id']}")
            try:
                self.operation(row, lanes, values)
            except ValueError as exc:
                raise ValueError(f"{row['id']} ({row['kind']}): {exc}") from exc
            self.source_map[row["id"]] = {"start_line": start_line, "end_line": len(self.lines)}

    def operation(self, row, lanes, values):
        kind = row["kind"]
        if "transition" in row:
            raise ValueError("Use a Python or Rust lowering for an explicitly selected transition tone.")
        if kind in SHAPES[:-1]:
            self.play(row, self.waveform(kind, row), lanes)
        elif kind == "play":
            self.play(row, values[row["waveform"]], lanes)
        elif kind == "waveform":
            values[row["result"]] = self.waveform(row["shape"], row)
        elif kind == "waveform_math":
            values[row["result"]] = self.combine(row, values)
        elif kind in FRAME_METHODS:
            name = row["channel"]
            lanes[name] = self.change_frame(row, *lanes[name])
        elif kind == "wait":
            self.wait(row, lanes)
        elif kind in ("measure", "probe"):
            self.readout(row, lanes, values)
        elif kind == "acquire":
            self.acquire(row, values)
        elif kind == "expectation":
            self.expectation(row, lanes)
        elif kind == "sync":
            self.sync(row["channels"], lanes)
        elif kind in ("sequence", "parallel"):
            if kind == "parallel":
                self.sync(row["channels"], lanes)
            self.region(row["body"], lanes, values)
            if kind == "parallel":
                self.sync(row["channels"], lanes)
        elif kind == "include":
            local = {}
            self.region(row["_body"], lanes, local)
            values.update({name: local[reference] for name, reference in row["_output_bindings"].items()})
        elif kind in ("conditional", "conditional_logic"):
            self.branch(row, lanes, values)
        elif kind == "repeat":
            self.repeat(row, lanes, values)
        else:
            raise ValueError("Choose a Python or Rust lowering for this operation.")

    def channel(self, name, channel):
        kind = channel["kind"]
        if channel.get("line") or kind not in LINE_TYPES:
            raise ValueError(f"Channel {name}: choose an unnamed drive, readout, or coupling line for direct Pulse MLIR.")
        carrier_ids = channel.get("carriers", [channel.get("carrier")])
        inputs = ", ".join(self.qudits[index] for index in carrier_ids)
        types = ", ".join(QUDIT for _ in carrier_ids)
        typ = LINE_TYPES[kind]
        if kind == "coupling":
            return self.value(f"pulse.get_coupling_line {inputs} : ({types}) -> {typ}"), None
        line, tone = self.fresh(), self.fresh()
        frequencies = self.options.get(f"{kind}_frequencies_hz", [])
        carrier = channel["carrier"]
        frequency = ""
        if isinstance(frequencies, list) and carrier < len(frequencies):
            value = frequencies[carrier]
            if type(value) not in (int, float) or not math.isfinite(value):
                raise ValueError(f"Channel {name}: native frequency must be finite.")
            frequency = f" {{frequency_hz = {float(value):.17e} : f64}}"
        self.line(f"{line}, {tone} = pulse.get_{kind}_line {inputs}{frequency} : ({types}) -> ({typ}, {TONE})")
        return line, tone

    def generate(self):
        param_names = json.dumps(list(self.params), ensure_ascii=True)
        attrs = [f"pulse.param_names = {param_names}",
                 f"pulse.control_system = #pulse.control_system<clock_period_fs = {self.clock}>"]
        if any(channel["kind"] == "coupling" for channel in self.program.channels.values()):
            attrs.append("pulse.coupling_lines")
        self.lines.append(f"module attributes {{{', '.join(attrs)}}} {{")
        args = [f"{name}: {QUDIT}" for name in self.qudits.values()]
        for name, spec in self.params.items():
            typ = "i64" if spec["type"] == "integer" else "f64"
            args.append(f"{self.arguments[name]}: {typ}")
        self.lines.append(f"  func.func @{self.program.name}({', '.join(args)}) {{")
        lanes = {name: self.channel(name, channel) for name, channel in self.program.channels.items()}
        self.region(self.program.operations, lanes, {})
        self.line("return")
        self.lines.extend(("  }", "}"))
        return "\n".join(self.lines) + "\n"
