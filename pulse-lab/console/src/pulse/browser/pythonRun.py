# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Run Pulse MLIR through the browser workspace's CUDA-Q Pulse C ABI."""

import json

from _pulse_lab_host import request


async def read_text(path):
    """Read a UTF-8 file from the open workspace."""
    return json.loads(await request("read", json.dumps({"path": path})))


async def _execute(action, source, *, entry, name, target, parameters, options, axes, shots):
    if not isinstance(source, str) or not source.strip():
        raise ValueError("Pass Pulse MLIR source as a string.")
    result = await request(
        "execute",
        json.dumps(
            {
                "action": action,
                "experiment": {
                    "format": "cudaq-pulse.lab.experiment/1",
                    "source": source,
                    "recipe": {
                        "version": 1,
                        "name": name,
                        "target": target,
                        "backend": "simulator",
                        "parameters": parameters or {},
                        "axes": axes or [],
                        "shots": shots,
                        "routine": {
                            "kind": "mlir",
                            "source": "python.mlir",
                            "entry": entry,
                            "options": options or {},
                        },
                    },
                },
            },
            allow_nan=False,
        ),
    )
    return json.loads(result)


async def compile_mlir(
    source,
    *,
    entry="main",
    name="Python compile",
    target="Pulse CPU",
    parameters=None,
    options=None,
):
    """Compile a bound Pulse MLIR experiment and return its recorded run."""
    return await _execute(
        "compile",
        source,
        entry=entry,
        name=name,
        target=target,
        parameters=parameters,
        options=options,
        axes=None,
        shots=0,
    )


async def simulate_mlir(
    source,
    *,
    entry="main",
    name="Python simulation",
    target="Pulse CPU",
    parameters=None,
    options=None,
    axes=None,
    shots=0,
):
    """Run a Pulse MLIR experiment or sweep on the CPU simulator."""
    return await _execute(
        "run",
        source,
        entry=entry,
        name=name,
        target=target,
        parameters=parameters,
        options=options,
        axes=axes,
        shots=shots,
    )


async def read_artifact(run_id, name, *, point=0):
    """Read a text artifact from a compiler or simulation run created by this script."""
    return json.loads(
        await request("artifact", json.dumps({"id": run_id, "name": name, "index": point}))
    )
