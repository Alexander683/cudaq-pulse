# Build and serve the Pulse Lab preview

In `NVIDIA/cudaq-pulse`, pushes to `pulse-lab-preview` build the browser Lab on Ubuntu, exercise it in Chrome, and upload the `pulse-lab-preview` Actions artifact. The artifact contains a static site at `cudaq-pulse/pulse-lab/` and a root `README.txt` with local serving instructions. The preview workflow has read-only repository permissions. Its artifact has the same base path as the project Pages site.

GitHub Pages provides one deployment per repository. A separate public Pages URL needs a separate Pages project. The branch artifact can be tested without a Pages deployment.

For Docs-hosted deployments, the browser app belongs in `pulse-lab/` inside a Pages artifact. Vite builds its URLs for `/cudaq-pulse/pulse-lab/`.

## Build and check the lab

Use Python 3.12, Node 22, CMake 3.30 or later, Ninja, Git, curl, tar with xz support, a C/C++ toolchain, and Chrome. On Linux, the workflow uses Ubuntu 24.04 and the runner’s preinstalled CMake, Ninja, and Google Chrome. The engine script checks out CUDA-Q Pulse at `98cdf3f08ef8fbb21e19bcbe4aacea1c91d33d5a`, applies `cudaq-pulse-browser-observations.patch`, and verifies the pinned LLVM/MLIR 22.1.8 and Emscripten SDK 4.0.21 source archives. It builds the native TableGen tools and the Pulse C ABI for WebAssembly, installs the engine and its license notices, and runs the C ABI smoke test. A fresh LLVM build takes substantially longer than building the React application.

From the Pulse Lab source directory:

```sh
npm ci --prefix console
PULSE_RELEASE_WORK=$(mktemp -d)
bash tools/pages/build-browser-engine.sh "$PULSE_RELEASE_WORK/engine"
python3 tools/pages/stage-browser-lab.py \
  --engine-install "$PULSE_RELEASE_WORK/engine/install" \
  --docs-html "$PULSE_RELEASE_WORK/site"
node tools/pages/smoke-browser-lab.mjs "$PULSE_RELEASE_WORK/site/pulse-lab"
```

If the observations engine is already built, pass its CMake install prefix to `--engine-install`. The verified development prefix is `work/pulse-wasm/installed-observations` from the project workspace root. It needs `lib/pulse_engine.mjs`, `lib/pulse_engine.wasm`, and `share/licenses/cudaq-pulse-c/` from the CMake install. Use `--notices` if the notices were saved separately. For the browser release, `release.json` records engine checksums and paths to the engine, npm, and font notices under `licenses/`. Set `CHROME_BIN` if Chrome is installed outside its standard macOS or Linux location.

The packaged smoke test serves files from a loopback-only static server at the actual Pages subpath. Chrome runs the bundled 153-point MLIR chevron, checks the compiled schedule and resonant population against the native reference, and verifies the run survives a reload in IndexedDB. Chrome also runs **Ideal storage oscillator · Number and Parity** in the Cat Qubits workspace and opens the simulated detector examples for all three QPU families. The browser CPU engine supports ideal level-resolving readout feedback and exact single-carrier Number and Parity checkpoints, including checkpoints at readout completion. Local Python and Rust integrations and hardware execution use the Pulse Lab service.

## Build the combined Docs and Lab artifact locally

In a clean checkout of `NVIDIA/cudaq-pulse`, stage the approved Pulse Lab sources in `pulse-lab/`. The existing docs classifier includes files under that directory and both workflow paths. Run the upstream pre-commit checks on the staged source, including SPDX headers and release hygiene. The static site and WASM are build outputs and should be supplied by the workflow artifact. The [frontend notices](LICENSES/README.md) record the outstanding package attributions and the inherited Console source and brand asset release approval.

```sh
cp pulse-lab/tools/pages/pulse-lab-build.yml .github/workflows/pulse-lab-build.yml
git apply --check pulse-lab/tools/pages/docs-pages-integration.patch
git apply pulse-lab/tools/pages/docs-pages-integration.patch
```

The integration patch was checked against `main` at `2208e06da3904cef9be2690ef1946e89eead06c9`. It adds a read-only browser build and places its `pulse-browser-lab` artifact under `build/docs/docs/html/pulse-lab` before the existing docs upload. If the docs workflow changes, adapt the patch to its current HTML directory and preserve its change-classification and deployment gates.

The combined-site patch is a reference for testing an integration in a disposable checkout. The branch preview uses the dedicated push workflow.

## Verification status

The observations patch applies cleanly to the pinned core and was built locally with LLVM/MLIR 22.1.8 and Emscripten 4.0.21 on macOS arm64. The installed engine passed the C ABI smoke. Active-reset and retained-readout feedback matched native branch results, and Number and Parity fixtures agreed with the native, Python, and Rust references within `8e-14`. The exact packaged browser release passed the Chrome smoke and an API-blocked check for source editing, simulation, persistence, share-link import, and simulated QEC round selection.

The docs workflow at the checked base commit successfully deployed the existing site. Verification of the Lab’s Linux build and deployment remains pending.
