# CUDA-Q Pulse Lab

Pulse Lab opens a project directory as a workspace for pulse programming and calibration. It connects visual programs and source files to typed sweep recipes, compiler output, channel timelines, and immutable run records. The local browser UI, CLI, and MCP tools share a service. The [static browser edition](tools/pages/README.md) runs the shared Pulse C ABI in WebAssembly and stores its workspaces in the browser.

## Start with the transmon example

Pulse Lab needs Python 3.11 or later on macOS or Linux. The local service uses the Python standard library and serves a bundled frontend. The example uses an installed CUDA-Q Pulse C ABI library. The Python route additionally needs a project interpreter with `cudaq_pulse` installed. The Rust route needs the CUDA-Q Pulse Rust crate, a compatible C ABI installation, and the selected Cargo toolchain and dependency cache.

From this directory:

```sh
python3 -m pulselab example /path/to/transmon-project --capi /path/to/libcudaq_pulse_c.dylib
python3 -m pulselab serve /path/to/transmon-project --open
```

Linux installations use `libcudaq_pulse_c.so`. The service binds to [`http://127.0.0.1:8765`](http://127.0.0.1:8765) by default. Pass `--port` to select another port and `--state` to place run data outside the project's ignored `.pulse-lab/` directory.

To enable all three example recipes, supply `--python /path/to/venv/bin/python` and `--rust-crate /path/to/checkout/rust/cudaq-pulse` when creating the example. `--cargo`, `--cargo-home`, and `--cargo-target-dir` select a nondefault toolchain and its caches. An existing project can set these paths in `pulse-lab.json` instead. The native worker also recognizes `CUDAQ_PULSE_CAPI_LIBRARY`.

1. In **Run**, open **Rabi chevron · Pulse MLIR**. Validate and simulate the 17 × 9 experiment. In **Calibration**, click a sweep cell to inspect its parameters, result, schedule, and artifacts.
2. Open the Python or Rust recipe to run the same pulse through a different frontend. Open a run from the history and use **Compare** to compare matching coordinates.
3. Open **Assistant** and enter “Set detuning from -5 to 5 with 7 points.” Review the recipe diff and choose **Apply reviewed change**. **Simulate updated recipe** then starts a job bound to the saved revision. The original run retains its pinned inputs.
4. Fit the amplitude slice on resonance and create a calibration proposal from the fit. A promoted calibration is a new record with its source run, backend, and fit. It does not change a device or rerun an experiment.

If the Rust profile is configured, open **Measurement-conditioned active reset · Rust** for a routine with real controller-time feedback. The selected result records the modeled branch outcomes and two measurements, with the sampled shot records available for inspection.

**Compiler** opens the Compiler Explorer. Open a project file from the collapsible **Workspace files** tree and switch among your open files with editor tabs. The Pulse Builder sits above the source editor. Drag the split handles to resize those panels and the output pane. Choose an experiment and sweep point, then use **Compile** or Ctrl+Enter (Command+Enter on Mac). The output selector opens the artifacts produced by the compiler, including scheduled MLIR, schedule JSON, and controller output when available.

Python, Rust, and Pulse MLIR edits can compile from the editor before saving. Each compile records its own source snapshot and uses the saved experiment and its registered dependencies. **Auto** compiles after a pause in editing. Use **Save** in the source editor to update the project file for subsequent simulation or hardware runs. **Save MLIR source** copies scheduled output into an editable project file. For a new Pulse MLIR recipe using that file, enable **Concrete scheduled input**.

Open a file from `visuals/` in the Pulse Builder to edit a multi-channel program and generate Python or Rust. Review the source diff before writing a generated file, or use **Use in editor** to try a fresh preview against an existing source file as a draft. The preview links operation IDs to generated source ranges. Opening a run made from a materialized visual program restores its recorded graph and source map.

To select a named physical readout, choose the CUDA-Q Pulse 0.35 compiler profile in Pulse Builder, then enter the name from the system or target file under **Edit channels**. Rust previews use the public `#[kernel]` syntax and require a crate with `readout_line_named`. The compiler preserves the target's physical line ID and transition.

On the 0.35 profile, add **Simulation observation** to the main pulse sequence to record Number or Parity on a physical carrier. Give each checkpoint its own metric name and set **Shots per point** to 1 for exact CPU simulation. Choose that metric in **Calibration** to plot it against the recipe's parameters. Rust can read carrier dimensions from the system file or the recipe's `level_counts`.

The CLI uses the same running service:

```sh
python3 -m pulselab compile experiments/rabi.lab.json --point 76
python3 -m pulselab run experiments/rabi.lab.json --detach
python3 -m pulselab list-runs
python3 -m pulselab get-run RUN_ID --point 76
python3 -m pulselab visual-emit /path/to/project/visuals/rabi-chevron.pulse.json --language rust
```

## Pulse Lab console and workspaces

The Pulse Lab browser interface uses the original NVQConsole React app at `df1f8be` in `console/`. Open workspaces use top tabs with a contextual row of section links. On narrow screens, the tabs wrap and the section links are under **Sections**. Choose Compact, Standard, or Large from **Settings → Text size**. The NVIDIA Dark, Light, and Retro themes are available. Compiler Explorer loads offline Monaco when you open the tab. Both split handles support pointer and keyboard resizing. The panes stack in narrow windows, where **View output** jumps to the compiler result.

Start the project-neutral workspace hub.

```sh
python3 -m pulselab serve --state /path/to/pulse-lab-hub --open
```

Open your project folder in the launcher or initialize one there. In Compiler Explorer, **New file → Import a local file** copies a UTF-8 source file into the current project and opens it for editing. The file tree shows editable source first and lists registered experiments by name. **Profiles, graphs and project files** opens the remaining files. Open an experiment to select its source and input bindings. Jobs, source revisions, artifact downloads, and calibration records belong to the selected project. Run `pulselab serve PROJECT` to use a specific default project. CLI and MCP clients can select a hub project with `--workspace ID` or `PULSE_LAB_WORKSPACE`.

To get started with a simulator, choose **Transmons**, **Neutral Atoms**, or **Cat Qubits** on the launcher. Each includes two editable experiments in both Python and Rust, plus its visual recipe. Fresh starters open the first Python experiment. Transmons also includes the Surface-17 visual recipe. The first click copies the workspace into the hub’s `starters/` directory. An existing starter gets the new source examples on its first reopen, while its project files, default recipe, and run history are preserved. Launch with `--starter-profile /path/to/pulse-lab.json` or set `PULSE_LAB_STARTER_PROFILE` to give new starters an installed Pulse toolchain profile. By default they use the server’s Python environment.

Python kernels use the project's Python extension. Rust kernels and compatible Pulse MLIR use the project compiler and C ABI profile. Compiler, Run, and Calibration check the relevant interpreter, crate, Cargo, and library paths for the selected recipe and link to the corresponding Project environment field.

- **Compiler** edits workspace source, binds routines to experiments, and displays compiled MLIR and controller output. Set **System file** or **Rust target JSON** in the experiment dialog to attach a saved device profile.
- **Run** executes the selected recipe and displays the recorded schedule, readouts, and artifacts. Local Python and Rust CPU runs can retain simulated readout IQ for plotting and download. **Analyze in Calibration** opens a completed run's results.
- **Calibration** combines sweep setup, results, fits, and revision history with a qubit-by-qubit view of MLIR calibration definitions.
- **Device** shows topology and control resources. Use it to compose electronics, connect control paths, and configure hardware adapters.
- **QEC** includes four simulated detector rounds for each starter. Transmons use the rotated surface code, Neutral Atoms use Steane checks, and Cat Qubits adapt the stock repetition check supports to the X basis. Select a check in the diagram to inspect its Pauli support and syndrome change. The tab also opens recorded decoder evidence from native, command, or hardware adapters at specific runs and points.

Register a Pulse Builder graph as a `visual` routine with the saved `.pulse.json` as its source and `routine.options.language` set to `rust`, `python`, or `mlir`. Select the target and toolchain options for your project. The runner captures the graph, lowers it inside the run snapshot, and records the generated source and node map. **Run** executes and inspects the recipe, and **Calibration** configures and analyzes its sweep. The working project only needs the graph and any declared dependencies. Draft compilation captures the unsaved graph without updating its saved file.

To rebuild the frontend, run the following in the project checkout.

```sh
cd console
npm ci
npm run build:pulse
```

## Use a project you already have

Run `python3 -m pulselab init /path/to/project` or create `pulse-lab.json` at the project root. Opening a workspace indexes file metadata. A routine is loaded or executed when you request compilation or a run.

```json
{
  "version": 1,
  "name": "Transmon control",
  "default_recipe": "experiments/rabi.lab.json",
  "environment": {
    "python": ".venv/bin/python",
    "capi_library": "/opt/cudaq-pulse/lib/libcudaq_pulse_c.so"
  }
}
```

Create a recipe from the current source file or save a `*.lab.json` in the project. A recipe names a routine, its target, fixed inputs, typed sweep axes, and its optional calibration and shot count. An axis such as `detuning_hz` with `unit: "MHz"` displays values in MHz and passes Hz to the routine. Axes can use linear or logarithmic spacing or an explicit list, including integer, Boolean, and text points for routines that accept them. Several axes create a Cartesian grid. Higher dimensions appear as selectable slices. Results from supported workers appear as points finish. Fixed parameters can carry structured JSON for compatible adapters.

Pulse Lab checks for newer source revisions when refreshing the workspace. Edits in the built-in editor use revision checks, so they cannot silently overwrite an external edit. The visual editor saves `*.pulse.json` graphs and materializes ordinary Python or Rust files. Keep the graph for visual edits and use the source diff to review regeneration. Existing handwritten routines may be registered directly. The experiment editor provides typed fixed parameters and a workspace dependency picker alongside the advanced JSON. Each run records the recipe, registered source and dependencies, resolved parameters, environment selection, and returned artifacts. Use **Run experiment** for the current saved recipe or **Reproduce simulation** on a finished recorded simulation to queue its verified captured inputs. A reproduced run records its parent and uses the toolchain paths from the captured profile. Runtime binaries and external services at those paths remain workstation dependencies.

Set **Waveform sample rate** in a recipe and open the controller artifact to inspect its exported I/Q envelope. The viewer displays the recorded samples, frequency, phase, and available branch conditions. An artifact with a waveform definition only shows that definition.

Edit **Controller format** under **Bindings, sweep axes, and adapter options**. Controller v1 supports partitioned targets through **Controller partition**. Set `"controller": {"controller": 1}` in `routine.options` to select partition 1. Compact controller v2 retains supported loops and is available for eligible single-controller targets. SDK exporters can add target metadata to v2. Run presents the original export and its available waveform samples. A controller export error leaves the scheduled program available for inspection.

| Source | How it runs |
| --- | --- |
| Python kernel | `kind: "python"` calls the registered `@pulse.kernel` using the selected interpreter and its native CUDA-Q Pulse extension. Set `options.qudits`, `options.system`, `options.system_file`, or a captured `options.system_factory` (`module:constructor`) for an in-memory system profile. |
| Python experiment script | Set `options.mode: "protocol"` and register a callable that accepts the worker request and returns the response. This supports projects with their own orchestration and analysis. |
| Rust pulse kernel | `kind: "rust"` compiles a registered entry `pub fn lab_kernel(target: &Target) -> Result<Kernel<'_>, BuildError>` with the selected Cargo profile. Set `options.target_json` to the project's Pulse target or use `options.system_file` on a profile that can resolve a full quantum system, including its rotation-area calibration. Captured dependencies may include modules used by the entry. |
| Existing Rust program or another language | `kind: "command"` runs the project-declared argv command using the versioned worker protocol. Use this route for an existing Cargo workspace, project-specific scripts, and other languages. |
| Pulse MLIR or packed input | `kind: "mlir"` or `"packed"` reads input through the selected C ABI. The [native worker notes](native/README.md) describe the supported binding, scheduling, and simulation formats. |

The v1 worker reads one JSON request on stdin and writes one JSON response on stdout. Use stderr for logs. The request carries `action` (`describe`, `compile`, or `run`), `routine`, `project_root`, `point`, ordered `points`, `artifacts_dir`, and execution context such as `backend`, `target`, `shots`, and `calibration`. `project_root` is a working copy of the captured source and declared `routine.dependencies`. Workers may report progress by atomically writing `{"completed_points": N}` to `progress_path` and append finished point previews as newline-delimited `{"index": N, "metrics": {...}}` to `partial_results_path`.

A successful run returns `{"version": 1, "ok": true, "results": [...]}`. Return one result per input point, in the same order, with `point` and numeric `metrics`. Optional per-point `schedule` and `artifacts` feed the inspector. Artifact values are paths relative to `artifacts_dir`. An error uses `{"version": 1, "ok": false, "error": "message"}` and may include diagnostics. For `kind: "command"`, argv supports exact element replacements for `{source}`, `{entry}`, `{project_root}`, and `{artifacts_dir}`. The service invokes a worker only on a run request. Register routines and commands you trust in the selected environment.

**Decoder health** shows recorded decoder calls and named `decoder_`, `decode_`, or `qec_` metrics for the selected point. A command or hardware adapter can register a per-point `decoder_diagnostics` JSON artifact with `version: 1`, optional `decoder` and `status` strings, a `metrics` object of finite numbers, and a `calls` array. Each call uses `function`, with optional `start_ns`, `end_ns`, `latency_ns`, `deadline_ns`, `in_time`, `inputs`, and `answer`. Supply timing in nanoseconds on the same clock. If the artifact omits calls, the view also recognizes explicitly named decoder calls in native branch records. The point inspector labels branch probabilities and uses measured timestamps or reported latency when available.

## Connect an agent

Open **Assistant** from the top bar to review scoped sweep changes and MCP proposals. On wide screens it docks next to the current tab. On smaller screens it opens as a drawer. MCP proposal tools return a `review_url` that opens the exact proposal in its workspace. Applying a proposal saves the reviewed change. A simulator recipe can then run at that saved revision, and hardware recipes use the normal Run review. For a model-driven agent, add an MCP stdio server to your client and point it at the running workspace:

```json
{
  "command": "python3",
  "args": ["-m", "pulselab", "--url", "http://127.0.0.1:8765", "mcp"],
  "cwd": "/path/to/pulse-lab"
}
```

Agent tools can inspect saved or recorded visual programs, source, schedules, points, and run comparisons. They can prepare visual, source, or recipe changes, apply reviewed revisions, submit compilation and simulation, and propose calibrations. Preparing a change returns a proposal ID that can be opened in the agent panel. Applying a proposal and running the resulting experiment are separate operations. The GUI and MCP clients both use the same revision checks and job records.

## Connect a lab adapter

Add a `hardware_backends` entry in `pulse-lab.json` for a site-owned command adapter. Give it an explicit `command` array, allowed `targets`, `max_points`, and `max_shots` per point. Optional `max_total_shots`, `timeout_seconds`, and `dependencies` refine the profile. Set a recipe's `backend` to `hardware:<adapter-name>`.

The operator preview shows the selected backend, target, point count, and shot budget. The execution ticket is single-use and bound to the exact recipe, source, and adapter profile. Compile uses the routine's compiler adapter. The hardware command receives an approved `run` request and owns controller transport, the instrument reservation, and safe cancellation. Pulse Lab includes no vendor driver and the hardware adapter boundary was exercised with a mock instrument only.

An existing Python integration can register an adapter command using its own virtualenv or installed entry point. The command reads a version 1 request from stdin and returns a JSON object with one result per point in request order. The request includes the captured project, routine, target, ordered points, shots, calibration and artifact directory. Return metrics and relative artifact paths so Pulse Lab can display the results under the same experiment. Resolve instrument credentials in the adapter's environment outside the captured project files. A local lab host can serve the GUI directly from the partner's private checkout.

## Compose control electronics

Open **Device → Control electronics**. Use **+ Add control unit** to select a Pulse constructor and set its fields. A DAC has a sample rate, sample grid and minimum pulse size. Assign converters, tone banks, memories and a reference clock to endpoints by selecting existing parts. A reference to the same part preserves sharing. Route drive, probe and return paths through ordered stages, add feedback wires and enter measured delays in nanoseconds. The one-carrier example is an editable starting point.

**Derive control system** uses the workspace's CUDA-Q Pulse Python package. It shows the signal paths, clock and sample grids, pulse bounds, memory and tone constraints, and the timing calculations behind line and feedback latency. With a compatible experiment selected, **Pulse MLIR** shows the native control-system attributes emitted for its device by compiling an empty kernel. Compile the experiment to inspect the full schedule, waveform program and controller export.

Save a `devices/*.electronics.json` file and attach it to a Python or Rust experiment, including a visual program lowered through either frontend. A Rust experiment needs a saved quantum system file for SDK derivation. The recipe records `routine.options.control_composition`. Compilation applies the derived electronics to the selected quantum system and validates its wiring and limits. Each job captures the composition alongside the source and device. A partner adapter can read the captured document and construct the device passed to its existing integration. The site's adapter provides controller transport and instrument access.

In the static browser Lab, design the rack in the same editor, then use **Download composition**. Use **Import electronics file** in the local Lab to open it, derive the SDK control system, and inspect its Pulse MLIR.

## Move a simulation to the browser

Open a compatible direct Pulse MLIR simulation or a visual simulation lowered to Pulse MLIR in **Run → Recorded runs**. In its details, use **Download browser experiment**. Import the result as an experiment bundle in the browser workspace picker. The bundle includes the exact captured source, sweep bindings, shot settings, and compatible device data.

For Python or Rust, select a recorded point with **Scheduled MLIR** and use **Download browser point**. The export checks for a supported single-carrier drive and wait schedule and a reproducible CPU simulation configuration. The bundle recreates that selected point using its compiled program.

In **Edit experiment → Simulator interactions** for a Pulse MLIR experiment, configure exchange, static ZZ, two-photon exchange, and sampled flux response. The fields are stored as routine options and captured with the run.

For calibrated SDK readout on the local Lab, enable **Edit experiment → Simulator readout → Record simulated I/Q samples**. Run records per-shot I/Q for each executed measurement. Open the selected point in Run to inspect its clusters and download `iq-samples.json`. Rust requires a captured system file with a supported dispersive readout model and ideal level assignment.

## Parity and current coverage

The [visual parity matrix](PARITY.md) lists authored operations, inspectable controller behavior, and executed scenarios separately. The core check uses one real 17 × 9 pulse program through Python, Rust, and the C ABI. The visual program checks also cover multi-channel overlap, retained rounds, complex waveform composition, acquisition windows and discriminators, measurement and external classical feedback, and neutral-atom motion on a compatible target. Imported routines can express frontend-specific operations through their own source. An imported script is not counted as visually authored coverage.
