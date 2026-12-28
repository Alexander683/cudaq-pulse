# Build and serve the Pulse Lab preview

In `NVIDIA/cudaq-pulse`, pushes to `pulse-lab-preview` build the browser Lab on Ubuntu, exercise it in Chrome, and upload the `pulse-lab-preview` Actions artifact. The Lab-only ZIP contains a static site at `cudaq-pulse/pulse-lab/` and a root `README.txt` with local serving instructions. The preview workflow runs with read-only repository permissions. Its artifact uses the same base path as the project Pages site.

GitHub Pages provides one deployment per repository. A separate public Pages URL needs a separate Pages project. The branch artifact can be tested without a Pages deployment.

The reusable `pulse-lab-build.yml` builds a `pulse-browser-lab` artifact for a docs workflow. Add its contents under `pulse-lab/` in the Pages artifact. Vite builds its URLs for `/cudaq-pulse/pulse-lab/`.

## Build and check the lab

Use Python 3.12, Node 22, CMake 3.30 or later, Ninja, Git, curl, tar with xz support, a C/C++ toolchain, and Chrome. On Linux, the workflow uses Ubuntu 24.04 and the runner’s preinstalled CMake, Ninja, and Google Chrome. The engine script checks out CUDA-Q Pulse at `98cdf3f08ef8fbb21e19bcbe4aacea1c91d33d5a`, applies `cudaq-pulse-browser-runtime.patch`, and verifies the pinned LLVM/MLIR 22.1.8 and Emscripten SDK 4.0.21 source archives. It builds the native TableGen tools and the Pulse C ABI for WebAssembly, installs the engine and its license notices, and runs the C ABI smoke test. A fresh LLVM build takes substantially longer than building the React application.

The control electronics module uses Rust 1.101.0 with the `wasm32-unknown-unknown` target. Its build uses the same Pulse revision, a portability patch, and the checked Cargo lockfile. The compiler remaps source paths and uses stable local crate identifiers so the build directory does not affect Wasm bytes. A Node ABI smoke runs before staging. The build records the SDK revision, compiler version, and digests for the build script, sources, patch, and Wasm.

From the Pulse Lab source directory:

```sh
npm ci --prefix console
PULSE_RELEASE_WORK=$(mktemp -d)
bash tools/pages/build-browser-engine.sh "$PULSE_RELEASE_WORK/engine"
rustup toolchain install 1.101.0 --profile minimal --target wasm32-unknown-unknown
RUSTUP_TOOLCHAIN=1.101.0 bash tools/pages/build-electronics-wasm.sh \
  "$PULSE_RELEASE_WORK/electronics" "$PULSE_RELEASE_WORK/engine/cudaq-pulse"
python3 tools/pages/stage-browser-lab.py \
  --engine-install "$PULSE_RELEASE_WORK/engine/install" \
  --electronics-install "$PULSE_RELEASE_WORK/electronics/install" \
  --docs-html "$PULSE_RELEASE_WORK/site" \
  --require-provenance
node tools/pages/smoke-browser-lab.mjs "$PULSE_RELEASE_WORK/site/pulse-lab" \
  --require-provenance --require-electronics
```

If the browser engine is already built, pass its CMake install prefix to `--engine-install`. It needs `lib/pulse_engine.mjs`, `lib/pulse_engine.wasm`, and `share/licenses/cudaq-pulse-c/` from the CMake install. Use `--notices` if the notices were saved separately. For the browser release, `release.json` records engine checksums and paths to the engine, npm, and font notices under `licenses/`. Set `CHROME_BIN` if Chrome is installed outside its standard macOS or Linux location.

Pass the electronics install prefix to `--electronics-install` to include `engine/pulse_electronics.wasm`. Staging verifies the module against its build manifest and the pinned SDK source, then records the manifest in `release.json`. The separate engine source manifest is `engine/electronics-source.json`. The Rust standard-library and Cargo dependency notices are under `licenses/pulse-electronics/`.

The packaged smoke test opens a shared 153-point Rabi chevron in a fresh Chrome profile, changes the drive from 32 ns to 40 ns in the source editor, saves, compiles, and runs it. It compares every population and the SHA-256 of every complete scheduled Pulse MLIR artifact against `native-edited-chevron.json`, captured from the native C ABI at the same pinned Pulse revision. The static server supplies the packaged files and the smoke test rejects host API requests. It also verifies persistence after a reload, **Ideal storage oscillator · Number and Parity**, seeded classical feedback, adaptive delays, compile-only transport, a calibrated Pulse Builder graph, Device setup, and simulated detector examples for all three QPU families.

To regenerate the fixture after changing the starter or the Pulse pin, build the pinned Pulse source as a native C library and run:

