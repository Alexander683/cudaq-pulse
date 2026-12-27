# Transmons

**Lattice Rabi · Python** runs a Gaussian drive amplitude sweep on the lattice transmon. **Lattice Ramsey · Python** applies two approximately π/2 pulses with a 60 ns wait and sweeps the second pulse's phase. Both recipes have Rust counterparts in Compiler Explorer. Choose **Open in Run** after selecting a recipe to execute it and open **Calibration** for the recorded curve.

The earlier visual lattice and Surface-17 recipes are available in the experiment selector. The lattice recipes use the local `transmon_lattice:1` system for the simulator and its corresponding target export for the logical drive and readout lines and tones. The Rust recipes compile against that same target export and require a compatible CUDA-Q Pulse toolchain.
