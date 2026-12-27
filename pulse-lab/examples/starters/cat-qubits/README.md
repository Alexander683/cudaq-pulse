# Cat Qubits

**Storage-mode displacement · Python** applies a 32 ns resonant pulse to storage mode `C0` and sweeps its amplitude. **Displacement cancellation · Python** applies a second drive and sweeps its relative phase. The `population` metric reports the probability of finding the storage mode in vacuum, which peaks near π in the cancellation experiment.

Both routines drive the storage directly and have Rust counterparts in Compiler Explorer. The local `cat_chain:1` system describes the storage mode, its buffer and their pump control. Rust compiles against the corresponding target export and simulates the driven storage mode. The visual displacement recipe remains available in the experiment selector. Select a recipe, choose **Open in Run**, and open **Calibration** to inspect its sweep.
