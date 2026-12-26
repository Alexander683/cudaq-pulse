# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""How many calls a round of a for loop makes, which tells the tracer
whether to write the loop out: read once per loop of a kernel's code, the
first time a trace reaches it. Loaded then, not by a compile of a kernel
without a loop.
"""

from __future__ import annotations

from . import _bytecode_normalize as bc
from ._bytecode_normalize import CALL, JUMP
from ._emitter import _ROUNDS


def round_calls(prog: bc.DecodedCode, for_idx: int, exit_idx: int) -> int:
    """The calls in a round of the loop whose FOR_ITER is at *for_idx* of
    *prog* and which ends at *exit_idx*, or -1 for a round with a way out
    (a break, a return), kept for the next trace of the code.

    The function's own instructions are read, not a view's with an if's
    end in them. A round with a way out is tried as one loop first, which
    is kept if it is left on a value known only when the program runs; the
    attempt at one left on a Python value stops, and the loop is written
    out."""
    calls = 0
    for op, arg in getattr(prog, "base", prog).instrs[for_idx + 1 : exit_idx]:
        if op is CALL or op is bc.CALL_KW or op is bc.CALL_EX:
            calls += 1
        elif op is bc.RETURN or op is JUMP and arg >= exit_idx:
            calls = -1
            break
    if len(_ROUNDS) >= 4096:
        _ROUNDS.clear()
    _ROUNDS[prog.code, for_idx] = calls
    return calls
