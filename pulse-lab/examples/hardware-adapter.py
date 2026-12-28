# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Connect a site's Python integration to the Pulse Lab adapter protocol."""

from contextlib import redirect_stdout
import json
import sys


def acquire_point(request, point, index):
    """Return a result with metrics and optional relative artifact paths.

    Use request["recipe"] and request["routine"] for captured inputs,
    request["target"] and request["shots"] for acquisition settings,
    and point for the resolved parameters in SDK units. Write artifacts
    under request["artifacts_dir"] and use index in their filenames.
    Use your site's instrument reservation and cancellation handling here.
    """
    raise RuntimeError("Connect acquire_point() to your lab's Python integration first.")


def main():
    try:
        request = json.load(sys.stdin)
        if request.get("version") != 1 or request.get("action") != "run":
            raise ValueError("Expected a Pulse Lab version 1 run request.")
        with redirect_stdout(sys.stderr):
            results = [
                {**acquire_point(request, point, index), "point": point}
                for index, point in enumerate(request["points"])
            ]
        output = json.dumps({"version": 1, "ok": True, "results": results}, allow_nan=False)
    except Exception as error:
        output = json.dumps({"version": 1, "ok": False, "error": str(error)})
    print(output)


if __name__ == "__main__":
    main()