```sh
python3 tools/pages/make-native-chevron-fixture.py \
  --library /absolute/path/to/libcudaq_pulse_c.so \
  --pulse-revision 98cdf3f08ef8fbb21e19bcbe4aacea1c91d33d5a
```

Create or import a workspace in the browser to compile Pulse MLIR and visual programs and simulate them locally. The CPU engine supports ideal level-resolving readout, exact and seeded sampled branches, bounded classical handlers, explicit exchange and ZZ interactions, sampled flux, two-photon terms, and single-carrier Number and Parity expectations. Each starter includes editable Python and Rust examples in Compiler Explorer. Use the local Lab for full Python and Rust SDK execution and hardware adapters. Use **Download browser experiment** or **Download browser point** to transfer supported runs or compiled points from local Run history.

## Include the optional browser Python recorder

The preparer fetches the official [Pyodide 0.27.7 npm tarball](https://registry.npmjs.org/pyodide/-/pyodide-0.27.7.tgz) and the upstream licenses, verifies pinned SHA-256 digests, and archives the SDK frontend from the same Git revision used by the browser engine.

```sh
python3 tools/pages/prepare-browser-python.py --fetch \
  --pulse-repo "$PULSE_RELEASE_WORK/engine/cudaq-pulse" \
  --output "$PULSE_RELEASE_WORK/browser-python"
```

To prepare the runtime offline, replace `--fetch` with `--pyodide /path/to/pyodide-0.27.7.tgz --notices /path/to/runtime-license-files`. Save the upstream notices under these filenames.

- `PYODIDE-LICENSE` [Pyodide source license](https://raw.githubusercontent.com/pyodide/pyodide/8250fdc3dc7bfd587fd8f4cc267e173095c58445/LICENSE)
- `CPYTHON-LICENSE` [CPython 3.12.7 license](https://raw.githubusercontent.com/python/cpython/v3.12.7/LICENSE)
- `EMSCRIPTEN-LICENSE` [Emscripten 3.1.58 license](https://raw.githubusercontent.com/emscripten-core/emscripten/3.1.58/LICENSE)

Add `--python-runtime "$PULSE_RELEASE_WORK/browser-python"` when invoking `stage-browser-lab.py` or `package-browser-lab.py`. The additional assets are about 15 MiB uncompressed. The static site starts the worker and loads the compiler assets only when you click **Compile Python**. `release.json` records the SDK revision and runtime checksums. License files are under `licenses/browser-python/`.

In Compiler Explorer, open **Python example** or select a workspace `.py` file. **Compile Python** captures the current editor draft through CPython and the pinned SDK's bytecode tracer. **Open Python experiment** opens the generated MLIR experiment for simulation. The built-in single carrier has a 2 GHz clock and a 5 GHz default drive tone. Parameters remain symbolic in the MLIR, so the captured experiment can bind new values or sweep them.

- Use `@pulse.kernel` or `@pulse.kernel(schedule="asap")`. Assign the drive line with `port = get_drive_line(q)` at the start of the kernel. Use `drive(port, square(cycles, amplitude))` or `drive(port, gaussian(cycles, amplitude, sigma_cycles))`. Both accept the optional `tone=port.tone` argument.
- Shift the default tone using `shift_frequency(port.tone, delta_hz)` or `shift_phase(port.tone, delta_rad)`. The amplitude and both shifts accept finite real literals or declared `float` parameters with literal defaults. Capture accepts up to eight such parameters. A phase or amplitude used in the Python source has a magnitude limit of 1,000,000, and a frequency shift has a magnitude limit of 1 THz.
- Use positive integer literal durations in cycles for drives and `wait(port, cycles)`. Gaussian sigma is a positive real literal in cycles. Drives, waits, and sigma are each bounded at 4,096 cycles. Use `for _ in range(count)` with a literal count from 1 to 128 and no more than three nested loops. A capture can expand to 256 operations and 65,536 cycles.

```python
import cudaq_pulse as pulse

@pulse.kernel(schedule="asap")
def ramsey(q: pulse.Qudit, amplitude: float = 0.125, detuning_hz: float = 0.0, phase_rad: float = 0.125):
    port = get_drive_line(q)
    shift_frequency(port.tone, detuning_hz)
    drive(port, gaussian(16, amplitude, 4))
    wait(port, 11)
    shift_phase(port.tone, phase_rad)
    drive(port, gaussian(16, amplitude, 4))
```

Use the local Lab toolchain for other SDK operations, hardware and arbitrary Python scripts.

With a Python file open, **Two-carrier example** stages an editable kernel and a saved `cudaq-pulse.system/1` device profile. **Python device profile** also accepts an existing workspace system profile with one or two independent transmons. Set the program clock, physical carrier frequencies, positive drive scales, and a layout listing each physical carrier in parameter order. The example has a 2.5 GHz clock, physical frequencies of 4.8 and 5.3 GHz, and a layout of `[1, 0]`. Its first qudit parameter drives physical carrier 1. For two carriers, annotate both leading parameters as `pulse.Qudit` and assign and drive each of their own lines. The captured experiment preserves the selected profile and uses the two-carrier `|11⟩` basis population as its default scalar metric.

This device path supports two-level transmons with physical indices starting at zero, the default control system, and zero relaxation and dephasing. It uses the supplied clock, independent drive frequencies, and amplitude scales. Use the native toolchain for coupled carriers, custom controllers and calibration definitions.

**Measurement example** stages a readout kernel, a probe kernel, and their shared single-carrier dispersive device profile. A measurement kernel allocates its drive and readout lines at the start with `get_drive_line(q)` and `get_readout_line(q)`. Use top-level `sync(drive_line, readout_line)` to align preparation and readout. End with one `readout(readout_line, square(cycles, amplitude))`, or assign one `probe(readout_line, square(cycles, amplitude))` and end with `acquire(probe_pulse, offset, square(window_cycles, weight))`. The integration window uses a nonnegative integer offset and a literal square weight and fits within the probe pulse. You can supply two discriminator rows of three real literals as an optional fourth argument.

Choose a single-carrier system profile with a dispersive readout, an explicit resonator frequency, and zero depletion. Run records exact outcome probabilities with the native SDK's ideal level-readout convention. Probe captures retain the integration weights and discriminator in Pulse MLIR and show the acquisition window in Run. Use the local Lab for in-kernel feedback, modeled readout errors, or analog I/Q simulation.

Add `--require-python` to the packaged smoke command for an opt-in build. Chrome edits and captures the square, Gaussian Ramsey, two-carrier, readout, and probe drafts in Monaco, verifies Pulse MLIR source and profile digests, and compares timing and outcomes with the native references. The smoke also checks that interpreter assets load only after the explicit compile. The default-build smoke verifies that the runtime, capture code, and Python actions are absent.

## Serve a temporary standalone site

Use the installed engine and control electronics modules above to build for the root of a temporary HTTPS hostname.

```sh
python3 tools/package-browser-lab.py \
  --engine "$PULSE_RELEASE_WORK/engine/install/lib" \
  --electronics "$PULSE_RELEASE_WORK/electronics/install/lib" \
  --output "$PULSE_RELEASE_WORK/standalone" \
  --base / --require-provenance
```

Upload the output directory as a static site. The host must serve `.wasm` as `application/wasm` and the `.mjs` files as JavaScript. Cloudflare Pages Direct Upload can assign a `pages.dev` subdomain. For a custom domain, attach a domain you control to that Pages project. [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)

## Opt in to serving a verified Lab build with the docs

The optional integration draft targets the docs workflow at main revision `2208e06da3904cef9be2690ef1946e89eead06c9`. Verify it in a disposable checkout of that revision.

```sh
git apply --check /absolute/path/to/docs-pages-integration.patch
git apply /absolute/path/to/docs-pages-integration.patch
```

After approval of the workflow change and the Lab artifact for publication, set the repository Actions variable `PULSE_LAB_PREVIEW_RUN_ID` to the numeric ID of a successful `pulse-lab-preview.yml` push run from the `pulse-lab-preview` branch. Use the number after `/actions/runs/` on the run URL. A push to main or a manual docs run on main can then include that exact Lab build. The docs workflow is the sole Pages deployer. The patch adds a fetch step and verification helper, and the Lab source stays on the preview branch.

The docs workflow verifies the selected run, the GitHub ZIP digest, the Lab-only layout, and the packaged Wasm checksums and source manifest. Choose an artifact that includes `engine/engine-source.json`. The workflow stages a verified site at `build/docs/docs/html/pulse-lab` before the regular Pages upload. Unset the variable to disable the import. An unavailable, expired, or invalid artifact leaves the next eligible Pages deployment with the regular docs content and a warning in the build log. Because Actions artifacts follow the repository's retention setting, point the variable at another approved run before the current artifact expires.

## Verification status

The browser runtime patch was built with LLVM/MLIR 22.1.8 and Emscripten 4.0.21 on macOS arm64 and passed the C ABI smoke. Active-reset and retained-readout feedback matched native branch results. Number and Parity fixtures agreed with the native, Python, and Rust references within `8e-14`. Chrome verified local source editing, simulation, persistence, share-link import, and simulated QEC round selection.

The branch workflow uploads the downloadable **pulse-lab-preview** Lab-only ZIP after it passes the packaged Chrome checks. [Branch builds](https://github.com/NVIDIA/cudaq-pulse/actions/workflows/pulse-lab-preview.yml?query=branch%3Apulse-lab-preview)
