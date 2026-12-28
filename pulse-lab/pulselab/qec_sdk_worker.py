# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Exercise a stock CUDA-Q QEC decoder in the selected interpreter."""

from contextlib import redirect_stdout
from importlib.metadata import PackageNotFoundError, distribution
import json
import os
from pathlib import Path
import sys
from time import perf_counter_ns


STOCK_CODES = {
    "transmons": ("surface_code", {"distance": 3, "orientation": "ZH"}),
    "neutral-atoms": ("steane", {}),
    "cat-qubits": ("repetition", {"distance": 3}),
}
STOCK_DECODER = "single_error_lut"
WHEEL_LIBRARIES = {
    "cu12": (("nvidia-cuda-runtime-cu12", "libcudart.so.12"), ("custabilizer-cu12", "libcustabilizer.so.0")),
    "cu13": (("nvidia-cuda-runtime", "libcudart.so.13"), ("custabilizer-cu13", "libcustabilizer.so.0")),
}


def _installed_wheel(name):
    try:
        return distribution(name)
    except PackageNotFoundError:
        return None


def _retry_with_wheel_libraries(error):
    message = str(error)
    if sys.platform != "linux" or "cannot open shared object file" not in message:
        return
    flavors = [flavor for flavor in WHEEL_LIBRARIES if _installed_wheel(f"cudaq-qec-{flavor}") is not None]
    if len(flavors) != 1:
        return
    libraries = WHEEL_LIBRARIES[flavors[0]]
    if not any(f"{symbol}:" in message for _, symbol in libraries):
        return

    environment = os.environ.copy()
    original_path = environment.get("LD_LIBRARY_PATH", "")
    paths = set(original_path.replace(";", ":").split(":"))
    additions = []
    for name, symbol in libraries:
        wheel = _installed_wheel(name)
        if wheel is None:
            continue
        for record in wheel.files or ():
            if record.name != symbol:
                continue
            library = Path(str(wheel.locate_file(record))).absolute()
            directory = str(library.parent)
            if library.is_file() and directory not in paths and ":" not in directory and ";" not in directory:
                paths.add(directory)
                additions.append(directory)
    if not additions:
        return
    environment["LD_LIBRARY_PATH"] = ":".join(([original_path] if original_path else []) + additions)
    original_arguments = getattr(sys, "orig_argv", [sys.executable, "-m", "pulselab.qec_sdk_worker"])
    try:
        # The ELF loader reads LD_LIBRARY_PATH when this process starts.
        os.execve(sys.executable, [sys.executable, *original_arguments[1:]], environment)
    except OSError:
        # Continue with the original SDK import error if restarting is unavailable.
        return


def _valid_indices(values, count):
    return (isinstance(values, list) and all(type(value) is int and 0 <= value < count for value in values)
            and len(set(values)) == len(values))


def validate_decoder_report(report, preset):
    """Check the fault coverage and recompute each reported syndrome match."""
    if not isinstance(report, dict) or (report.get("code"), report.get("decoder")) != (STOCK_CODES[preset][0], STOCK_DECODER):
        raise ValueError("Expected the requested stock code and decoder.")
    qubits = report.get("qubit_count")
    checks = report.get("checks")
    if (type(qubits) is not int or qubits < 1 or not isinstance(checks, list) or not checks
            or not all(_valid_indices(row, qubits) for row in checks)):
        raise ValueError("Expected valid parity check supports.")
    supports = [set(row) for row in checks]
    detectable = set().union(*supports)
    cases = report.get("cases")
    if not detectable or not isinstance(cases, list) or len(cases) != len(detectable):
        raise ValueError("Expected every detectable single-qubit fault.")

    reported = set()
    for case in cases:
        if not isinstance(case, dict):
            raise ValueError("Expected objects for the single-qubit fault cases.")
        qubit = case.get("qubit")
        if type(qubit) is not int or qubit not in detectable or qubit in reported:
            raise ValueError("Expected one case per detectable qubit.")
        reported.add(qubit)
        syndrome = case.get("syndrome")
        expected = [int(qubit in support) for support in supports]
        if not isinstance(syndrome, list) or syndrome != expected or any(type(bit) is not int for bit in syndrome):
            raise ValueError("A fault syndrome does not match the parity checks.")
        correction = case.get("correction")
        elapsed = case.get("time_ns")
        if not _valid_indices(correction, qubits) or type(elapsed) is not int or elapsed < 0:
            raise ValueError("A fault case has invalid correction indices or decode timing.")
        corrected = set(correction)
        reproduced = [len(support & corrected) % 2 for support in supports]
        matched = case.get("matched")
        if type(matched) is not bool or matched != (reproduced == expected):
            raise ValueError("A reported match disagrees with the correction syndrome.")
    return report


def check_decoder(qec, np, preset, basis):
    if preset == "cat-qubits" and basis != "X":
        raise ValueError("The cat starter defines X-basis repetition checks. Select X memory for its SDK check.")
    code_name, options = STOCK_CODES[preset]
    code = qec.get_code(code_name, **options)
    # The cat workspace rotates the stock ZZ repetition checks into X.
    parity = code.get_parity_x() if basis == "X" and preset != "cat-qubits" else code.get_parity_z()
    parity = np.asarray(parity)
    if parity.ndim != 2 or not parity.size:
        raise ValueError("The selected code and basis have no parity checks.")
    if not np.isin(parity, [0, 1]).all():
        raise ValueError("The installed code did not return a binary parity matrix.")
    if not parity.any():
        raise ValueError("The selected code and basis detect no single-qubit faults.")
    parity = np.ascontiguousarray(parity, dtype=np.uint8)
    decoder = qec.get_decoder(STOCK_DECODER, parity)
    cases = []
    for qubit in range(parity.shape[1]):
        syndrome = np.ascontiguousarray(parity[:, qubit])
        if not syndrome.any():
            continue
        start = perf_counter_ns()
        decoded = decoder.decode(syndrome)
        elapsed = perf_counter_ns() - start
        correction = np.asarray(decoded.result)
        if correction.shape != (parity.shape[1],) or not np.isin(correction, [0, 1]).all():
            raise ValueError("The installed decoder did not return a binary correction vector.")
        reproduced = (parity @ correction.astype(np.uint8)) % 2
        cases.append({
            "qubit": qubit,
            "syndrome": syndrome.tolist(),
            "correction": np.flatnonzero(correction).tolist(),
            "matched": bool(np.array_equal(reproduced, syndrome)),
            "time_ns": elapsed,
        })
    return {"decoder": STOCK_DECODER, "code": code_name, "qubit_count": parity.shape[1],
            "checks": [np.flatnonzero(row).tolist() for row in parity], "cases": cases}


def main():
    try:
        with redirect_stdout(sys.stderr):
            try:
                import cudaq_qec
            except ImportError as error:
                _retry_with_wheel_libraries(error)
                raise
            import numpy

            # Keep the request unread until the interpreter can load the SDK.
            request = json.load(sys.stdin)
            response = {"result": check_decoder(cudaq_qec, numpy, request["code"], request["basis"])}
    except ImportError:
        response = {"error": "Install CUDA-Q QEC and NumPy in the Python selected for this SDK check.",
                    "code": "qec_sdk_missing"}
    except (RuntimeError, ValueError) as error:
        response = {"error": str(error), "code": "qec_decoder_failed"}
    print(json.dumps(response, allow_nan=False))


if __name__ == "__main__":
    main()
