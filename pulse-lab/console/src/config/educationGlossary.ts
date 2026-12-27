export interface GlossaryEntry {
  term: string;
  shortDefinition: string;
  deepDefinition: string;
  relatedConcepts: string[];
  labContext?: string;
  keyEquations?: string[];
  typicalValues?: string;
  commonPitfalls?: string;
  references?: Array<{ label: string; url?: string }>;
}

export const GLOSSARY: Record<string, GlossaryEntry> = {
  t1: {
    term: "T1",
    shortDefinition: "Energy relaxation time",
    deepDefinition:
      "T1 (energy relaxation time) measures how long a qubit maintains its excited state before decaying to ground state via spontaneous emission. It sets the fundamental timescale for quantum computation — all gate operations must complete within a fraction of T1. Typical values: 50–200 μs for transmons, 0.1–100 s for trapped ions.",
    relatedConcepts: ["t2", "decoherence", "fidelity"],
    labContext:
      `To measure $T_1$ in the lab, **prepare the qubit in the excited state $|1\\rangle$** using a calibrated $\\pi$-pulse, then introduce a variable wait time before readout. You will observe an exponential decay of the excited-state population. 

* **Plot $P(|1\\rangle)$** against the delay and fit it to a decaying exponential.
* If $T_1$ suddenly drops, check for TLS defects by detuning the qubit slightly (e.g., $\\pm 50$ MHz).
* Verify that the dilution refrigerator temperature is stable, as a noisy, fluctuating $T_1$ is a classic hallmark of TLS interactions.`,
    keyEquations: [
      "P(|1\\rangle, t) = e^{-t/T_1}",
      "\\Gamma_1 = 1/T_1",
      "T_2 \\leq 2 T_1",
    ],
    typicalValues:
      `These values depend heavily on the hardware modality. For superconducting transmons, $T_1$ typically ranges between 50 and 500 $\\mu$s. In contrast, trapped ion systems exhibit far longer relaxation times, often spanning from 0.1 to 100 seconds due to their excellent isolation. Silicon spin qubits typically show 1 to 30 seconds, while NV centers achieve 1 to 10 ms even at room temperature.`,
    commonPitfalls:
      `**Common pitfalls** include temporal fluctuations—$T_1$ can vary by a factor of 2 to 5 over several hours due to coupling with strongly interacting **two-level-system (TLS) defects**. Furthermore, readout-induced transitions can masquerade as a short $T_1$, so it is crucial to measure with readout power well below the Quantum Non-Demolition (QND) limit. Finally, insufficient thermalization after cycling a dilution refrigerator can artificially suppress $T_1$ for days.`,
    references: [
      { label: "Krantz et al., Applied Physics Reviews (2019)", url: "https://doi.org/10.1063/1.5089550" },
      { label: "Müller et al., Rep. Prog. Phys. (2019)", url: "https://doi.org/10.1088/1361-6633/ab3a7e" },
      { label: "Wang et al., npj Quantum Information (2022)", url: "https://doi.org/10.1038/s41534-022-00527-1" },
    ],
  },
  t2: {
    term: "T2",
    shortDefinition: "Dephasing time",
    deepDefinition:
      "T2 (dephasing time) measures how long a qubit maintains phase coherence between |0⟩ and |1⟩. T2 ≤ 2·T1 by definition. Ramsey experiments measure T2*, while echo experiments measure T2 (echo). Dephasing is caused by fluctuating fields, charge noise, or flux noise.",
    relatedConcepts: ["t1", "ramsey", "decoherence"],
    labContext:
      `**Measuring $T_2^*$** is done via a Ramsey experiment: apply a $\\pi/2$ pulse, wait a delay $\\tau$, apply another $\\pi/2$ pulse, and sweep $\\tau$. The resulting decay envelope directly yields $T_2^*$.

* To measure $T_2^{(\\text{echo})}$, insert a refocusing $\\pi$-pulse at the midpoint (a Hahn echo).
* If $T_2^*$ is vastly shorter than $2 T_1$, investigate significant low-frequency noise sources by checking flux line filtering and magnetic shielding.
* A clean Ramsey fringe should oscillate; a Gaussian rather than exponential envelope strongly indicates $1/f$ noise.`,
    keyEquations: [
      "P(|1\\rangle, \\tau) = \\frac{1}{2}[1 + \\cos(\\delta\\omega \\tau) e^{-(\\tau/T_2^*)^n}]",
      "1/T_2 = 1/(2T_1) + 1/T_\\phi",
      "T_2 \\leq 2 T_1",
    ],
    typicalValues:
      `For fixed-frequency transmons, both $T_2^*$ and $T_2$ are typically bounded between 50 and 200 $\\mu$s. Tunable transmons suffer more from flux noise, bringing $T_2^*$ down to 5–50 $\\mu$s, though $T_2^{(\\text{echo})}$ can recover to 50–200 $\\mu$s. Trapped ions are highly coherent with $T_2$ extending from 0.1 to 10 seconds. Spin qubits in $^{28}$Si range broadly from 10 $\\mu$s to 10 ms.`,
    commonPitfalls:
      `A frequent error is **confusing $T_2^*$ with $T_2^{(\\text{echo})}$**—always specify the experimental protocol used. Low-frequency flux noise typically manifests as a Gaussian decay in $T_2^*$ but is effectively refocused by a spin echo, yielding echo times up to $10\\times$ longer. Additionally, beware of **photon shot noise**: residual photon population in the readout resonator severely causes dephasing. Ensure all tones are off and the resonator rings down before starting a Ramsey sequence.`,
    references: [
      { label: "Krantz et al., Applied Physics Reviews (2019)", url: "https://doi.org/10.1063/1.5089550" },
      { label: "Ithier et al., Phys. Rev. B (2005)", url: "https://doi.org/10.1103/PhysRevB.72.134519" },
    ],
  },
  rabi_frequency: {
    term: "Rabi Frequency",
    shortDefinition: "Qubit drive strength",
    deepDefinition:
      "The Rabi frequency Ω characterizes the rate at which a qubit oscillates between |0⟩ and |1⟩ under a resonant drive. A π-pulse (duration = π/Ω) performs a complete bit flip. Calibrating the Rabi frequency is the first step in single-qubit gate calibration.",
    relatedConcepts: ["pi_pulse", "amplitude", "rabi_oscillation"],
    labContext:
      `To calibrate the Rabi frequency:

1. **Drive the qubit at resonance** and sweep either the pulse amplitude (power Rabi) or the pulse duration (time Rabi).
2. **Measure $P(|1\\rangle)$**—you should observe clean, sinusoidal oscillations where the first maximum precisely identifies the $\\pi$-pulse.
3. **Troubleshoot rapid decay**: If the oscillations damp out quickly, verify you are strictly on resonance. Even a 1 MHz detuning will induce a visible tilt.
4. For a power Rabi, confirm a strict linear relationship between the DAC amplitude and the extracted Rabi frequency to guarantee the drive chain remains in its linear regime.`,
    keyEquations: [
      "\\Omega_R = \\sqrt{\\Omega^2 + \\delta^2}",
      "P(|1\\rangle, t) = (\\Omega/\\Omega_R)^2 \\sin^2(\\Omega_R t/2)",
      "t_\\pi = \\pi/\\Omega",
    ],
    typicalValues:
      `In superconducting transmons, Rabi frequencies typically range from **10 to 200 MHz**, translating to $\\pi$-pulses completed in a brisk 10–50 ns. Trapped ions are slower, with Rabi frequencies of 10–500 kHz, yielding $\\pi$-pulses in 1–50 $\\mu$s. Spin qubits lie in the middle, generally operating between 1 and 50 MHz.`,
    commonPitfalls:
      `A common mistake is **driving the qubit too hard**, which induces leakage into the non-computational $|2\\rangle$ state. If the Rabi oscillation appears distorted or exhibits a beat frequency, immediately reduce the drive amplitude or introduce **DRAG** corrections. Furthermore, non-linearities in the microwave mixer or amplifier chain can cause the Rabi frequency to saturate at high DAC amplitudes. Always manually verify the $\\pi$-pulse amplitude by directly measuring $P(|1\\rangle)$ at the empirical peak rather than blindly trusting the fit.`,
    references: [
      { label: "Krantz et al., Applied Physics Reviews (2019)", url: "https://doi.org/10.1063/1.5089550" },
      { label: "Koch et al., Phys. Rev. A (2007)", url: "https://doi.org/10.1103/PhysRevA.76.042319" },
    ],
  },
  anharmonicity: {
    term: "Anharmonicity",
    shortDefinition: "Energy level spacing asymmetry",
    deepDefinition:
      "Anharmonicity α is the difference between the 0→1 and 1→2 transition frequencies: α = ω₁₂ − ω₀₁. For transmons, α ≈ −200 to −300 MHz. Sufficient anharmonicity is needed to avoid leakage to non-computational states during fast gates.",
    relatedConcepts: ["transmon", "leakage", "drag"],
    labContext:
      `To measure anharmonicity in the lab:

* **Locate $\\omega_{01}$** using standard single-tone spectroscopy.
* **Execute a two-tone experiment**: Prepare the qubit in the $|1\\rangle$ state using a $\\pi$-pulse, then sweep a second microwave tone to pinpoint the $|1\\rangle \\rightarrow |2\\rangle$ transition at $\\omega_{12}$. 
* The anharmonicity is then simply $\\alpha = \\omega_{12} - \\omega_{01}$ (which is negative for a transmon).
* Alternatively, $\\alpha$ can be extracted by analyzing the distortion in high-power Rabi oscillations. Beware: if $|\\alpha|$ is below 150 MHz, fast gate operations will inevitably suffer from severe leakage.`,
    keyEquations: [
      "\\alpha = \\omega_{12} - \\omega_{01} \\approx -E_C/\\hbar",
      "E_C = e^2/(2C_\\Sigma)",
      "\\omega_{01} \\approx \\sqrt{8 E_J E_C}/\\hbar - E_C/\\hbar",
    ],
    typicalValues:
      `For standard transmons, the anharmonicity is characteristically negative, ranging from **$-200$ to $-300$ MHz**. Xmon geometries share a similar negative profile ($-200$ to $-250$ MHz). In contrast, Fluxonium qubits exhibit a positive anharmonicity, typically spanning **$+100$ to $+500$ MHz**.`,
    commonPitfalls:
      `A major trap is **underestimating state leakage**. Researchers often assume anharmonicity is 'large enough,' but for rapid 20 ns gates, one strictly needs $|\\alpha| > 200$ MHz to suppress leakage below 0.1%. Additionally, temperature-dependent frequency shifts triggered by quasiparticle poisoning can falsely mimic drifts in anharmonicity. When running two-tone spectroscopy, if the signal is weak, ensure your initial $|1\\rangle$ state preparation fidelity is near perfect; a flawed $\\pi$-pulse will severely dilute the transition signal.`,
    references: [
      { label: "Koch et al., Phys. Rev. A (2007)", url: "https://doi.org/10.1103/PhysRevA.76.042319" },
      { label: "Krantz et al., Applied Physics Reviews (2019)", url: "https://doi.org/10.1063/1.5089550" },
    ],
  },
  drag: {
    term: "DRAG",
    shortDefinition: "Derivative Removal by Adiabatic Gate",
    deepDefinition:
      "DRAG is a pulse-shaping technique that adds a derivative component to the quadrature (Q) channel to suppress leakage to the |2⟩ state during single-qubit gates. The DRAG parameter β controls the strength of the correction. Optimal β is found via calibration sweeps.",
    relatedConcepts: ["anharmonicity", "leakage", "pulse_shaping"],
    labContext:
      `To implement DRAG in practice:

1. **Calibrate a basic Gaussian $\\pi$-pulse** first.
2. **Sweep the DRAG coefficient $\\beta$** from $-2$ to $+2$ while measuring the $|1\\rangle$ population after applying leakage-sensitive pulse pairs (such as an $X$ gate followed immediately by another $X$ gate).
3. **Use the AllXY sequence** as a rapid diagnostic tool; uncalibrated DRAG errors will manifest as distinct, recognizable deviations from the ideal AllXY staircase pattern.
4. If the optimal $\\beta$ appears to drift over time, immediately check for drifts in the fundamental qubit frequency or the $|1\\rangle \\rightarrow |2\\rangle$ transition.`,
    keyEquations: [
      "Q(t) = -\\beta \\frac{dI(t)}{dt} (\\alpha_q \\Delta t)^{-1}",
      "\\beta_{opt} \\approx -\\lambda_1/(\\alpha \\sigma^2)",
      "I(t) = A e^{-t^2/(2\\sigma^2)}",
    ],
    typicalValues:
      `The optimal DRAG coefficient $\\beta$ is a dimensionless parameter that typically falls between **0.2 and 2.0**, heavily dependent on the chosen mathematical convention. Applying DRAG dramatically improves gate fidelity; for instance, a 20 ns Gaussian gate might see its leakage plummet from an unacceptable $\\sim 0.5\\%$ down to **$<0.05\\%$**.`,
    commonPitfalls:
      `Be incredibly cautious with the **sign and normalization convention for $\\beta$**, as it varies between different quantum control frameworks. Furthermore, over-optimizing $\\beta$ at a specific detuning is fragile; if the qubit frequency drifts, the DRAG tuning becomes invalid. Remember that DRAG only suppresses **first-order leakage**. If you are pushing gates faster than 15 ns, higher-order derivative corrections or fully numerical optimal control algorithms will be necessary.`,
    references: [
      { label: "Motzoi et al., Phys. Rev. Lett. (2009)", url: "https://doi.org/10.1103/PhysRevLett.103.110501" },
      { label: "Gambetta et al., Phys. Rev. A (2011)", url: "https://doi.org/10.1103/PhysRevA.83.012308" },
    ],
  },
  dispersive_readout: {
    term: "Dispersive Readout",
    shortDefinition: "Qubit state measurement via resonator",
    deepDefinition:
      "In dispersive readout, a qubit is coupled to a resonator whose frequency shifts by ±χ depending on the qubit state. Probing the resonator at its bare frequency produces distinct I/Q signals for |0⟩ and |1⟩, enabling state discrimination without directly measuring the qubit.",
    relatedConcepts: ["iq_plane", "fidelity", "resonator"],
    labContext:
      `To configure dispersive readout:

* **Perform resonator spectroscopy** to locate the bare resonator frequency.
* **Measure the dispersive shift $2\\chi$** by repeating the spectroscopy with the qubit prepared sequentially in $|0\\rangle$ and $|1\\rangle$. This will yield two distinct transmission dips.
* **Select a readout frequency** positioned strategically between these two dips to maximize phase contrast.
* **Optimize readout power** by maximizing I/Q blob separation. Sweep the power and verify that assignment fidelity plateaus; if fidelity drops at higher powers, you are likely driving unwanted qubit transitions.`,
    keyEquations: [
      "\\chi = g^2/\\Delta",
      "\\omega_r^{|0\\rangle} = \\omega_r - \\chi, \\quad \\omega_r^{|1\\rangle} = \\omega_r + \\chi",
      "\\bar{n}_{crit} \\approx \\Delta^2/(4g^2)",
    ],
    typicalValues:
      `Typical dispersive shifts ($2\\chi$) range from **0.5 to 10 MHz**. Readout resonators generally operate in the **6 to 8 GHz** microwave band, requiring an integration time of roughly **300 to 2000 ns**. When fully optimized, standard assignment fidelities achieve between **95% and 99.5%**.`,
    commonPitfalls:
      `A critical failure mode is **driving the readout above the critical photon number $\\bar{n}_{crit}$**, which forces the dispersive approximation to violently break down and causes state mixing mid-measurement. Additionally, strong coupling can induce **Purcell decay**, where the qubit loses energy through the resonator, artificially lowering $T_1$; this often necessitates a dedicated Purcell filter if the resonator bandwidth $\\kappa$ is large. Finally, a weak dispersive shift ($\\chi < \\kappa/2$) will cause the $|0\\rangle$ and $|1\\rangle$ responses to overlap, fundamentally capping your maximum readout fidelity.`,
    references: [
      { label: "Blais et al., Phys. Rev. A (2004)", url: "https://doi.org/10.1103/PhysRevA.69.062320" },
      { label: "Walter et al., PRApplied 7, 054020 (2017)", url: "https://doi.org/10.1103/PhysRevApplied.7.054020" },
      { label: "Krantz et al., Applied Physics Reviews (2019)", url: "https://doi.org/10.1063/1.5089550" },
    ],
  },
  fidelity: {
    term: "Fidelity",
    shortDefinition: "Gate or measurement accuracy",
    deepDefinition:
      "Fidelity quantifies how close an operation is to ideal. Gate fidelity F = 1 − ε, where ε is the error rate. Measured via randomized benchmarking (single-qubit) or interleaved RB (two-qubit). State-of-the-art: >99.9% for single-qubit, >99.5% for two-qubit gates.",
    relatedConcepts: ["randomized_benchmarking", "error_rate"],
    labContext:
      `To rigorously measure fidelity in the lab:

1. **Run single-qubit RB** using sequence lengths spanning from 1 to roughly 1000 Cliffords. Aim for 50–100 distinct random sequences at each length.
2. **Fit the exponential decay** of the ground-state survival probability to extract the average error per Clifford.
3. **For two-qubit gates**, employ interleaved RB by strategically inserting the target gate between completely random Cliffords.
4. If the resulting decay curve is non-exponential or excessively noisy, either increase your shot count or actively check for leakage to $|2\\rangle$, which manifests as a rapid, separate decay component.`,
    keyEquations: [
      "F = 1 - \\varepsilon_{avg}",
      "P(m) = A p^m + B",
      "\\varepsilon_{avg} = (1 - p) \\frac{d - 1}{d}",
      "F_{interleaved} = 1 - (1 - p_{int}/p_{ref}) \\frac{d - 1}{d}",
    ],
    typicalValues:
      `State-of-the-art single-qubit gate fidelities reliably reach **99.9% to 99.99%**. Two-qubit gates are more challenging, generally achieving **99.0% to 99.8%** in transmons and **>99.5%** in trapped ions. Measurement fidelity typically lags slightly behind, clustering in the **95% to 99.5%** range.`,
    commonPitfalls:
      `It is crucial to remember that **Randomized Benchmarking (RB) only reports an average error rate**, often masking severe coherent errors that will devastate specific algorithmic circuits. While State Preparation and Measurement (SPAM) errors do not skew the RB decay rate, they do alter the fit offsets ($A$ and $B$). 

If you observe a distinct bump or kink in your RB decay curve, you are likely suffering from **state leakage or non-Markovian noise**. Furthermore, interleaved RB can dangerously underestimate gate errors if the target gate introduces different noise correlations than the surrounding reference Cliffords.`,
    references: [
      { label: "Magesan et al., Phys. Rev. Lett. (2012)", url: "https://doi.org/10.1103/PhysRevLett.109.080505" },
      { label: "Knill et al., Phys. Rev. A (2008)", url: "https://doi.org/10.1103/PhysRevA.77.012307" },
    ],
  },
  logical_error_rate: {
    term: "Logical Error Rate",
    shortDefinition: "Error rate of encoded qubit",
    deepDefinition:
      "The logical error rate is the probability of an undetectable error on a logical qubit encoded in a QEC code. It decreases exponentially with code distance d when physical error rates are below threshold. The key metric for quantum error correction performance.",
    relatedConcepts: ["qec", "code_distance", "threshold"],
    labContext:
      `To accurately measure the logical error rate:

* **Encode a logical qubit** into your chosen QEC code.
* Run repeated rounds of **syndrome extraction**, then feed the results to a decoder to verify the final logical outcome.
* **Gather massive statistics**: You require a minimum of $\\sim 10,000$ shots to confidently resolve error rates below $1\\%$.
* **Compare protocols**: Run both memory experiments (where a logical $|0\\rangle$ is prepared, idled, and measured) and active logical gate experiments.
* Plot the logical error rate against the number of QEC rounds; for a memory experiment, this should exhibit a strictly linear growth.`,
    keyEquations: [
      "p_L \\approx C \\cdot (p/p_{th})^{\\lfloor(d+1)/2\\rfloor}",
      "\\Lambda = p_L(d) / p_L(d+2)",
      "p_L \\approx 0.03 (p/p_{th})^{(d+1)/2}",
    ],
    typicalValues:
      `Below threshold, increasing the code distance lowers the logical error rate. The suppression per step depends on the physical noise, syndrome extraction circuit, and decoder.`,
    commonPitfalls:
      `When reporting $p_L$, remember that it depends heavily on your **choice of decoder** (e.g., MWPM vs. Union-Find); always specify the decoder explicitly. Additionally, highly correlated errors—such as cosmic ray impacts or sudden TLS bursts—can trigger catastrophic logical failures that entirely bypass standard independent error models. 

If your $p_L$ fails to improve as you scale the code distance, your physical error rates are almost certainly above the fault-tolerant threshold. Always re-verify your base qubit and gate fidelities before assuming a flaw in the QEC code.`,
    references: [
      { label: "Fowler et al., Phys. Rev. A (2012)", url: "https://doi.org/10.1103/PhysRevA.86.032324" },
    ],
  },
  syndrome: {
    term: "Syndrome",
    shortDefinition: "Error signature pattern",
    deepDefinition:
      "A syndrome is the set of parity check outcomes from measuring stabilizer operators. Each error pattern maps to a unique syndrome, allowing the decoder to identify and correct errors without measuring the data qubits directly.",
    relatedConcepts: ["stabilizer", "decoder", "qec"],
    labContext:
      `Executing syndrome extraction in the lab involves several steps:

1. After every QEC round, measure all stabilizer ancilla qubits to generate a **syndrome**—a binary string of $\\pm 1$ outcomes.
2. **Visualize this data** as a 3D space-time graph. Here, each node represents an ancilla measurement, and edges connect 'defects' (unexpected sign flips).
3. In this graph, a standard single-qubit error reliably manifests as a clean pair of adjacent defects.
4. If you observe an abnormally high rate of **isolated single defects**, strongly suspect poor measurement fidelity on the ancillas themselves.`,
    keyEquations: [
      "s_i = \\langle\\psi|S_i|\\psi\\rangle \\in \\{+1, -1\\}",
      "\\sigma_X \\text{ error } \\rightarrow \\text{flips Z-stabilizers}",
      "\\sigma_Z \\text{ error } \\rightarrow \\text{flips X-stabilizers}",
    ],
    typicalValues:
      `In superconducting architectures, the syndrome extraction rate operates at a brisk **1 to 5 $\\mu$s per round**. The data volume generated is immense, scaling as $d^2$ ancilla measurements multiplied by $N$ rounds. The expected rate of detection events (flips) per round roughly scales as $\\sim p \\cdot d^2$, where $p$ is the baseline physical error rate.`,
    commonPitfalls:
      `A frequent oversight in QEC is mishandling **ancilla measurement errors**, which create 'timelike' defects in the 3D syndrome graph. Your decoder must be sophisticated enough to natively handle these alongside spatial data qubit errors. Furthermore, correlated errors—like coherent leakage or cosmic rays—often generate highly anomalous syndrome patterns that easily fool basic minimum-weight perfect matching decoders. 

Always verify that the syndrome extraction circuit itself isn't a net negative; rigorously benchmark your ancilla readout fidelity independently.`,
    references: [
      { label: "Dennis et al., J. Math. Phys. (2002)", url: "https://doi.org/10.1063/1.1499754" },
    ],
  },
  stabilizer: {
    term: "Stabilizer",
    shortDefinition: "Parity check operator",
    deepDefinition:
      "Stabilizers are multi-qubit Pauli operators that define the code space. Measuring a stabilizer returns +1 (no error) or −1 (error detected) without disturbing the encoded information. Surface codes use X-type and Z-type stabilizers on alternating plaquettes.",
    relatedConcepts: ["syndrome", "surface_code", "parity"],
    labContext:
      `To calibrate stabilizers for a surface code:

* Measure **X-type stabilizers** by systematically applying CNOT gates from a central ancilla targeting its four adjacent data qubits in a highly specific schedule, followed by ancilla readout.
* **Z-type stabilizers** operate identically, but the CNOT direction is strictly reversed (data to ancilla).
* The CNOT scheduling is non-negotiable; it strictly governs how physical errors propagate through the lattice.
* Rigorously **verify each stabilizer independently** by preparing the data qubits in known parity states and confirming that the measured ancilla outcomes exactly match theoretical predictions.`,
    keyEquations: [
      "S_X = X_1 X_2 X_3 X_4 \\quad \\text{(X-plaquette)}",
      "S_Z = Z_1 Z_2 Z_3 Z_4 \\quad \\text{(Z-plaquette)}",
      "[S_i, S_j] = 0 \\quad \\forall i,j",
    ],
    typicalValues:
      `Stabilizer measurement fidelities must be exceptionally high, typically targeted between **95% and 99%**. A single extraction round requires a circuit depth of **4 to 6 CNOT layers** followed immediately by readout. For a standard distance-$d$ surface code, the architecture strictly requires $d^2 - 1$ distinct stabilizer plaquettes.`,
    commonPitfalls:
      `The **ordering of CNOT gates** in the stabilizer circuit is absolutely critical—an incorrect sequence readily introduces 'hook errors' that propagate diagonally and effectively cripple the code distance. Additionally, weight-2 boundary stabilizers invariably possess different noise characteristics compared to bulk weight-4 stabilizers, demanding fully independent calibration routines. 

If you observe the baseline stabilizer eigenvalues drifting over the course of hours, suspect underlying physical qubit frequency drift, which inevitably induces gate errors within the extraction circuit.`,
    references: [
      { label: "Fowler et al., Phys. Rev. A (2012)", url: "https://doi.org/10.1103/PhysRevA.86.032324" },
      { label: "Gottesman, arXiv (1997)", url: "https://doi.org/10.48550/arXiv.quant-ph/9705052" },
    ],
  },
  surface_code: {
    term: "Surface Code",
    shortDefinition: "Leading QEC code",
    deepDefinition:
      "The surface code is a topological quantum error-correcting code defined on a 2D grid. It requires only nearest-neighbor interactions and has a relatively high error threshold (~1%). Logical qubits are encoded in the topology of the lattice, with distance d requiring O(d²) physical qubits.",
    relatedConcepts: ["qec", "code_distance", "threshold"],
    labContext:
      `To execute a surface code experiment:

* **Hardware Prep**: Ensure you have a functional 2D grid with nearest-neighbor connectivity, allocating $d^2$ data qubits and $d^2 - 1$ ancilla qubits for a distance $d$ code.
* **Calibration**: Rigorously calibrate every single physical qubit and entangling gate across the entire patch.
* **Syndrome Benchmarking**: Run and benchmark the full syndrome extraction circuit to ensure the ancillas do not introduce excessive errors.
* **Memory Experiment**: Prepare a logical $|0\rangle$ or $|+\rangle$, execute $N$ rounds of stabilizer measurements, and decode. You are looking for the hallmark of fault-tolerance: the logical error rate $p_L$ must decrease as you scale from $d=3$ to $d=5$.`,
    keyEquations: [
      "n = 2d^2 - 1 \\quad \\text{(total qubits)}",
      "p_L \\approx C \\cdot (p/p_{th})^{\\lfloor(d+1)/2\\rfloor}",
      "p_{th} \\approx 0.5\\% - 1.1\\%",
    ],
    typicalValues:
      `Surface code overhead scales quadratically. A distance $d=3$ patch requires 17 physical qubits, $d=5$ requires 49, and $d=7$ needs 97. The effective overhead depends on the hardware topology and native gate set.`,
    commonPitfalls:
      `A common pitfall is assuming uniformity: **not all physical qubits in a grid perform equally**. A single defective qubit or highly noisy coupler will completely dominate and bottleneck the logical error rate. Furthermore, leakage into $|2\rangle$ rapidly accumulates over successive QEC rounds unless actively flushed using dedicated leakage reduction circuits. Note that the standard $\sim 1\%$ threshold assumes independent, depolarizing noise; highly correlated errors like crosstalk or cosmic ray impacts significantly degrade the effective threshold.`,
    references: [
      { label: "Fowler et al., Phys. Rev. A (2012)", url: "https://doi.org/10.1103/PhysRevA.86.032324" },
      { label: "Krinner et al., Nature (2022)", url: "https://doi.org/10.1038/s41586-022-04566-8" },
    ],
  },
  code_distance: {
    term: "Code Distance",
    shortDefinition: "Error correction strength",
    deepDefinition:
      "Code distance d is the minimum number of physical errors needed to cause a logical error. A distance-d code can correct ⌊(d−1)/2⌋ errors. Increasing distance improves protection but requires more physical qubits: a distance-d surface code uses (2d²−1) qubits.",
    relatedConcepts: ["surface_code", "logical_error_rate"],
    labContext:
      `When designing an algorithm's resource footprint:

1. **Estimate requirements**: Choose your code distance based on the target $p_L$ and your device's physical error rate $p$, using the scaling formula $p_L \approx C (p/p_{th})^{(d+1)/2}$.
2. **Start small**: Always validate your entire QEC software pipeline with a minimal $d=3$ patch first.
3. **Scale carefully**: When stepping up in distance, remember that the physical qubit requirement grows quadratically. Ensure your device not only has sufficient qubits but that these marginal qubits meet strict calibration quality thresholds.`,
    keyEquations: [
      "\\text{corrects } \\lfloor(d-1)/2\\rfloor \\text{ errors}",
      "n_{data} = d^2, \\quad n_{ancilla} = d^2 - 1",
      "p_L \\propto (p/p_{th})^{\\lfloor(d+1)/2\\rfloor}",
    ],
    typicalValues:
      `Code distance dictates error correction strength. A $d=3$ code corrects exactly 1 error using 17 qubits. A $d=5$ code corrects 2 errors with 49 qubits, and $d=7$ corrects 3 errors with 97 qubits. Scaling to a massive $d=11$ corrects 5 errors (241 qubits). The ultimate fault-tolerant target often cited is $d=17$, demanding a staggering $\sim 577$ physical qubits per single logical qubit.`,
    commonPitfalls:
      `A fundamental misunderstanding is believing that adding qubits always helps. **Increasing distance only suppresses errors if your physical error rate $p$ is strictly below the threshold $p_{th}$**; if $p > p_{th}$, scaling up the code exponentially worsens the logical error rate. Because the overhead scales as $O(d^2)$, resource requirements explode rapidly. Odd distances ($d=3, 5, 7$) are strongly preferred due to boundary symmetries. Finally, correlated errors or fabrication defects often create 'weak links', meaning your *effective* distance might be functionally lower than the nominal distance.`,
    references: [
      { label: "Fowler et al., Phys. Rev. A (2012)", url: "https://doi.org/10.1103/PhysRevA.86.032324" },
    ],
  },
  decoder: {
    term: "Decoder",
    shortDefinition: "Error correction algorithm",
    deepDefinition:
      "A decoder takes syndrome measurements and determines the most likely error pattern. Common decoders: Minimum Weight Perfect Matching (MWPM), Union-Find, belief propagation, and tensor network methods. Decoder speed and accuracy directly impact QEC performance.",
    relatedConcepts: ["syndrome", "mwpm", "qec"],
    labContext:
      `Evaluating a decoder requires both offline and real-time benchmarking:

* **Accuracy Check**: Feed raw experimental syndrome data into the decoder and compare its predicted Pauli corrections against the known logical outcome of a memory experiment.
* **Latency Measurement**: Track the precise wall-clock time from syndrome ingestion to correction output.
* **Real-time Constraints**: For active, real-time QEC in superconducting systems, the decoder absolutely must return a result before the next syndrome round begins (typically a strict $\sim 1$ $\mu$s deadline).
* **Profiling**: Always profile MWPM algorithms directly on your physical data, as dynamic graph construction often dominates runtime scaling for larger code distances.`,
    keyEquations: [
      "\\text{MWPM: minimize } \\sum w(e_i) \\text{ subject to matching defects}",
      "\\text{Union-Find: } O(d^2 \\alpha(d^2)) \\text{ per round}",
      "\\text{Belief propagation: iterative message-passing}",
    ],
    typicalValues:
      `Minimum Weight Perfect Matching (MWPM) provides near-optimal accuracy for independent noise models. In contrast, the Union-Find decoder runs approximately **$2\times$ faster** than MWPM, albeit at the cost of a slightly lower effective threshold (0.5–1% drop). Modern GPU-accelerated decoders can process $d \leq 15$ patches in under 1 $\mu$s, while custom FPGA decoders achieve ultra-low latencies of $\sim 100$ ns for $d \leq 7$.`,
    commonPitfalls:
      `A classic algorithmic failure is **assuming strictly independent noise** when calibrating the decoder's graph edge weights. This leads to wildly suboptimal decoding when faced with real-world correlated noise—always utilize actual device noise profiling to assign weights. Additionally, **decoder timeout** is catastrophic in real-time control; if the decoder cannot keep pace with the physical syndrome extraction rate, the backlog diverges to infinity. Finally, your decoder's matching graph must perfectly map the specific microscopic syndrome extraction circuit, explicitly including anisotropic hook errors.`,
    references: [
      { label: "Higgott, ACM Trans. Quantum Computing (2022) — PyMatching", url: "https://doi.org/10.1145/3505637" },
      { label: "Delfosse & Nickerson, arXiv (2021) — Union-Find", url: "https://doi.org/10.48550/arXiv.1709.06218" },
      { label: "Battistel et al., arXiv (2023) — Real-time decoding", url: "https://doi.org/10.48550/arXiv.2303.00054" },
    ],
  },
  threshold: {
    term: "Threshold",
    shortDefinition: "QEC breakeven point",
    deepDefinition:
      "The error threshold is the physical error rate below which increasing code distance reduces logical error rate. For the surface code, the threshold is approximately 1%. Operating below threshold enables exponential suppression of logical errors with increasing code size.",
    relatedConcepts: ["surface_code", "code_distance", "logical_error_rate"],
    labContext:
      `To experimentally map the fault-tolerant threshold:

1. **Run memory experiments** across multiple distances (e.g., $d=3, 5, 7$) while intentionally sweeping a synthetic or controllable physical error rate.
2. **Plot the results**: Graph the logical error rate $p_L$ against the physical error rate $p$ for each distance.
3. **Locate the crossing**: The distinct point where all lines intersect is your empirical threshold. Below this point, scaling up distance improves fidelity.
4. **Fit the data**: Rigorously extract the exact threshold by fitting your data to a universal scaling ansatz.
5. If the curves fail to cross entirely, your baseline error rates are too high, or unmitigated correlated errors are breaking the code.`,
    keyEquations: [
      "p_L(d,p) = C (p/p_{th})^{\\lfloor(d+1)/2\\rfloor}",
      "\\text{At } p = p_{th}: p_L \\text{ is independent of } d",
      "\\Lambda = p_L(d)/p_L(d+2)",
    ],
    typicalValues:
      `Under realistic circuit-level noise with an MWPM decoder, the surface code threshold typically sits between **0.5% and 1.1%**. In idealized phenomenological models, it artificially inflates to $\sim 3\%$, and under pure code capacity models, it jumps to $\sim 11\%$.`,
    commonPitfalls:
      `Never blindly compare threshold values published by different research groups unless you confirm they are using the exact same underlying **noise model** (e.g., circuit-level vs. phenomenological). Furthermore, finite-size scaling effects at small distances ($d=3, 5$) can severely distort empirical threshold crossings, making them appear artificially high or low compared to the true asymptotic limit. Keep in mind that physical leakage, parasitic crosstalk, and non-Markovian noise will universally suppress the *effective* threshold well below theoretical independent-noise predictions.`,
    references: [
      { label: "Dennis et al., J. Math. Phys. (2002)", url: "https://doi.org/10.1063/1.1499754" },
      { label: "Stephens, Phys. Rev. A (2014)", url: "https://doi.org/10.1103/PhysRevA.89.022321" },
    ],
  },
  iq_plane: {
    term: "I/Q Plane",
    shortDefinition: "Measurement signal space",
    deepDefinition:
      "The I/Q plane represents the two quadratures (in-phase and quadrature) of a microwave measurement signal. Qubit states |0⟩ and |1⟩ map to distinct clusters in this plane. The separation between clusters determines measurement fidelity.",
    relatedConcepts: ["dispersive_readout", "fidelity"],
    labContext:
      `To calibrate and analyze the I/Q plane:

* **Gather Data**: Collect thousands of single-shot I/Q points by preparing the qubit strictly in $|0\rangle$, followed by preparing it in $|1\rangle$ using a calibrated $\pi$-pulse.
* **Plot and Fit**: Plot the raw demodulated signals as a 2D scatter plot. Fit each state's distinct blob to a 2D Gaussian distribution.
* **Discriminate**: Calculate and draw the optimal linear discriminator boundary (or utilize an SVM/neural network for multi-state readout).
* **Optimize**: The geometrical separation-to-width ratio (SNR) directly dictates your fidelity. If the Gaussian tails overlap excessively, carefully increase the readout power or lengthen the integration time, but monitor closely for QND limit violations.`,
    keyEquations: [
      "\\text{SNR} = \\frac{|\\mu_1 - \\mu_0|}{\\sqrt{\\sigma_0^2 + \\sigma_1^2}}",
      "F_{assign} = 1 - P(0|1)/2 - P(1|0)/2",
      "I + iQ = \\int_0^T s(t) e^{-i\\omega_r t} dt",
    ],
    typicalValues:
      `At optimal calibration, the I/Q plane exhibits a clean cluster separation of **2 to 10 standard deviations ($\sigma$)**. This spatial separation drives single-shot assignment fidelities of **95% to 99.5%**. The readout integration time typically spans 300 to 2000 ns, while the dispersive phase shift yields an effective rotation angle in the IQ plane of 30 to 180 degrees between the $|0\rangle$ and $|1\rangle$ states.`,
    commonPitfalls:
      `A highly disruptive pitfall is the appearance of a **third cluster** in the I/Q plane caused by $|2\rangle$ state leakage or anomalous thermal population. If unaccounted for, this cluster will heavily bias your linear discriminator; always inspect your scatter plots and exclude severe outliers. Because optimal readout frequency and power drift directly with the bare qubit frequency, you must immediately re-optimize readout after any frequency tune-up. Finally, remember that raw assignment fidelity artificially convolutes pure measurement errors with mid-readout $T_1$ decay events.`,
    references: [
      { label: "Walter et al., PRApplied 7, 054020 (2017)", url: "https://doi.org/10.1103/PhysRevApplied.7.054020" },
      { label: "Magesan et al., Phys. Rev. Lett. (2015)", url: "https://doi.org/10.1103/PhysRevLett.114.200501" },
    ],
  },
  pi_pulse: {
    term: "π-Pulse",
    shortDefinition: "Single-qubit bit flip",
    deepDefinition:
      "A π-pulse rotates the qubit state by 180° on the Bloch sphere, implementing a bit flip (|0⟩ → |1⟩). Its duration and amplitude are determined by the Rabi frequency: t_\\pi = \\pi/\\Omega. Precise calibration of the π-pulse is essential for all quantum gate operations.",
    relatedConcepts: ["rabi_frequency", "bloch_sphere"],
    labContext:
      `To achieve high-precision $\pi$-pulse calibration:

1. **Coarse Tune**: Execute a standard Rabi sequence, sweeping the microwave amplitude at a fixed duration. Locate the first absolute population inversion peak to find the rough $\pi$-amplitude.
2. **Verification**: Prepare $|0\rangle$, apply the new pulse, and instantly verify that $P(|1\rangle)$ exceeds 99%.
3. **Error Amplification**: For fine-tuning, apply a sequence of $N$ consecutive $\pi$-pulses ($N=1, 3, 5, 7\dots$). Small rotational errors will accumulate linearly with $N$.
4. **Optimization**: Plot $P(|1\rangle)$ against $N$. Fine-tune the DAC amplitude until the state oscillates immaculately between $|0\rangle$ and $|1\rangle$ with zero visible amplitude decay across deep sequences.`,
    keyEquations: [
      "t_\\pi = \\pi/\\Omega",
      "A_\\pi = \\pi\\hbar\\Omega/(\\mu V_{rms})",
      "\\varepsilon_N \\approx N \\frac{\\delta\\Omega}{\\Omega}",
    ],
    typicalValues:
      `For superconducting transmons, a standard $\pi$-pulse operates at a brisk **20 to 50 ns** duration, requiring a DAC amplitude of roughly 50 to 200 mV. Trapped ions are considerably slower, executing $\pi$-pulses in 1 to 50 $\mu$s, while spin qubits fall in the 50 to 500 ns range. Across all modalities, high-fidelity operations require an exceptionally tight calibration precision of $\Delta\Omega/\Omega < 0.1\%$.`,
    commonPitfalls:
      `Experimentalists often forget that $\pi$-pulse amplitudes drift significantly over a matter of hours due to analog mixer gain fluctuations or DAC thermal cycling—**recalibrate at least daily**. Furthermore, amplitude errors and detuning errors are perfectly degenerate in a simple Rabi experiment. You must utilize a Ramsey sequence to lock in the exact frequency *before* sweeping the Rabi amplitude. Even a microscopic over- or under-rotation constitutes a systematic coherent error that will disastrously compound across deep multi-gate circuits.`,
    references: [
      { label: "Krantz et al., Applied Physics Reviews (2019)", url: "https://doi.org/10.1063/1.5089550" },
      { label: "Rol et al., Phys. Rev. A (2017)", url: "https://doi.org/10.1103/PhysRevA.96.022330" },
    ],
  },
  bloch_sphere: {
    term: "Bloch Sphere",
    shortDefinition: "Qubit state visualization",
    deepDefinition:
      "The Bloch sphere is a geometric representation of a single qubit state. The north pole is |0⟩, south pole is |1⟩, and points on the equator are superposition states. Rotations on the Bloch sphere correspond to single-qubit gates.",
    relatedConcepts: ["pi_pulse", "rabi_frequency"],
    labContext:
      `To visualize a state via the Bloch sphere:

* **Run Quantum State Tomography (QST)**: Systematically measure the expectation values of the $X$, $Y$, and $Z$ Pauli operators by applying specific pre-readout rotations (e.g., $Y/2$ to measure $X$).
* **Reconstruct the Vector**: Assemble the coordinates $(\langle X \rangle, \langle Y \rangle, \langle Z \rangle)$. This vector perfectly defines the $2\times 2$ density matrix.
* **Diagnose Errors**: Use the visualization to hunt down specific calibration flaws. For instance, a perfect $\pi/2$ pulse must terminate exactly on the equator. A Ramsey experiment should trace a beautiful, spiraling great circle that slowly decays inward toward the $Z$-axis.`,
    keyEquations: [
      "|\\psi\\rangle = \\cos(\\theta/2)|0\\rangle + e^{i\\phi}\\sin(\\theta/2)|1\\rangle",
      "\\vec{r} = (\\sin\\theta\\cos\\phi, \\sin\\theta\\sin\\phi, \\cos\\theta)",
      "\\rho = \\frac{I + \\vec{r}\\cdot\\vec{\\sigma}}{2}",
    ],
    typicalValues:
      `On the Bloch sphere, a perfectly pure quantum state possesses a radius vector length of **$|r| = 1$**, resting exactly on the surface. A fully mixed, completely classical state collapses to the origin ($|r| = 0$). Driven by environmental noise, $T_1$ energy decay forcefully drags the state vector toward the north pole: $\vec{r} \rightarrow (0, 0, +1)$. Conversely, pure $T_2$ dephasing shrinks the equatorial components ($r_x, r_y \rightarrow 0$) while leaving the longitudinal $r_z$ component entirely untouched.`,
    commonPitfalls:
      `A common conceptual trap is trying to apply the Bloch sphere to multi-qubit systems. **The Bloch sphere strictly represents single, unentangled qubits**; it possesses zero mathematical capacity to visualize entanglement or non-local correlations. If experimental tomography places your state deep inside the sphere ($|r| < 1$), it could be a genuinely mixed state, *or* it could simply reflect severe readout infidelity. Always vigorously correct for SPAM (State Preparation and Measurement) errors before attempting to interpret reconstructed Bloch vectors.`,
    references: [
      { label: "Nielsen & Chuang, Quantum Computation and Quantum Information (2010)", url: "https://doi.org/10.1017/CBO9780511976667" },
      { label: "Krantz et al., Applied Physics Reviews (2019)", url: "https://doi.org/10.1063/1.5089550" },
    ],
  },
  decoherence: {
    term: "Decoherence",
    shortDefinition: "Loss of quantum information",
    deepDefinition:
      "Decoherence is the process by which a qubit loses its quantum properties through interaction with the environment. It encompasses both energy relaxation (T1) and dephasing (T2). Minimizing decoherence is the central challenge in building quantum computers.",
    relatedConcepts: ["t1", "t2"],
    labContext:
      `To build a comprehensive decoherence profile:

1. **Measure Both Axes**: Continuously run $T_1$ (relaxation) and Ramsey/echo $T_2$ (dephasing) sequences back-to-back over a multi-hour window.
2. **Analyze the Ratio**: If your measured $T_2$ is dramatically shorter than $2 T_1$, pure dephasing is your dominant error source. Immediately investigate local flux noise, charge noise, or resonator photon shot noise.
3. **Statistical Tracking**: Plot the extracted coherence times as long-term histograms rather than single point-estimates.
4. **Identify Defects**: A distinctly bimodal $T_1$ histogram strongly suggests the qubit is interacting with a fluctuating Two-Level System (TLS) defect.`,
    keyEquations: [
      "1/T_2 = 1/(2T_1) + 1/T_\\phi",
      "\\Gamma_\\phi = 1/T_\\phi",
      "\\rho_{10}(t) = \\rho_{10}(0) e^{-t/T_2}",
    ],
    typicalValues:
      `Decoherence profiles are highly platform specific. Modern transmons exhibit $T_1$ times of 50–500 $\mu$s and $T_2$ times of 50–200 $\mu$s. Trapped ions are vastly more isolated, with $T_1 > 1$ s and $T_2$ ranging from 0.1 to 10 seconds. Isotopically pure silicon spin qubits show immense $T_1$ times (1–30 s) with broad $T_2^*$ distributions (10 $\mu$s to 10 ms). Remarkably, NV centers maintain macroscopic coherence at room temperature, with $T_1 \approx 6$ ms and $T_2 \approx 1$ ms.`,
    commonPitfalls:
      `Never treat 'decoherence' as a singular, monolithic metric. **$T_1$, $T_2^*$, $T_2^{(\text{echo})}$, and $T_2^{(\text{CPMG})}$ probe completely different frequency bands of the environmental noise spectrum.** Furthermore, simple exponential decay models fail spectacularly in the presence of strong non-Markovian effects like $1/f$ charge noise; you must utilize stretched exponentials or Gaussian fits instead. Finally, if you observe a sudden, massive drop in coherence that spontaneously recovers hours later, you are almost certainly witnessing a TLS defect thermally coupling and decoupling from your qubit.`,
    references: [
      { label: "Krantz et al., Applied Physics Reviews (2019)", url: "https://doi.org/10.1063/1.5089550" },
      { label: "Müller et al., Rep. Prog. Phys. (2019)", url: "https://doi.org/10.1088/1361-6633/ab3a7e" },
      { label: "Bylander et al., Nature Physics (2011)", url: "https://doi.org/10.1038/nphys1994" },
    ],
  },
  pulse_shaping: {
    term: "Pulse Shaping",
    shortDefinition: "Waveform engineering",
    deepDefinition:
      "Pulse shaping tailors the time-domain envelope of control signals to optimize gate fidelity, minimize leakage, and reduce spectral bandwidth. Common shapes: Gaussian, DRAG, flat-top with cosine edges, Slepian sequences. The choice of pulse shape affects both speed and accuracy.",
    relatedConcepts: ["drag", "gaussian", "bandwidth"],
    labContext:
      `To engineer high-fidelity waveforms:

* **A/B Testing**: Directly substitute different digital envelopes (square, Gaussian, cosine-edge) into the exact same gate schedule, then benchmark fidelity changes using RB or AllXY.
* **Leakage Control**: Rely on pure Gaussian pulses for tight spectral containment, but immediately apply DRAG derivative corrections to nullify the resulting $|1\rangle \rightarrow |2\rangle$ leakage.
* **Two-Qubit Optimization**: For slow entangling gates, deploy flat-top pulses with gentle cosine-squared edges to fiercely minimize spectral splatter onto neighboring, spectator qubits.
* **Hardware Verification**: Never trust the Python array. Always verify the actual physical output on an analog oscilloscope to check for severe DAC quantization or filter distortion.`,
    keyEquations: [
      "\\text{Gaussian: } A e^{-t^2/(2\\sigma^2)}",
      "\\text{Cosine edge: } A \\frac{1 - \\cos(\\pi t/t_{rise})}{2}",
      "\\Delta f \\approx 1/(2\\pi\\sigma)",
      "\\text{DRAG: } I(t) + i\\beta \\frac{dI(t)}{dt}",
    ],
    typicalValues:
      `For Gaussian single-qubit pulses, the standard deviation $\sigma$ is usually set to **4 to 10 ns** within a total gate envelope of 20 to 40 ns. For square flat-top pulses used in two-qubit gates, cosine-edge rise times are smoothed to **4 to 8 ns** to prevent high-frequency transients, enclosing a flat plateau of 20 to 100 ns. This careful shaping restricts the spectral bandwidth to a clean 30–80 MHz.`,
    commonPitfalls:
      `A common mistake is programming perfectly square pulses. **Infinitely sharp pulse edges generate massive high-frequency spectral splatter**, forcefully driving leakage to $|2\rangle$ and bleeding crosstalk into adjacent qubits. Furthermore, your DAC's sample rate places a hard limit on waveform fidelity—at 1 GS/s, a 4 ns rise time is constructed from a pitiful 4 digital samples. Be intensely aware that physical cable reflections and cryogenic filter roll-off will violently distort the wave before it hits the chip; advanced digital **predistortion calibration** is mandatory.`,
    references: [
      { label: "Motzoi et al., Phys. Rev. Lett. (2009)", url: "https://doi.org/10.1103/PhysRevLett.103.110501" },
      { label: "Krantz et al., Applied Physics Reviews (2019)", url: "https://doi.org/10.1063/1.5089550" },
      { label: "Werninghaus et al., npj Quantum Information (2021)", url: "https://doi.org/10.1038/s41534-020-00346-2" },
    ],
  },
  randomized_benchmarking: {
    term: "Randomized Benchmarking",
    shortDefinition: "Gate error characterization",
    deepDefinition:
      "Randomized benchmarking (RB) measures average gate error rates by applying random sequences of Clifford gates and measuring the decay of the ground state population. It is insensitive to state preparation and measurement errors, providing a robust fidelity estimate.",
    relatedConcepts: ["fidelity", "clifford"],
    labContext:
      `To execute a rigorous RB protocol:

1. **Sequence Compilation**: Generate arrays of purely random Clifford gates at logarithmically spaced sequence lengths $m$. Pre-calculate and append a final inverse Clifford gate to deterministically map the ideal sequence back to $|0\rangle$.
2. **Execution**: Run 30 to 100 uniquely seeded random sequences for every length $m$, executing at least 1000 shots per sequence to suppress shot noise.
3. **Fitting**: Plot the ground state survival $P(|0\rangle)$ against $m$, fitting the data to the decay model $A \cdot p^m + B$. Extract the average error using $\varepsilon = (1-p)(d-1)/d$.
4. **Interleaved RB**: To benchmark a specific two-qubit gate, strictly interleave it between every single random Clifford and compare the new decay parameter to the reference curve.`,
    keyEquations: [
      "P(|0⟩, m) = A · p^m + B",
      "\\varepsilon_{avg} = (1 - p)\\frac{d - 1}{d} \\quad (d = 2^n)",
      "\\varepsilon_{gate} = (1 - p_{int}/p_{ref})\\frac{d - 1}{d}",
    ],
    typicalValues:
      `In highly calibrated systems, single-qubit RB yields a depolarizing parameter $p \approx 0.9999$, corresponding to an average gate error $\varepsilon \approx 0.01\%$. Two-qubit interleaved RB is tougher, generally achieving $p \approx 0.995$ ($\varepsilon \approx 0.3\%$). Standard experimental protocols sweep sequence lengths $m$ from 1 to 1000 for single-qubit, and 1 to 200 for two-qubit operations, utilizing $\geq 50$ randomized sequences per length.`,
    commonPitfalls:
      `It is vital to understand that **RB intrinsically averages errors across the entire Clifford group**, effectively masking specific, highly destructive gate-dependent coherent errors. If your qubit is leaking into the $|2\rangle$ state, the RB decay will exhibit a severe non-exponential initial drop, completely biasing standard fits. Furthermore, non-Markovian noise (like slow TLS fluctuators) induces deep context-dependent errors. Always mandate the calculation of fit uncertainty on $\varepsilon$; if you execute too few random seeds, the statistical error bars will dwarf any physical calibration improvements.`,
    references: [
      { label: "Magesan et al., Phys. Rev. Lett. (2012)", url: "https://doi.org/10.1103/PhysRevLett.109.080505" },
      { label: "Knill et al., Phys. Rev. A (2008)", url: "https://doi.org/10.1103/PhysRevA.77.012307" },
      { label: "Epstein et al., Phys. Rev. A (2014)", url: "https://doi.org/10.1103/PhysRevA.89.062321" },
    ],
  },
  resonator: {
    term: "Resonator",
    shortDefinition: "Microwave cavity for readout",
    deepDefinition:
      "A superconducting resonator is a microwave cavity coupled to the qubit for readout. In the dispersive regime, the resonator frequency shifts depending on the qubit state. Resonator spectroscopy — sweeping the probe frequency — is a standard calibration step.",
    relatedConcepts: ["dispersive_readout", "spectroscopy"],
    labContext:
      `To characterize a microwave readout resonator:

* **Room Temperature Screen**: Perform a wideband $S_{21}$ VNA sweep at 300 K to confirm the fabricated resonance frequency roughly aligns with CAD predictions, though the $Q$ will be abysmal.
* **Cryogenic Sweep**: After reaching base temperature (10 mK), repeat the sweep. The superconducting transition will cause the $Q$ to improve by orders of magnitude.
* **Parameter Extraction**: Identify the sharp transmission dip. The exact center defines $\omega_r$, and the Full-Width Half-Maximum (FWHM) dictates $\kappa$ (and thus $Q$).
* **Power Discipline**: Strictly attenuate the VNA output to deliver $-30$ to $-50$ dBm at the chip plane to strictly prevent power broadening.`,
    keyEquations: [
      "\\omega_r = \\frac{1}{\\sqrt{LC}}",
      "Q = \\frac{\\omega_r}{\\Delta\\omega}",
      "\\chi = \\frac{g^2}{\\Delta}",
    ],
    typicalValues:
      `Superconducting coplanar waveguide resonators typically target a bare resonance between **5 and 8 GHz**. For fast readout, they are engineered with a low loaded quality factor ($Q$) of **1,000 to 10,000**, resulting in a broad linewidth $\kappa/2\pi$ of 0.5–10 MHz. Conversely, memory storage resonators require extreme isolation, pushing $Q$ to $10^5\text{--}10^6$. The engineered dispersive shift $\chi/2\pi$ generally falls between 0.5 and 5 MHz.`,
    commonPitfalls:
      `The most frequent calibration error is **probing the resonator with excessive microwave power**. High power fundamentally non-linearizes the system, aggressively dressing the resonator states and causing the transmission profile to artificially bifurcate. This provides highly misleading bare frequency estimates. You must rigorously verify that your VNA probe power remains strictly in the single-photon regime; drop the power in 5 dB steps and ensure the resonance frequency and lineshape remain completely invariant.`,
    references: [
      {
        label:
          "Göppl et al., 'Coplanar waveguide resonators for cQED', J. Appl. Phys. 104, 113904 (2008)",
        url: "https://doi.org/10.1063/1.3010859",
      },
      { label: "Pozar, Microwave Engineering, 4th ed., Wiley (2011)" },
    ],
  },
  leakage: {
    term: "Leakage",
    shortDefinition: "Population outside qubit subspace",
    deepDefinition:
      "Leakage occurs when population transfers from the computational subspace {|0⟩, |1⟩} to higher energy levels (|2⟩, |3⟩, ...). It is a major error source for fast gates in weakly anharmonic systems like transmons. DRAG pulses and optimal control help mitigate leakage.",
    relatedConcepts: ["anharmonicity", "drag"],
    labContext:
      `To actively detect and mitigate leakage:

1. **Calibrate 3-Level Readout**: Configure your discriminator to uniquely identify the $|2\rangle$ state. This often requires two-frequency multiplexed probing or an specific $e\rightarrow f$ sideband readout.
2. **Leakage Benchmarking**: Run 'Leakage RB'—a modified benchmarking protocol that tracks the total non-computational population as a function of sequence depth—in parallel with standard RB.
3. **Speed Limits**: Understand the fundamental speed limits of your hardware. Leakage exponentially worsens the moment you push gate durations faster than $4\times$ the inverse anharmonicity period ($4/\alpha$).`,
    keyEquations: [
      "L_1 = P(|2\\rangle | \\text{start in } \\{|0\\rangle,|1\\rangle\\})",
      "\\Gamma_{leak} \\propto (\\Omega/\\alpha)^2",
      "\\beta = -\\alpha/(4\\Delta)",
    ],
    typicalValues:
      `In state-of-the-art transmons driven at 20–40 ns speeds, the leakage per gate typically hovers between $10^{-4}$ and $10^{-3}$. This limitation is hard-coded by the relatively weak transmon anharmonicity ($|\alpha|/2\pi \approx 200\text{--}300$ MHz). Once a qubit leaks into $|2\rangle$, passively waiting for $T_1$ decay is too slow; modern architectures require active reset protocols, successfully flushing leakage in 0.5 to 5 $\mu$s.`,
    commonPitfalls:
      `Leakage is arguably the most insidious error in quantum computing because **it silently accumulates over circuit depth** and is entirely invisible to standard binary $|0\rangle$/$|1\rangle$ measurements. To quantify it, you must deploy a custom three-state discriminator targeting $|2\rangle$. Ignoring leakage dangerously inflates your apparent algorithmic fidelity, as high-energy leaked population can sporadically and randomly relax back into the 'correct' computational state right before readout, creating false positives.`,
    references: [
      {
        label:
          "Wood & Gambetta, 'Quantification and characterization of leakage errors', PRA 97, 032306 (2018)",
        url: "https://doi.org/10.1103/PhysRevA.97.032306",
      },
      {
        label:
          "Motzoi et al., 'Simple pulses for elimination of leakage', PRL 103, 110501 (2009)",
        url: "https://doi.org/10.1103/PhysRevLett.103.110501",
      },
    ],
  },
  crosstalk: {
    term: "Crosstalk",
    shortDefinition: "Unwanted qubit interactions",
    deepDefinition:
      "Crosstalk is the unintended coupling between qubits or control lines. It can arise from residual capacitive/inductive coupling, shared readout lines, or stray microwave fields. Crosstalk calibration involves measuring the effect of driving one qubit on its neighbors.",
    relatedConcepts: ["two_qubit_gate", "calibration"],
    labContext:
      `To build a comprehensive crosstalk mitigation matrix:

* **Simultaneous Ramsey**: Execute baseline Ramsey experiments on all spectator qubits simultaneously.
* **Toggle the Aggressor**: Intentionally activate a strong continuous-wave (CW) or pulsed drive on one specific 'aggressor' qubit ($j$).
* **Extract Shifts**: Measure the resulting frequency or phase shifts on every spectator qubit ($i$) to construct the $C_{ij}$ dense crosstalk matrix.
* **Active Cancellation**: Use this matrix to program active, destructive interference cancellation tones in the FPGA.
* **Hardware Iteration**: If software cancellation fails, revise the hardware by dropping massive arrays of ground vias, expanding coplanar line spacing, or employing specialized directional couplers.`,
    keyEquations: [
      "C_{ij} = \\frac{\\partial\\omega_i}{\\partial\\Phi_j}",
      "S_{ij} = 20 \\log_{10}(V_i/V_j)",
    ],
    typicalValues:
      `Quantum processors demand extreme electromagnetic isolation. The target microwave isolation between adjacent physical drive lines is typically **$< -40$ dB**. On-chip DC flux crosstalk must be rigorously suppressed below $1\%$ for nearest neighbors. Despite these efforts, residual, always-on $ZZ$ coupling usually persists, contributing a parasitic **10 to 500 kHz** phase accumulation during idle periods.`,
    commonPitfalls:
      `A brutal reality of microwave engineering is that **crosstalk is highly frequency-dependent**. Calibrating out a $-40$ dB coupling at 4.5 GHz provides zero guarantees regarding the coupling at 5.0 GHz. Furthermore, total crosstalk is a complex phasor addition of on-chip parasitic capacitance and off-chip PCB/wiring leakage. Fixing the chip layout does not cure a poorly shielded package. Consequently, you must execute a full crosstalk re-characterization after *any* physical wiring modification inside the cryostat.`,
    references: [
      {
        label:
          "Sheldon et al., 'Procedure for systematically tuning up crosstalk in the cross-resonance gate', PRA 93, 060302(R) (2016)",
        url: "https://doi.org/10.1103/PhysRevA.93.060302",
      },
      {
        label:
          "Sarovar et al., 'Detecting crosstalk errors in quantum information processors', Quantum 4, 321 (2020)",
        url: "https://doi.org/10.22331/q-2020-09-11-321",
      },
    ],
  },
  spectroscopy: {
    term: "Spectroscopy",
    shortDefinition: "Frequency characterization",
    deepDefinition:
      "Spectroscopy sweeps the drive or readout frequency to locate resonances. Qubit spectroscopy finds the qubit transition frequency; resonator spectroscopy finds the readout cavity frequency. Two-tone spectroscopy uses a fixed readout tone while sweeping the qubit drive.",
    relatedConcepts: ["resonator", "frequency"],
    labContext:
      `To execute a full spectroscopic chip tune-up:

1. **Resonator Mapping**: Initiate a coarse, wide-range VNA sweep (4–8 GHz) to identify and index all multiplexed readout resonators.
2. **Two-Tone Setup**: Park a continuous readout tone exactly on the center of a identified resonator dip.
3. **Qubit Hunting**: Sweep a second, independent microwave tone across the 3–6 GHz range to hunt for the qubit.
4. **Detection**: The qubit resonance will physically manifest as a sudden dispersive shift in the fixed readout tone's transmission amplitude or phase.
5. **Refinement**: Maintain absolute minimal qubit drive power to ensure the extracted linewidth $\Delta\omega$ is not artificially widened by power broadening.`,
    keyEquations: [
      "\\omega_{probe} = \\omega_r \\pm \\chi",
      "\\Delta\\omega \\approx \\frac{1}{\\pi T_2}",
      "\\Delta\\omega_{eff} = \\Delta\\omega \\sqrt{1 + \\Omega^2 T_1 T_2}",
    ],
    typicalValues:
      `Wideband resonator spectroscopy typically sweeps across the entire **4 to 8 GHz** microwave band, whereas targeted qubit spectroscopy narrows in on the **3 to 6 GHz** regime. Depending on the desired precision, frequency step resolution ranges from a coarse 1 MHz down to a hyper-fine 10 kHz. Probe powers are kept exceedingly low, arriving at the chip between $-40$ and $-20$ dBm.`,
    commonPitfalls:
      `The cardinal sin of spectroscopy is **deploying excessive drive power**. Over-driving aggressively power-broadens the spectral line, smearing out the precise resonance and completely obscuring critical nearby transitions (such as the two-photon $|0\rangle \rightarrow |2\rangle$ dip). Always initiate sweeps at the noise floor and increase power in small increments. If a qubit is entirely 'missing,' it is highly probable that your readout tone has drifted off resonance, or a trapped magnetic flux vortex has violently shifted the qubit out of your sweep window.`,
    references: [
      {
        label:
          "Wallraff et al., 'Strong coupling of a single photon to a superconducting qubit', Nature 431, 162 (2004)",
        url: "https://doi.org/10.1038/nature02851",
      },
      {
        label:
          "Blais et al., 'Circuit quantum electrodynamics', RMP 93, 025005 (2021)",
        url: "https://doi.org/10.1103/RevModPhys.93.025005",
      },
    ],
  },
  ramsey: {
    term: "Ramsey",
    shortDefinition: "Dephasing measurement protocol",
    deepDefinition:
      "A Ramsey experiment applies two π/2 pulses separated by a variable delay, measuring the decay of coherence (T2*). Ramsey fringes appear when the drive is slightly detuned from the qubit frequency, enabling precise frequency calibration.",
    relatedConcepts: ["t2", "decoherence", "frequency"],
    labContext:
      `To execute a high-precision Ramsey calibration:

* **Apply Detuning**: Deliberately offset your microwave drive by exactly $1.0$ MHz from the rough qubit frequency previously identified via spectroscopy.
* **Execute the Pulse Sequence**: Apply a sharp $\pi/2$ pulse, idle for a variable wait time $\tau$, and apply a final $\pi/2$ pulse. Sweep $\tau$ from 0 out to roughly $5\times T_2^*$.
* **Fit the Data**: Extract the resulting oscillating population data and fit it to a decaying sinusoid. The decay envelope directly yields $T_2^*$, while the fitted oscillation frequency $\Delta f$ represents your exact detuning.
* **Feedback**: Subtract the mathematical difference between your programmed detuning and $\Delta f$ to permanently correct the baseline qubit frequency for all subsequent gate operations.`,
    keyEquations: [
      "P(|1\\rangle) = \\frac{1}{2}[1 - \\cos(2\\pi\\Delta f \\tau) e^{-\\tau/T_2^*}]",
      "\\Delta f = f_{drive} - f_{qubit}",
      "T_2^* \\leq T_2^{\\text{echo}} \\leq 2T_1",
    ],
    typicalValues:
      `In a standard Ramsey sequence, the intentional artificial detuning is usually set between **0.5 and 5 MHz**. The idle delay range $\tau$ is swept from 0 to $\sim 20$ $\mu$s to fully capture the envelope. With transmon $T_2^*$ times typically ranging from 10 to 100 $\mu$s, fitting the resulting oscillatory fringes using just 1000 shots routinely yields an exceptional frequency calibration precision of $\sim 10$ kHz.`,
    commonPitfalls:
      `Ramsey experiments require a 'Goldilocks' detuning. **If your artificial detuning is too large**, the high-frequency fringes will oscillate faster than your discrete delay step $\Delta\tau$, triggering severe digital aliasing. **If the detuning is too small**, the fringe period becomes so long that the entire signal completely decays via $T_2^*$ before a single oscillation completes. Always engineer your detuning to guarantee exactly 3 to 10 clean oscillation periods within the bounds of the expected $T_2^*$ envelope.`,
    references: [
      {
        label:
          "Ramsey, 'A molecular beam resonance method with separated oscillating fields', Phys. Rev. 78, 695 (1950)",
        url: "https://doi.org/10.1103/PhysRev.78.695",
      },
      {
        label:
          "Krantz et al., 'A quantum engineer's guide to superconducting qubits', Appl. Phys. Rev. 6, 021318 (2019)",
        url: "https://doi.org/10.1063/1.5089550",
      },
    ],
  },

  // ── Hardware ───────────────────────────────────────────────────────

  coupling_map: {
    term: "Coupling Map",
    shortDefinition: "Qubit-qubit connectivity graph",
    deepDefinition:
      "A coupling map is the graph describing which pairs of physical qubits can directly interact via two-qubit gates. Edges represent physical couplers (capacitive, inductive, or shared resonators). The transpiler uses the coupling map to route logical circuits onto hardware, inserting SWAP gates where direct connectivity is absent.",
    relatedConcepts: ["crosstalk", "transmon", "surface_code"],
    labContext:
      `To validate the system's coupling map:

1. **Initial Mapping**: Ingest the theoretical coupling graph directly from the EDA chip design files.
2. **Direct Verification**: Experimentally validate every proposed edge by executing targeted two-qubit spectroscopy (such as searching for a CZ chevron or observing a vacuum Rabi splitting) on the specific qubit pair.
3. **Hunt for Ghosts**: Actively search for unintended long-range couplings by running simultaneous Ramsey fringes on physically distant qubits while aggressively pulsing intermediate couplers.
4. **Database Registration**: Hardcode the verified, pruned coupling map into the central calibration database; this graph serves as the fundamental constraint matrix for the software transpiler.`,
    keyEquations: [
      "g_{ij} = \\frac{1}{2}\\sqrt{\\omega_i \\omega_j} \\frac{C_{ij}}{\\sqrt{C_i C_j}}",
      "J_{eff} = \\frac{g^2}{\\Delta}",
    ],
    typicalValues:
      `Intentional nearest-neighbor coupling strengths $g$ range broadly from **1 to 30 MHz**. However, parasitic next-nearest-neighbor couplings often persist at 10–500 kHz. Modern lattice topologies are highly constrained: heavy-hex lattices feature a low node degree of 2 or 3, while standard 2D grids max out at a degree of 4. Routing logic across these sparse graphs incurs a massive penalty, requiring exactly **3 consecutive CNOT gates** to synthesize a single routing SWAP.`,
    commonPitfalls:
      `A dangerous assumption is treating the CAD-designed coupling map as absolute truth. In reality, **severe fabrication variations** ensure the physical chip diverges from the blueprint. Crucially, stochastic 'frequency collisions'—where adjacent qubits land too close in transition frequency—can effectively permanently disable a physical edge, creating dead zones in the lattice. Never blindly trust compiler routing algorithms; you must explicitly verify the quantum viability of every single edge on the chip.`,
    references: [
      {
        label: "NVIDIA CUDA-Q, 'Quantum Platform documentation'",
        url: "https://nvidia.github.io/cuda-quantum/",
      },
      {
        label:
          "Brink et al., 'Device challenges for near-term superconducting quantum processors', PRApplied 10, 054020 (2018)",
        url: "https://doi.org/10.1103/PhysRevApplied.10.054020",
      },
    ],
  },
  control_stack: {
    term: "Control Stack",
    shortDefinition: "Layered electronics from host to quantum processor",
    deepDefinition:
      "The control stack encompasses every layer between the classical host computer and the quantum processor: FPGA-based sequencers, DACs, mixers, attenuators, cryogenic amplifiers, and wiring. Latency through the stack determines feedback speed for mid-circuit measurement and real-time QEC decoding.",
    relatedConcepts: ["fpga", "dac", "adc", "dilution_refrigerator"],
    labContext:
      `Troubleshooting the massive control stack requires systematic discipline:

* **Trace the Path**: Always debug signal integrity starting from the room-temperature source and marching toward the cryostat.
* **Intermediate Verification**: Rigorously verify the raw DAC output on a fast oscilloscope, then subsequently confirm the upconverted, post-mixer signal purity using a spectrum analyzer.
* **Thermal Profiling**: During the initial cooldown, meticulously measure the true S-parameters of the attenuation chain across every temperature stage.
* **Documentation**: Maintain a religiously updated wiring and attenuation schematic. Inadvertently applying 10 dB too much attenuation will totally prevent $\pi$-pulse calibration.`,
    typicalValues:
      `The full quantum control stack spans extreme thermal gradients. Signals originate in room-temperature FPGAs (with sub-$\mu$s trigger latency), synthesize via 1–4 GS/s DACs, upconvert through 4–8 GHz analog mixers, and plunge through 60–70 dB of cryogenic attenuation before striking the chip. The fragile readout return path flows from the chip through cryogenic isolators, hits a quantum-limited JPA, amplifies via a 4 K HEMT, and terminates in room-temperature ADCs. The absolute minimum round-trip time is roughly **0.5 to 2 $\mu$s**.`,
    commonPitfalls:
      `Physical wiring errors are the bane of the control stack. **Microwave impedance mismatches** (e.g., a crushed coax cable) will reflect power and generate vicious standing waves that violently distort nanosecond pulse envelopes. Use Time-Domain Reflectometry (TDR) to hunt these down. Additionally, accidentally swapping the physical I and Q SMA cables will silently invert your Bloch sphere rotation axis—a deeply insidious error that looks like a successful calibration until deep algorithmic sequences begin failing mysteriously.`,
    references: [
      {
        label:
          "Krantz et al., 'A quantum engineer's guide to superconducting qubits', Appl. Phys. Rev. 6, 021318 (2019)",
        url: "https://doi.org/10.1063/1.5089550",
      },
      {
        label:
          "Bardin et al., 'Microwaves in Quantum Computing', IEEE JSSC 56, 1 (2021)",
        url: "https://doi.org/10.1109/JSSC.2020.3023786",
      },
    ],
  },
  fpga: {
    term: "FPGA",
    shortDefinition: "Reconfigurable hardware for real-time pulse sequencing",
    deepDefinition:
      "A Field-Programmable Gate Array is a reconfigurable integrated circuit used to generate, sequence, and process quantum control pulses with deterministic sub-microsecond latency. FPGAs sit between the host software and the analog front-end, executing compiled pulse schedules and processing readout data for real-time feedback.",
    relatedConcepts: ["control_stack", "dac", "pulse_schedule"],
    labContext:
      `Deploying FPGA control requires bridging high-level physics with low-level logic:

1. **Compilation**: Write sequence logic utilizing either raw vendor IDEs (Xilinx Vivado) or the cudaq::pulse programming model within CUDA-Q.
2. **Hardware Validation**: Do not trust the software simulation. Trigger an oscilloscope off the FPGA's physical sync marker and rigorously measure the absolute delay between synthesized microwave pulses.
3. **QEC Benchmarking**: For active error correction, conduct a full loopback test. Verify that the total deterministic latency—from initial measurement trigger, through ADC digitization and logic discrimination, to the firing of a conditional feedback pulse—strictly fits within your sub-microsecond QEC budget.`,
    typicalValues:
      `Quantum-control FPGAs typically operate on a **250 to 500 MHz** digital fabric clock. Modern chips (like the Xilinx UltraScale+ RFSoC architectures) pack between 100k and 2 million logic cells. For QEC, the critical metric is the real-time feedback latency, which clocks in at a blazing **100 to 400 ns**. These boards are backed by massive 4 to 32 GB DDR4 memory banks to store vast libraries of waveform envelopes.`,
    commonPitfalls:
      `Developing custom FPGA firmware is exceptionally hazardous. **Timing closure failures** during the compilation step will silently and unpredictably corrupt pulse sequencing logic at runtime—always trigger a high-speed oscilloscope to physically verify timing determinism after flashing a new bitstream. Pushing logic resource utilization past $\sim 80\%$ routinely triggers catastrophic routing congestion. Finally, never treat firmware as static; aggressively version-control the bitstream directly alongside your daily pulse calibration database.`,
    references: [
      {
        label:
          "Stefanazzi et al., 'The QICK: Quantum Instrumentation Control Kit', Rev. Sci. Instrum. 93, 044709 (2022)",
        url: "https://doi.org/10.1063/5.0076249",
      },
      {
        label: "Quantum Machines, 'OPX+ specification sheet'",
        url: "https://www.quantum-machines.co/",
      },
    ],
  },
  dac: {
    term: "DAC",
    shortDefinition: "Digital-to-analog converter for control voltages",
    deepDefinition:
      "A Digital-to-Analog Converter translates digital waveform samples into analog voltages that drive qubit control and flux lines. Key specs are sample rate (typically 1–4 GS/s), resolution (14–16 bits), and spurious-free dynamic range. DAC performance directly limits pulse fidelity.",
    relatedConcepts: ["adc", "fpga", "sample_rate", "iq_envelope"],
    labContext:
      `To rigorously commission a new DAC channel:

* **Spectral Analysis**: Terminate the DAC directly into a spectrum analyzer. Play a continuous wave tone and aggressively hunt for digital spurs, Nyquist harmonics, and raw clock feedthrough.
* **Time-Domain Check**: Upload a highly specific, complex waveform (e.g., a DRAG pulse) and capture it on a high-bandwidth oscilloscope to verify phase continuity and edge sharpness.
* **Mixer Nulling**: Carefully tune the DAC's static digital DC offset to forcefully minimize Local Oscillator (LO) leakage bleeding through the subsequent analog mixer.
* **Cabling Discipline**: Keep all physical analog cables as short as possible and obsessively maintain a $50$ $\Omega$ impedance match.`,
    keyEquations: [
      "V_{out}(t) = \\sum V_n \\operatorname{sinc}(\\pi(t - nT_s)/T_s)",
      "\\text{SFDR (dB)} \\approx 6.02N + 1.76",
      "f_{Nyquist} = f_s/2",
    ],
    typicalValues:
      `High-performance quantum DACs typically boast sample rates between **1 and 4 GS/s**, driven by **14 to 16 bits** of vertical resolution. Crucially, they exhibit a Spurious-Free Dynamic Range (SFDR) of 65 to 80 dBc, ensuring clean spectral output. They generally drive a voltage swing of $0.5\text{--}1.0\text{ V}_{pp}$ directly into a 50 $\Omega$ load, with modern boards packing anywhere from 2 to 16 dense channels.`,
    commonPitfalls:
      `A highly destructive error is **digital clipping**. If your waveform array exceeds the DAC's maximum numerical full-scale value, it violently truncates the physical voltage. This mathematically generates massive broadband harmonic spurs that bleed directly into adjacent qubit frequencies. Additionally, recognize that fundamental quantization noise from finite bit depth acts as a hard floor on gate fidelity; a mathematically perfect 14-bit DAC structurally limits your minimum possible gate infidelity to roughly $10^{-5}$.`,
    references: [
      {
        label:
          "Analog Devices AD9176 datasheet (16-bit, 12.6 GSPS RF DAC)",
        url: "https://www.analog.com/en/products/ad9176.html",
      },
      {
        label:
          "Jerger et al., 'Frequency-multiplexed readout with a quantum computer', APL 123, 034002 (2023)",
        url: "https://doi.org/10.1063/5.0150367",
      },
    ],
  },
  adc: {
    term: "ADC",
    shortDefinition: "Analog-to-digital converter for readout digitization",
    deepDefinition:
      "An Analog-to-Digital Converter digitizes the analog readout signal returning from the quantum processor into discrete samples for processing. ADC bandwidth, resolution (8–14 bits), and sample rate (0.5–2 GS/s) set the limits on measurement fidelity and state discrimination speed.",
    relatedConcepts: ["dac", "fpga", "dispersive_readout", "state_discrimination"],
    labContext:
      `Proper ADC integration demands strict clocking and power discipline:

1. **Benchmarking**: Inject a high-purity, phase-locked sinusoidal signal from an external generator and mathematically calculate the digitized array's SNR and ENOB.
2. **Dynamic Range Tuning**: Actively pad or amplify the incoming signal to perfectly match the ADC's physical input range. Too hot causes fatal clipping; too weak wastes precious dynamic range in the bit-depth noise floor.
3. **Clock Synchronization**: It is absolutely mandatory to lock the ADC's master sampling clock to the exact same 10 MHz rubidium reference as the drive DACs, otherwise the phase relationship between control and readout will drift wildly.`,
    keyEquations: [
      "\\text{ENOB} = \\frac{\\text{SINAD} - 1.76}{6.02}",
      "\\text{SNR}_{ideal} \\approx 6.02N + 1.76",
      "f_{Nyquist} = f_s/2",
    ],
    typicalValues:
      `Quantum measurement ADCs typically sample between **0.5 and 2 GS/s**. While their nominal resolution is 8 to 14 bits, the true analog Effective Number of Bits (ENOB) usually drops to 7–11 bits due to thermal noise and jitter. Their analog input bandwidth generally spans DC to 2 GHz. A standard single-shot integration window captures data for roughly 0.3 to 2 $\mu$s.`,
    commonPitfalls:
      `Be incredibly wary of **ADC interleaving spurs**. Many ultra-fast ADCs achieve their speed by interleaving multiple slower cores; this hardware architecture invariably creates persistent 'ghost' images in the frequency domain that look exactly like real qubit responses. Furthermore, if you neglect to install a massive physical anti-aliasing low-pass filter immediately before the ADC input, high-frequency broadband noise will mercilessly fold back into your baseband, devastating your readout SNR.`,
    references: [
      {
        label:
          "Texas Instruments ADC12DJ5200RF datasheet (12-bit, 10.4 GSPS)",
        url: "https://www.ti.com/product/ADC12DJ5200RF",
      },
      {
        label:
          "Kjaergaard et al., 'Superconducting qubits: Current state of play', Annu. Rev. Condens. Matter Phys. 11, 369 (2020)",
        url: "https://doi.org/10.1146/annurev-conmatphys-031119-050605",
      },
    ],
  },
  mixer: {
    term: "I/Q Mixer",
    shortDefinition: "Frequency up/down-conversion for microwave signals",
    deepDefinition:
      "An I/Q mixer combines a baseband in-phase (I) and quadrature (Q) signal with a local oscillator (LO) to produce a single-sideband microwave output at the qubit or readout frequency. Mixer imperfections — LO leakage and image sideband — are corrected via software calibration of DC offsets and amplitude/phase imbalance.",
    relatedConcepts: ["iq_envelope", "drive_line", "dac"],
    labContext:
      `To execute a proper IQ mixer tune-up:

* **LO Nulling**: Connect the output to a spectrum analyzer. Apply highly precise digital DC offsets independently to both the I and Q baseband inputs to actively cancel the dominant carrier tone at $f_{\text{LO}}$.
* **Image Rejection**: Drive the mixer with a continuous IF tone. Methodically adjust the relative amplitude ratio and non-orthogonal phase correction between I and Q to digitally suppress the unwanted image sideband.
* **Frequency Mapping**: Crucially, because hardware imbalance varies wildly across the IF bandwidth, you must repeat this exact procedure at every individual target frequency you intend to drive.`,
    keyEquations: [
      "f_{out} = f_{LO} \\pm f_{IF}",
      "\\text{Image Rej.} \\approx -20 \\log_{10}\\left(\\frac{\\sqrt{(1-g)^2 + \\theta^2}}{2}\\right)",
      "\\text{LO Leakage} \\propto \\text{DC}_{offset}",
    ],
    typicalValues:
      `Analog IQ mixers typically operate with a Local Oscillator (LO) frequency matching the 4–8 GHz qubit band, combined with a wide baseband IF bandwidth from DC to 1 GHz. A raw, uncalibrated mixer provides a baseline LO-to-RF isolation of roughly 30–50 dB, and a meager image rejection of 20–30 dBc. However, after rigorous algorithmic calibration, image rejection routinely improves to 40–60 dBc, and LO leakage is suppressed well below $-50$ dBm.`,
    commonPitfalls:
      `A frustrating reality of microwave control is that **analog mixer calibration drifts aggressively with ambient room temperature**; if the lab HVAC cycles, you must re-calibrate. Furthermore, violently over-driving a mixer beyond its strict linear range spawns massive intermodulation products that bleed into and corrupt neighboring frequency channels. Always experimentally map the mixer's 1 dB compression point ($P_{1\text{dB}}$) and strictly constrain your drive amplitude to stay at least 3–6 dB below that ceiling.`,
    references: [
      {
        label:
          "Marki Microwave, 'Mixer basics primer', Application Note",
        url: "https://markimicrowave.com/technical-resources/application-notes/mixer-basics-primer/",
      },
      {
        label:
          "Rol et al., 'Restless tuneup of high-fidelity qubit gates', PRA 96, 022330 (2017)",
        url: "https://doi.org/10.1103/PhysRevA.96.022330",
      },
    ],
  },
  attenuator: {
    term: "Attenuator",
    shortDefinition: "Signal attenuation for thermal-noise reduction",
    deepDefinition:
      "Attenuators placed at successive cryostat temperature stages reduce the thermal photon population carried by control lines to the quantum processor. Typical attenuation totals 60–70 dB from room temperature to base. Each stage thermalizes the noise to its local temperature, preventing hot photons from reaching the qubit.",
    relatedConcepts: ["dilution_refrigerator", "control_stack"],
    labContext:
      `To properly wire a cryogenic drive line:

1. **Hardware Selection**: Only deploy specialized, cryogenic-rated microwave attenuators specifically designed not to crack under thermal contraction.
2. **Thermal Anchoring**: Bolt the attenuators forcefully into thick copper brackets at each temperature stage; if the attenuator isn't physically cold, it cannot cool the signal.
3. **Distribution**: Follow the calculated budget, typically staggering 20 dB at 4 K, another 20 dB at 100 mK, and capping with 10–20 dB at the 10 mK stage.
4. **Final Check**: Execute a full end-to-end VNA transmission sweep at room temperature *before* closing the vacuum can; you absolutely cannot swap a component once the fridge is cold.`,
    keyEquations: [
      "\\bar{n}_{thermal} = \\frac{1}{e^{\\hbar\\omega/k_B T} - 1}",
      "T_{eff} = T_{stage} + T_{in} 10^{-A/10}",
      "A_{total} = \\sum A_i",
    ],
    typicalValues:
      `Microwave input lines require immense shielding, demanding a total attenuation of **60 to 70 dB** distributed from room temperature (300 K) down to base. A standard thermalized profile places 20 dB at the 4 K plate, 20 dB at the Still/Cold Plate, and a final 10–20 dB anchored tightly to the Mixing Chamber (MXC). This aggressive ladder ensures the residual thermal photon population $\bar{n}$ at 5 GHz drops firmly below $0.01$.`,
    commonPitfalls:
      `Getting the attenuation budget wrong is disastrous in either direction. **Insufficient attenuation** allows hot room-temperature photons to bombard the chip, destroying $T_1$ via stimulated emission and causing massive excess dephasing. Conversely, **over-attenuation** starves your drive line; your expensive DAC will simply lack the dynamic range to punch through and drive a fast $\pi$-pulse. Always rigorously calculate the exact thermal noise budget mathematically before screwing down a single SMA connector in the cryostat.`,
    references: [
      {
        label:
          "Krinner et al., 'Engineering cryogenic setups for 100-qubit scale superconducting circuit systems', EPJ Quantum Technology 6, 2 (2019)",
        url: "https://doi.org/10.1140/epjqt/s40507-019-0072-0",
      },
      {
        label: "XMA/Omni Spectra, 'Cryogenic attenuator product catalog'",
        url: "https://www.xmacorp.com/",
      },
    ],
  },
  hemt_amplifier: {
    term: "HEMT Amplifier",
    shortDefinition: "Cryogenic low-noise amplifier for readout",
    deepDefinition:
      "A High-Electron-Mobility Transistor amplifier operates at the 4 K stage of a dilution refrigerator and provides 30–40 dB of gain with a noise temperature of 2–5 K. It amplifies the weak readout signal after the quantum-limited Josephson parametric amplifier, bridging the gap to room-temperature electronics.",
    relatedConcepts: ["dilution_refrigerator", "dispersive_readout", "adc"],
    labContext:
      `To successfully integrate a HEMT into the readout chain:

* **Thermalization**: Physically mount the amplifier body directly onto a massive copper block firmly bolted to the 4 K plate to aggressively sink its dissipated heat.
* **Isolation**: You must insert a heavy stack of cryogenic isolators between the bare chip and the HEMT to strictly prevent the HEMT's own back-action noise from violently radiating backwards into the qubit.
* **DC Biasing**: Power the HEMT using an ultra-stable, heavily low-pass filtered DC supply, carefully tuning both the gate and drain voltages to hit the manufacturer's target currents.
* **Characterization**: Use the rigorous Y-factor method with a calibrated cryogenic noise source to measure the exact gain and noise temperature profile across your specific operating band.`,
    keyEquations: [
      "T_{sys} = T_{HEMT} + T_{following}/G_{HEMT}",
      "\\text{NF (dB)} = 10 \\log_{10}(1 + T_n/290)",
      "Y = \\frac{T_{hot} + T_n}{T_{cold} + T_n}",
    ],
    typicalValues:
      `High-Electron-Mobility Transistor (HEMT) amplifiers operate reliably at the **4 K** cryogenic stage, delivering a massive **30 to 40 dB** of broadband gain. The critical metric is their equivalent noise temperature, which sits astoundingly low at roughly 2–5 K across the entire 4–8 GHz readout band. Because they are active devices, they continuously dissipate roughly 5–15 mW of heat into the 4 K plate.`,
    commonPitfalls:
      `A silent killer of coherence is an **oscillating HEMT**. If the amplifier suffers from poor RF grounding or a severe impedance mismatch at its input, it will self-resonate, actively flooding the entire cryostat with high-power, broadband microwave noise that instantly destroys qubit $T_1$. Always check the output with a spectrum analyzer after installation. Additionally, never ignore the HEMT's DC power dissipation; a dense array of HEMTs will rapidly overwhelm the strict thermal cooling budget of your pulse-tube cooler.`,
    references: [
      {
        label:
          "Pospieszalski, 'Extremely low-noise amplification with cryogenic FETs and HFETs', IEEE MTT 33, 218 (1985)",
        url: "https://doi.org/10.1109/TMTT.1985.1132982",
      },
      {
        label: "Low Noise Factory, 'Cryogenic LNA product specifications'",
        url: "https://www.lownoisefactory.com/",
      },
    ],
  },
  dilution_refrigerator: {
    term: "Dilution Refrigerator",
    shortDefinition: "Cooling system reaching ~10 mK base temperature",
    deepDefinition:
      "A dilution refrigerator uses the mixing of ³He and ⁴He isotopes to achieve continuous cooling below 20 mK, the operating temperature for superconducting qubits. Typical stages: 50 K, 4 K, still (~800 mK), cold plate (~100 mK), and mixing chamber (~10–15 mK). The available cooling power at base is 10–20 μW.",
    relatedConcepts: ["attenuator", "hemt_amplifier", "control_stack"],
    labContext:
      `The operational lifecycle of a dilution refrigerator demands extreme patience:

1. **Leak Checking**: Before closing the system, aggressively leak-check every single flange, SMA feedthrough, and o-ring using a mass spectrometer helium leak detector (targeting $< 10^{-9}$ mbar$\cdot$L/s).
2. **Pre-Cooling**: Engage the mechanical pulse-tube compressor to slowly pre-cool the massive copper mass down to 4 K, which generally takes 24 hours.
3. **Circulation**: Only once stabilized at 4 K, initiate the continuous circulation of the precious $^3$He/$^4$He mixture to drive the temperature down to the 10 mK base.
4. **Monitoring**: Continuously monitor the Mixing Chamber using a highly sensitive, calibrated RuO$_2$ thermometer, while tracking the Still temperature to confirm the isotope evaporation rate remains fundamentally healthy.`,
    keyEquations: [
      "\\dot{Q}_{cooling} = \\dot{n}_3 (84 T_{mix}^2 - 12 T_{in}^2) (W, for ³He flow rate ṅ₃ mol/s)",
      "T_{base} \\propto \\sqrt{\\dot{Q}_{parasitic} / \\dot{n}_3}",
      "G = \\frac{\\kappa A}{L}",
    ],
    typicalValues:
      `A modern, cryogen-free Dilution Refrigerator typically achieves an ultra-low base temperature of **7 to 15 mK**. At an operating point of 20 mK, the system provides roughly **10 to 20 $\mu$W** of continuous cooling power. The internal thermal gradient is broken into distinct plates: the 50 K stage, 4 K stage, the Still ($\sim 800$ mK), the Cold Plate ($\sim 100$ mK), and finally the Mixing Chamber ($\sim 10$ mK). A full thermal cooldown from room temperature requires a grueling 24 to 48 hours.`,
    commonPitfalls:
      `The absolute enemy of a dilution refrigerator is a **vacuum leak**. Even microscopic leaks allow room-temperature air to breach the outer vacuum chamber, causing catastrophic thermal shorts and a rapid, total loss of cooling power. If your base temperature begins creeping upward inexplicably, immediately check the main vacuum pressure gauge. Alternatively, excessive static heat load from dense microwave wiring (using coax cables that are too thick or too numerous) will physically prevent the system from ever reaching base temperature.`,
    references: [
      {
        label:
          "Pobell, Matter and Methods at Low Temperatures, 3rd ed., Springer (2007)",
        url: "https://doi.org/10.1007/978-3-540-46360-3",
      },
      {
        label: "Bluefors, 'Dilution Refrigerator Systems'",
        url: "https://bluefors.com/",
      },
    ],
  },
  qubit_frequency: {
    term: "Qubit Frequency",
    shortDefinition: "Transition frequency between |0⟩ and |1⟩",
    deepDefinition:
      "The qubit frequency ω₀₁ is the energy splitting between the ground and first excited states, typically 4–6 GHz for transmons. It is determined by the Josephson energy and charging energy, and can be tuned in situ via a flux line for frequency-tunable designs. Accurate knowledge of ω₀₁ is essential for resonant control.",
    relatedConcepts: ["spectroscopy", "anharmonicity", "transmon"],
    labContext:
      `To precisely locate and lock a qubit's frequency:

* **Coarse Search**: Perform standard two-tone continuous-wave spectroscopy. Park a probe tone rigidly on the readout resonator and forcefully sweep a second, naked drive tone across the 3–6 GHz spectrum to find the rough transition.
* **Flux Mapping**: If the device is tunable, systematically sweep the external DC magnetic flux bias while repeating the spectroscopy to trace out the complete, parabolic flux-to-frequency tuning arc.
* **Fine Tuning**: Switch from CW to time-domain pulsed control. Execute a Ramsey fringe experiment with an intentional 1 MHz detuning, then mathematically fit the resulting oscillations to extract the true frequency down to sub-kHz precision.`,
    keyEquations: [
      "\\omega_{01} \\approx \\sqrt{8E_J E_C} - E_C",
      "E_J(\\Phi) = E_{J,max} |\\cos(\\pi\\Phi/\\Phi_0)|",
      "\\nu_{01} = (E_1 - E_0)/h",
    ],
    typicalValues:
      `Superconducting qubits operate in vastly different frequency regimes. A standard transmon sits cleanly in the **4 to 6 GHz** band, whereas a flux-tunable variant can be dynamically swept across a massive $\pm 0.5\text{--}1.5$ GHz range. Charge qubits reside higher up (5–10 GHz), while heavy Fluxonium devices operate down in the 0.5–1.5 GHz range. For high-fidelity algorithms, the frequency must remain absolutely rock solid, demanding a total drift of **$< 50$ kHz** over multi-hour runs.`,
    commonPitfalls:
      `The central paradox of tunable architectures is that **tuning introduces vulnerability**. When parked at their upper 'sweet spot' (an integer flux quantum $\Phi_0$), qubits are first-order insensitive to ambient $1/f$ flux noise. However, the moment you detune them away from the sweet spot to execute a gate, they become violently sensitive to environmental magnetic fluctuations. Furthermore, cooling a chip too rapidly through the superconducting transition temperature $T_c$ frequently traps stray magnetic flux vortices, randomly shifting the baseline qubit frequency by tens of MHz.`,
    references: [
      {
        label:
          "Koch et al., 'Charge-insensitive qubit design derived from the Cooper pair box', PRA 76, 042319 (2007)",
        url: "https://doi.org/10.1103/PhysRevA.76.042319",
      },
      {
        label:
          "Krantz et al., 'A quantum engineer's guide to superconducting qubits', Appl. Phys. Rev. 6, 021318 (2019)",
        url: "https://doi.org/10.1063/1.5089550",
      },
    ],
  },
  transmon: {
    term: "Transmon",
    shortDefinition: "Charge-insensitive superconducting qubit",
    deepDefinition:
      "The transmon is a superconducting qubit design that operates in the regime E_J/E_C ≫ 1, making it exponentially insensitive to charge noise at the cost of reduced anharmonicity (~−200 to −300 MHz). It is the dominant qubit modality for superconducting quantum processors due to long coherence times (50–500 μs T1) and established fabrication.",
    relatedConcepts: ["anharmonicity", "qubit_frequency", "dispersive_readout"],
    labContext:
      `Transmons are generally fabricated using **electron-beam lithography** followed by double-angle shadow evaporation (the Dolan bridge technique) to form Al/AlO$_x$/Al Josephson junctions. 

* **Room Temperature Check**: Characterize the junction's normal-state resistance to ensure it hits the target $R_n \\approx 5\\text{--}15$ k$\\Omega$.
* **Cryogenic Calibration**: After cooling down to $\\sim 10$ mK, verify the precise qubit frequency via standard single-tone spectroscopy.
* **Performance Mapping**: Sequentially measure $T_1$ (energy decay), $T_2$ (Ramsey fringes), and directly extract the anharmonicity using two-tone spectroscopy on the $|1\\rangle \\rightarrow |2\\rangle$ transition.`,
    keyEquations: [
      `\\text{E}_J/\\text{E}_C \\approx 50\\text{--}100 \\quad \\text{(transmon regime)}`,
      `\\alpha \\approx -E_C \\quad \\text{(anharmonicity)}`,
      `\\omega_{01} \\approx \\sqrt{8E_J E_C} - E_C`,
    ],
    typicalValues:
      `Superconducting transmons typically operate with a transition frequency $\\omega_{01}/2\\pi$ between **4 and 6 GHz** and an anharmonicity $\\alpha/2\\pi$ ranging from **$-200$ to $-300$ MHz**. The crucial $E_J/E_C$ ratio is kept high (30–100) to ensure charge insensitivity. State-of-the-art $T_1$ times span 50–500 $\\mu$s, with $T_2$ following closely at 20–300 $\\mu$s. The typical Josephson junction normal-state resistance ($R_n$) is 5–15 k$\\Omega$, and full chip dimensions span 5–10 mm.`,
    commonPitfalls:
      `A notorious issue is **junction aging**, where exposure to ambient conditions slowly increases $R_n$. This inherently reduces $E_J$ and shifts the qubit frequency downwards—always re-characterize chips after extended storage. Furthermore, strongly coupled **Two-Level System (TLS) defects** embedded in the junction oxide or substrate cause sporadic, day-to-day $T_1$ fluctuations. If you accidentally park the transmon on a resonant TLS, coherence will be decimated; slightly retune the flux bias to avoid it.`,
    references: [
      {
        label:
          "Koch et al., 'Charge-insensitive qubit design derived from the Cooper pair box', PRA 76, 042319 (2007)",
        url: "https://doi.org/10.1103/PhysRevA.76.042319",
      },
      {
        label:
          "Place et al., 'New material platform for superconducting transmon qubits with coherence times exceeding 0.3 ms', Nature Comm. 12, 1779 (2021)",
        url: "https://doi.org/10.1038/s41467-021-22030-5",
      },
    ],
  },
  trapped_ion: {
    term: "Trapped Ion",
    shortDefinition: "Qubit encoded in electronic states of a trapped ion",
    deepDefinition:
      "Trapped-ion qubits use the internal electronic energy levels (hyperfine or optical) of ions held in radio-frequency Paul traps. They offer all-to-all connectivity via shared motional modes and T1 times exceeding seconds. Two-qubit gates use laser- or microwave-mediated spin-motion coupling with fidelities above 99.5%.",
    relatedConcepts: ["fidelity", "bloch_sphere", "coupling_map"],
    labContext:
      `To initialize a trapped ion experiment:

1. **Load the trap** by firing a neutral atom beam (e.g., Ca, Ba, Yb) through the trapping region and utilizing element-specific photoionization.
2. **Image the crystal** continuously with a high-NA objective and an EMCCD camera to verify correct loading and inter-ion spacing.
3. **Cool to the ground state** using Doppler cooling followed by precision resolved-sideband cooling.
4. **Address ions** either with tightly focused, individual laser beams or by applying global microwave fields in the presence of strong magnetic field gradients.
5. Keep an eye on the camera feed to quickly detect any sudden 'melting' or reconfiguration of the ion crystal.`,
    keyEquations: [
      `\\omega_{secular} = \\frac{e V_{RF}}{\\sqrt{2} m \\Omega_{RF} r_0^2} \\quad \\text{(secular frequency)}`,
      `\\text{Lamb-Dicke parameter: } \\eta = k \\sqrt{\\frac{\\hbar}{2m\\omega_z}}`,
      `\\text{Mølmer-Sørensen: } \\Omega_{eff} = \\frac{\\Omega^2}{\\delta} \\quad \\text{(two-qubit coupling)}`,
    ],
    typicalValues:
      `Trapped ions boast exceptional coherence properties, with $T_1$ times stretching from **0.1 to 100 seconds**, and $T_2$ ranging from 1 ms up to 10 seconds. Consequently, single-qubit gate fidelities routinely exceed **99.99%**, while two-qubit entangling gates achieve **99.5% to 99.9%**. Common trap frequencies are 1–5 MHz axially and 3–10 MHz radially, yielding an inter-ion spacing of 2–10 $\\mu$m.`,
    commonPitfalls:
      `A persistent challenge in ion trapping is the presence of **stray DC electric fields**. These fields push ions away from the RF null, causing excess micromotion that rapidly heats the ion chain and destroys two-qubit gate fidelity. Always utilize compensation electrodes to rigorously minimize stray fields before running algorithms. Additionally, **background gas collisions** will occasionally knock ions completely out of the trapping potential; maintaining ultra-high vacuum (UHV) below $10^{-11}$ mbar is absolutely mandatory.`,
    references: [
      {
        label:
          "Bruzewicz et al., 'Trapped-ion quantum computing: Progress and challenges', Appl. Phys. Rev. 6, 021314 (2019)",
        url: "https://doi.org/10.1063/1.5088164",
      },
      {
        label:
          "Ballance et al., 'High-fidelity quantum logic gates using trapped-ion hyperfine qubits', PRL 117, 060504 (2016)",
        url: "https://doi.org/10.1103/PhysRevLett.117.060504",
      },
    ],
  },
  neutral_atom: {
    term: "Neutral Atom",
    shortDefinition: "Qubit using internal states of neutral atoms in optical tweezers",
    deepDefinition:
      "Neutral-atom qubits encode information in hyperfine or Rydberg states of individual atoms trapped in programmable optical tweezer arrays. Rydberg blockade enables long-range two-qubit gates, and atoms can be physically rearranged mid-circuit to create arbitrary connectivity. Arrays exceeding 1000 atoms have been demonstrated.",
    relatedConcepts: ["coupling_map", "fidelity", "bloch_sphere"],
    labContext:
      `Running a neutral atom array involves a complex optical sequence:

* **Initial Loading**: Pre-cool atoms in a standard Magneto-Optical Trap (MOT), then load them into microscopic optical tweezers generated by a Spatial Light Modulator (SLM).
* **Array Imaging**: Image the stochastic loading pattern using a high-NA objective and an sCMOS camera.
* **Deterministic Rearrangement**: Calculate the defects, then use a dynamic Acousto-Optic Deflector (AOD) to mechanically drag atoms and perfectly fill the target target geometry.
* **Gate Execution**: To perform entangling gates, briefly excite adjacent atoms to strongly interacting Rydberg states using a precise two-photon (UV + IR) laser transition.`,
    keyEquations: [
      `V_{dd} = \\frac{C_6}{r^6} \\quad \\text{(van der Waals Rydberg interaction)}`,
      `\\text{Blockade radius: } r_b = \\left(\\frac{C_6}{\\hbar\\Omega}\\right)^{1/6}`,
      `\\text{Trap depth: } U_0 = \\frac{\\alpha I}{2\\varepsilon_0 c} \\quad \\text{(polarizability } \\alpha \\text{, intensity } I \\text{)}`,
    ],
    typicalValues:
      `Neutral atom arrays frequently utilize species like $^{87}$Rb, $^{133}$Cs, or $^{88}$Sr. Modern architectures can scale to massive **100 to 1000+ atom arrays**. The optical tweezers operate at a trap depth of 1–5 mK. Interactions are driven by the massive Rydberg $C_6$ coefficient (typically $10^5\\text{--}10^8$ GHz$\\cdot\\mu$m$^6$), enabling two-qubit gate fidelities of **99.0% to 99.5%**. Coherence times ($T_2$) range from 1–10 ms for ground hyperfine states, but drop to 10–100 $\\mu$s while shelved in the sensitive Rydberg state.`,
    commonPitfalls:
      `The primary limitation in neutral atom circuits is **atom loss during Rydberg excitation**. Because typical optical tweezers are anti-trapping for highly excited Rydberg states, atoms can literally fly away mid-gate. Mitigate this by utilizing rapid pulsed-trap schemes (turning the trap off during the gate). Furthermore, slight position fluctuations in the tweezers drastically alter the interaction strength, causing shot-to-shot gate fidelity variations. High-frequency **laser phase noise** on the two-photon Rydberg transition is another major bottleneck for entangling gates.`,
    references: [
      {
        label:
          "Browaeys & Lahaye, 'Many-body physics with individually controlled Rydberg atoms', Nature Physics 16, 132 (2020)",
        url: "https://doi.org/10.1038/s41567-019-0733-z",
      },
      {
        label:
          "Evered et al., 'High-fidelity parallel entangling gates on a neutral atom quantum computer', Nature 622, 268 (2023)",
        url: "https://doi.org/10.1038/s41586-023-06481-y",
      },
    ],
  },
  nv_center: {
    term: "NV Center",
    shortDefinition: "Nitrogen-vacancy color center in diamond",
    deepDefinition:
      "An NV center is a point defect in diamond consisting of a substitutional nitrogen atom adjacent to a carbon vacancy. Its electronic spin (S = 1) can be optically initialized, coherently manipulated with microwaves, and read out via spin-dependent fluorescence at room temperature. NV centers are used for quantum sensing, networking, and small-scale quantum computation.",
    relatedConcepts: ["spin_qubit", "bloch_sphere", "t2"],
    labContext:
      `To initialize and control an NV center:

1. **Material Prep**: Implant $^{15}$N ions into a diamond lattice and anneal it at 800–1200$^{\\circ}$C to organically form NV defect centers.
2. **Defect Isolation**: Utilize a custom confocal fluorescence microscope with a 532 nm pump laser to locate candidates. Confirm true single-photon emission via an antibunching measurement ($g^{(2)}(0) < 0.5$).
3. **Level Splitting**: Apply a highly aligned static magnetic field (50–500 Gauss) straight along the NV's symmetry axis to forcefully break the degeneracy between the $m_s = \\pm 1$ states.
4. **Control**: Drive coherent spin transitions using a macroscopic microwave stripline positioned directly above the diamond.`,
    keyEquations: [
      `H = D S_z^2 + \\gamma_e B S_z \\quad \\text{(ground-state spin Hamiltonian)}`,
      `D \\approx 2.87 \\text{ GHz} \\quad \\text{(zero-field splitting)}`,
      `\\gamma_e = 2.8 \\text{ MHz/G} \\quad \\text{(electron gyromagnetic ratio)}`,
    ],
    typicalValues:
      `Nitrogen-Vacancy (NV) centers possess a natural zero-field splitting ($D$) of **2.87 GHz**. Remarkably, they boast a $T_1$ of **1 to 10 ms at room temperature**. The $T_2$ (Hahn echo) typically extends from 1 to 600 $\\mu$s, though the bare $T_2^*$ is much shorter (1–20 $\\mu$s). Upon optical excitation, they emit fluorescence at 50–200 kcounts/s, yielding a modest optical readout contrast of **10% to 30%**.`,
    commonPitfalls:
      `A fundamental limitation of NV centers is the **low optical readout contrast**. Because distinguishing the $m_s = 0$ state from $m_s = \\pm 1$ relies on a mere $\\sim 30\\%$ difference in fluorescence intensity, massive shot averaging is absolutely essential for reliable state estimation. Moreover, the dense bath of naturally occurring **$^{13}$C nuclear spins** in standard diamond induces rapid decoherence. To maximize $T_2$, you must use expensive, isotopically purified $^{12}$C diamond substrates.`,
    references: [
      {
        label:
          "Doherty et al., 'The nitrogen-vacancy colour centre in diamond', Physics Reports 528, 1 (2013)",
        url: "https://doi.org/10.1016/j.physrep.2013.02.001",
      },
      {
        label:
          "Childress & Hanson, 'Diamond NV centers for quantum computing and communication', MRS Bulletin 38, 134 (2013)",
        url: "https://doi.org/10.1557/mrs.2013.20",
      },
    ],
  },
  photonic_qubit: {
    term: "Photonic Qubit",
    shortDefinition: "Qubit encoded in photon polarization or path",
    deepDefinition:
      "Photonic qubits encode information in degrees of freedom of single photons — polarization, time-bin, or path. They travel at the speed of light, making them ideal for quantum networking, but two-qubit gates require nonlinear interactions or measurement-based schemes (fusion gates). Linear-optical quantum computing relies on probabilistic entangling operations boosted by multiplexing.",
    relatedConcepts: ["fidelity", "coupling_map"],
    labContext:
      `To operate a photonic quantum circuit:

* **Source**: Generate high-purity single photons utilizing either probabilistic SPDC crystals or deterministic semiconductor quantum dots.
* **Encoding**: Encode the quantum information. This is typically done via polarization (manipulated with wave plates), time-bins (using imbalanced Mach-Zehnder interferometers), or physical spatial paths.
* **Routing**: Route the photons through an actively phase-stabilized network of beam splitters and phase shifters. Active feedback on the mirrors is essential to prevent thermal drift.
* **Detection**: Terminate the computation by detecting the output modes using ultra-efficient SNSPDs housed in a 1 K cryostat.`,
    keyEquations: [
      `\\text{Visibility: } V = \\frac{N_{max} - N_{min}}{N_{max} + N_{min}}`,
      `\\text{HOM dip: } P_{coincidence} = \\frac{1}{2}(1 - V e^{-\\Delta t^2/2\\sigma^2})`,
      `\\text{Fusion gate success probability: } p = 1/2 \\quad \\text{(linear optics)}`,
    ],
    typicalValues:
      `Modern photonic sources exhibit brightness levels from $10^4$ to $10^8$ entangled pairs/s/mW. For detection, Superconducting Nanowire Single-Photon Detectors (SNSPDs) provide staggering efficiencies of **>95% at 1550 nm**, paired with ultra-low timing jitter (20–50 ps). Advanced quantum dot sources achieve photon indistinguishability exceeding **99%**. Signal transmission through standard telecom fiber experiences minimal loss, roughly **0.2 dB/km** at 1550 nm.`,
    commonPitfalls:
      `In photonic quantum computing, **photon loss is the absolute dominant error**. Because linear optical gates rely on post-selection, every single percent of additional loss degrades the overall algorithmic success rate exponentially. Additionally, **spatiotemporal mode mismatch** between incoming photons drastically reduces Hong-Ou-Mandel (HOM) visibility, ruining entangling operations. Finally, spontaneous parametric down-conversion (SPDC) sources suffer from probabilistic multi-photon emission; one must intentionally keep the mean photon number low ($\\mu \\approx 0.01\\text{--}0.1$) to avoid multi-photon contamination.`,
    references: [
      {
        label:
          "Kok et al., 'Linear optical quantum computing with photonic qubits', RMP 79, 135 (2007)",
        url: "https://doi.org/10.1103/RevModPhys.79.135",
      },
      {
        label:
          "Bartolucci et al., 'Fusion-based quantum computation', Nature Comm. 14, 912 (2023)",
        url: "https://doi.org/10.1038/s41467-023-36493-1",
      },
    ],
  },
  spin_qubit: {
    term: "Spin Qubit",
    shortDefinition: "Qubit using electron or nuclear spin in semiconductor quantum dots",
    deepDefinition:
      "Spin qubits encode information in the spin-up/spin-down states of electrons or nuclei confined in semiconductor quantum dots (Si/SiGe, GaAs). They offer nanometer-scale footprints and potential compatibility with CMOS manufacturing. Single-qubit gates use EDSR or ESR, while two-qubit gates use exchange coupling. T2* ranges from 1 μs to >1 ms in isotopically purified ²⁸Si.",
    relatedConcepts: ["qubit_frequency", "fidelity", "coupling_map"],
    labContext:
      `The workflow for controlling spin qubits involves precise DC and microwave tuning:

1. **Fabrication**: Create microscopic quantum dots via intricate electron-beam lithography deposited over high-mobility Si/SiGe or GaAs/AlGaAs heterostructures.
2. **Tuning**: In a dilution refrigerator at $\\sim 20$ mK, painstakingly tune dozens of electrostatic gate voltages to confidently load exactly *one* single electron per dot. This is verified using adjacent charge sensors like a Quantum Point Contact (QPC).
3. **Initialization**: Apply a massive global magnetic field (0.5–1.5 T) to lift the spin degeneracy via the Zeeman effect.
4. **Control**: Execute single-qubit rotations utilizing targeted Electron Spin Resonance (ESR) or Electric Dipole Spin Resonance (EDSR).`,
    keyEquations: [
      `E_Z = g \\mu_B B \\quad \\text{(Zeeman splitting)}`,
      `\\text{Exchange coupling: } J(\\varepsilon) \\propto \\frac{t^2}{\\Delta E} \\quad \\text{(Hubbard model)}`,
      `\\text{EDSR Rabi frequency: } \\Omega \\propto \\frac{g \\mu_B b_{sl} E_{ac}}{\\Delta E}`,
    ],
    typicalValues:
      `In silicon spin qubits, the Zeeman splitting typically ranges from **10 to 40 GHz** under a $0.5\\text{--}1.5$ Tesla field. The spin-relaxation time $T_1$ is exceptionally long, spanning **0.1 to 100 ms**. In isotopically purified $^{28}$Si, $T_2^*$ reaches 10–120 $\\mu$s, while a Hahn echo can extend $T_2$ to an impressive 1–30 ms. Current single-qubit fidelities exceed **99.9%**, with two-qubit fidelities trailing slightly at **98% to 99.8%**. The physical quantum dots themselves are extremely compact, measuring just 30–100 nm across.`,
    commonPitfalls:
      `The primary nemesis of spin qubits is **background charge noise**. This electrical noise violently couples into the delicate exchange interaction ($J$), severely degrading two-qubit gate fidelity. To mitigate this, one must rigorously bias the system at the **symmetric operating point** where it becomes first-order insensitive to electrical fluctuations. Furthermore, silicon possesses an inherent **valley degeneracy**; if the energetic valley splitting isn't sufficiently large (target $>100$ $\\mu$eV), low-lying excited states will disastrously interfere with standard spin manipulation.`,
    references: [
      {
        label:
          "Noiri et al., 'Fast universal quantum gate above the fault-tolerance threshold in silicon', Nature 601, 338 (2022)",
        url: "https://doi.org/10.1038/s41586-021-04182-y",
      },
      {
        label:
          "Burkard et al., 'Semiconductor spin qubits', RMP 95, 025003 (2023)",
        url: "https://doi.org/10.1103/RevModPhys.95.025003",
      },
    ],
  },
  cat_qubit: {
    term: "Cat Qubit",
    shortDefinition: "Qubit encoded in superpositions of coherent states",
    deepDefinition:
      "A cat qubit encodes quantum information in the even/odd-parity superpositions of coherent states |±α⟩ in a microwave cavity stabilized by a two-photon driven-dissipative process. Bit-flip errors are exponentially suppressed with increasing |α|², leaving only phase-flip errors to be corrected by a simpler repetition code. This asymmetric noise bias simplifies the QEC overhead.",
    relatedConcepts: ["resonator", "surface_code", "leakage"],
    labContext:
      `To engineer a stabilized cat qubit:

* **Hardware Setup**: Utilize a remarkably high-Q superconducting microwave cavity (often 3D or coaxial), dispersively coupled to a non-linear ancilla transmon.
* **Stabilization**: Drive a continuous parametric pump tone onto the ancilla-cavity system to engineer the necessary two-photon dissipation landscape.
* **Observation**: Instead of standard energy detection, monitor the **photon number parity** as the primary logical observable.
* **Benchmarking**: Rigorously characterize $T_X$ as a function of drive power; you should observe it scaling exponentially with $|\\alpha|^2$, while $T_Z$ degrades linearly due to inevitable single-photon loss.`,
    keyEquations: [
      `T_X \\propto \\frac{\\exp(2|\\alpha|^2)}{\\kappa} \\quad \\text{(exponential bit-flip suppression)}`,
      `T_Z \\approx \\frac{1}{\\kappa |\\alpha|^2} \\quad \\text{(phase-flip rate linear in } \\bar{n} \\text{)}`,
      `|\\alpha\\rangle \\pm |-\\alpha\\rangle \\quad \\text{(cat state basis)}`,
    ],
    typicalValues:
      `Cat qubits operate by macroscopic superpositions in a cavity. The engineered mean photon number $|\\alpha|^2$ is typically held between 2 and 10. Due to this robust encoding, the effective bit-flip time $T_X$ is massively enhanced, ranging from **10 ms to over 10 seconds**. However, the phase-flip time $T_Z$ remains vulnerable at 10–100 $\\mu$s. The base superconducting cavity $T_1$ is 1–10 ms, while the engineered two-photon dissipation rate $\\kappa_2$ is aggressively driven at 0.1–1 MHz.`,
    commonPitfalls:
      `Cat qubits theoretically promise exponential suppression of bit-flips, but this **only holds if the two-photon pump is immaculately stabilized**. Any amplitude or phase fluctuations in the strong microwave pump will resonantly excite catastrophic transitions directly between the distinct cat states. Additionally, state readout is non-trivial; it must strictly preserve photon-number parity. Standard transmon dispersive readout introduces violent back-action. You must execute precise **Quantum Non-Demolition (QND) parity measurements** using a coupled ancilla.`,
    references: [
      {
        label:
          "Lescanne et al., 'Exponential suppression of bit-flips in a qubit encoded in an oscillator', Nature Physics 16, 509 (2020)",
        url: "https://doi.org/10.1038/s41567-020-0824-x",
      },
      {
        label:
          "Grimm et al., 'Stabilization and operation of a Kerr-cat qubit', Nature 584, 205 (2020)",
        url: "https://doi.org/10.1038/s41586-020-2587-z",
      },
    ],
  },
  majorana_fermion: {
    term: "Majorana Fermion",
    shortDefinition: "Topologically protected qubit using Majorana zero modes",
    deepDefinition:
      "Majorana-based qubits encode information non-locally in pairs of Majorana zero modes bound to topological superconductor nanowire endpoints. Braiding operations on these modes implement topologically protected gates immune to local noise. The approach is theoretically compelling but experimentally nascent, requiring extremely clean semiconductor-superconductor heterostructures at millikelvin temperatures.",
    relatedConcepts: ["dilution_refrigerator", "surface_code", "fidelity"],
    labContext:
      `Exploring Majorana zero modes is a grueling materials challenge:

1. **Growth**: Grow immaculate semiconductor-superconductor heterostructures (such as InAs/InSb nanowires epitaxially proximitized by a thin shell of Al) using advanced Molecular Beam Epitaxy (MBE).
2. **Environment**: Cool the device deeply below 50 mK inside a dilution refrigerator equipped with a precise 3D vector magnet.
3. **Field Alignment**: Align the magnetic field precisely parallel to the nanowire axis.
4. **Tuning**: Carefully tune local electrostatic gates to push the chemical potential into the topological regime.
5. **Measurement**: Conduct meticulous tunneling spectroscopy looking for the elusive zero-bias conductance peak, while actively cross-checking against known trivial mimics.`,
    keyEquations: [
      `E_{gap} = \\Delta_{ind} \\sqrt{1 - (\\mu/\\Delta_{ind})^2} \\quad \\text{(topological gap)}`,
      `\\text{Braiding: } \\gamma_i \\gamma_j \\rightarrow \\pm\\gamma_j \\gamma_i \\quad \\text{(non-Abelian exchange)}`,
      `\\text{Splitting: } \\delta E \\propto \\exp(-L/\\xi) \\quad \\text{(finite-wire Majorana overlap)}`,
    ],
    typicalValues:
      `In topological nanowire architectures, the induced superconducting gap $\\Delta_{\\text{ind}}$ measures 50–250 $\\mu$eV, while the critical topological gap is narrower, typically 20–100 $\\mu$eV. Reaching the topological phase requires an aligned external B-field of **0.1 to 1.5 T** and ultra-low operating temperatures below 50 mK. The Majorana coherence length $\\xi$ spans 100–500 nm, necessitating physical wire lengths of 1–5 $\\mu$m to prevent overlap.`,
    commonPitfalls:
      `The ultimate pitfall in Majorana research is being fooled by **trivial zero-bias peaks**. Accidental Andreev bound states, simple material disorder, or the Kondo effect can completely mimic the local tunneling signatures of true Majorana zero modes. To avoid false positives, experimentalists must verify signatures using rigorous multiple diagnostics, including non-local conductance, the strict $2e^2/h$ quantized plateau, and the requisite gap closing-and-reopening signature. Ultimately, **material quality is paramount**—even microscopic disorder can totally destroy the delicate topological phase.`,
    references: [
      {
        label:
          "Lutchyn et al., 'Majorana zero modes in superconductor–semiconductor heterostructures', Nature Reviews Materials 3, 52 (2018)",
        url: "https://doi.org/10.1038/s41578-018-0003-1",
      },
      {
        label:
          "Aghaee et al. (Microsoft), 'InAs-Al hybrid devices passing the topological gap protocol', PRB 107, 245423 (2023)",
        url: "https://doi.org/10.1103/PhysRevB.107.245423",
      },
    ],
  },

  // ── Experiment ─────────────────────────────────────────────────────

  pulse_schedule: {
    term: "Pulse Schedule",
    shortDefinition: "Time-ordered sequence of control pulses",
    deepDefinition:
      "A pulse schedule is the low-level representation of a quantum circuit as a time-ordered list of analog waveforms assigned to specific drive, flux, and readout channels. The compiler maps gate-level instructions to calibrated pulse envelopes, respecting timing constraints and channel bandwidth. Schedules are executed by the FPGA sequencer.",
    relatedConcepts: ["fpga", "iq_envelope", "drive_line"],
    labContext:
      `Constructing a robust pulse schedule requires strict timing discipline:

1. **Framework Compilation**: Utilize the cudaq::pulse API to define waveforms and bind them to physical AWG channels through the QubiC compiler toolchain.
2. **Alignment Constraints**: Program strict timing constraints to guarantee that multi-qubit entangling pulses fire with perfect, nanosecond-level synchronization.
3. **Visualization**: Always render a dense graphical timeline plot of the entire schedule. Visually inspect it to verify that multiplexed readout pulses do not accidentally overlap with delicate coherent control operations.
4. **Hardware Hand-off**: Export the compiled array sequence down to the FPGA, and physically trigger an oscilloscope to confirm the digital logic matches analog reality.`,
    keyEquations: [
      `\\text{Total duration: } T = \\max(t_{end}(\\text{channel}_i)) \\quad \\text{for all channels}`,
      `\\text{Timing granularity: } dt = 1/f_s \\quad \\text{(sample rate)}`,
      `\\text{Gate time budget: } T_{gate} \\ll T_1, T_2`,
    ],
    typicalValues:
      `At the instruction level, the temporal hierarchy of a quantum circuit is stark. Single-qubit gates execute in a lightning-fast **20 to 60 ns**. Two-qubit entangling gates are an order of magnitude slower, spanning 60 to 500 ns. The macroscopic measurement pulse dominates the timeline, dragging on for 300 to 2000 ns. The underlying FPGA sequencer typically enforces a strict, rigid minimum time-step resolution ($dt$) of a mere 0.25 to 1.0 ns.`,
    commonPitfalls:
      `The most common programming error in schedule design is **digital pulse collisions**. If two software instructions overlap in time on the exact same physical channel, the sequencer will silently add the arrays together, launching a violently distorted, high-amplitude waveform at the chip. You must visualize the timeline to catch conflicts. Equally devastating is failing to program a sufficient 'ring-down' idle time after a readout pulse; if the next circuit repetition begins while the resonator is still full of photons, initial state preparation will completely fail.`,
    references: [
      {
        label: "NVIDIA CUDA-Q, 'Pulse-level programming with cudaq::pulse'",
        url: "https://nvidia.github.io/cuda-quantum/latest/specification/cudaq/kernels.html",
      },
      {
        label:
          "Shi et al., 'QubiC: An open-source FPGA-based control and measurement system for superconducting quantum information processors', Rev. Sci. Instrum. 95, 044702 (2024)",
        url: "https://doi.org/10.1063/5.0171858",
      },
    ],
  },
  drive_line: {
    term: "Drive Line",
    shortDefinition: "Physical control line delivering microwave pulses to a qubit",
    deepDefinition:
      "A drive line is the microwave transmission path from the room-temperature electronics through the cryostat to the qubit chip. It includes DAC output, mixer upconversion, attenuators at each cryostat stage, and an on-chip coupling capacitor. Crosstalk between adjacent drive lines must be characterized and compensated.",
    relatedConcepts: ["control_stack", "mixer", "attenuator", "crosstalk"],
    labContext:
      `To safely construct a cryogenic microwave drive line:

* **Room Temperature Setup**: Route the signal from the high-speed DAC, through the analog IQ mixer, and aggressively filter it with a tight bandpass filter to kill out-of-band noise.
* **Thermal Sinking**: As the coax enters the fridge, rigidly clamp the cable outer conductors directly to the massive copper plates at the 50 K and 4 K stages to aggressively strip away vibrational heat.
* **Material Selection**: Switch strictly to stainless steel or NbTi superconducting coaxial cables for the final plunge from 4 K down to 10 mK to preserve the thermal budget.
* **Validation**: Run a sweeping $S_{21}$ VNA transmission test from the top flange down to the chip package to mathematically prove the line's integrity *before* initiating the multi-day cooldown.`,
    keyEquations: [
      `\\text{Attenuation per stage: } A_i \\text{ (dB) at temperature } T_i`,
      `\\text{Cable thermal load: } \\dot{Q} = \\frac{\\kappa A}{L} \\Delta T`,
      `\\text{Transmitted power at chip: } P_{chip} = P_{DAC} - A_{total}`,
    ],
    typicalValues:
      `A modern superconducting architecture demands immense cabling infrastructure. Each tunable qubit requires a dedicated single-qubit microwave drive line plus a high-bandwidth DC flux bias line. The microwave line is padded with a massive **60 to 70 dB** of attenuation. Below the 4 K stage, the physical cabling transitions to ultra-low thermal conductivity **NbTi semi-rigid coaxial cables** (typically 0.085-inch diameter) to prevent conducting heat straight into the mixing chamber.`,
    commonPitfalls:
      `A highly insidious vector for decoherence is **blackbody infrared radiation**. Room-temperature IR photons can literally travel down the empty space inside the coaxial cables, violently smashing into the chip and shattering Cooper pairs, thus degrading $T_1$. You absolutely must install specialized IR-absorbing materials (like Eccosorb filters) at the coldest stage. Furthermore, a single loose SMA connector will cause wildly fluctuating microwave reflections; you must strictly torque every single connection to exactly 5 in-lbs using a calibrated wrench.`,
    references: [
      {
        label:
          "Krinner et al., 'Engineering cryogenic setups for 100-qubit scale superconducting circuit systems', EPJ Quantum Technology 6, 2 (2019)",
        url: "https://doi.org/10.1140/epjqt/s40507-019-0072-0",
      },
      {
        label:
          "Yeh et al., 'Microwave attenuators for use in quantum circuits', J. Appl. Phys. 121, 224501 (2017)",
        url: "https://doi.org/10.1063/1.4984894",
      },
    ],
  },
  iq_envelope: {
    term: "I/Q Envelope",
    shortDefinition: "In-phase and quadrature components of a pulse",
    deepDefinition:
      "The I/Q envelope defines the baseband in-phase (I) and quadrature (Q) amplitude profiles of a control pulse before upconversion. The I channel controls the rotation axis on the Bloch sphere equator, and the Q channel enables DRAG corrections or off-axis rotations. Typical envelopes are Gaussian, cosine-edge flat-top, or numerically optimized shapes.",
    relatedConcepts: ["pulse_shaping", "drag", "mixer", "dac"],
    labContext:
      `To program and deploy custom baseband envelopes:

1. **Array Generation**: Synthesize the discrete I and Q mathematical arrays in your control software, strictly ensuring the total array length is a perfect multiple of the hardware DAC's block granularity (usually 4 or 16 samples).
2. **Derivative Corrections**: If deploying a Gaussian shape on the I-channel, immediately calculate and apply the scaled, numerical derivative to the Q-channel to enact DRAG.
3. **Spectral Check**: Play the envelope in a continuous loop and measure the upconverted output on a spectrum analyzer to ensure your sharp digital edges haven't spawned illegal high-frequency sidebands.
4. **Re-Calibration**: Be aware that drastically altering the pulse envelope shape or width can alter the effective mixer operating point; you may need to softly re-tune your DC offsets to maintain perfect LO nulling.`,
    keyEquations: [
      `I(t) = A \\operatorname{env}(t) \\cos(\\phi), \\quad Q(t) = A \\operatorname{env}(t) \\sin(\\phi) \\quad \\text{(rotation angle } \\phi \\text{)}`,
      `\\text{Gaussian: } \\operatorname{env}(t) = \\exp(-t^2/2\\sigma^2)`,
      `\\text{DRAG: } Q(t) = -\\beta \\frac{dI/dt}{\\alpha} \\quad \\text{(derivative correction)}`,
    ],
    typicalValues:
      `Standard single-qubit I/Q envelopes utilize a Gaussian shape with a $\sigma$ of **4 to 12 ns**, aggressively truncated at $\pm 2\sigma$ or $\pm 3\sigma$ to enforce finite pulse durations of 20 to 60 ns. Flat-top entangling pulses demand smooth cosine edges of 4 to 8 ns to limit bandwidth. The derivative DRAG coefficient $\beta$ is carefully calibrated between $-1$ and $+1$. These continuous mathematical arrays are ultimately discretized by the AWG into a rigid 16-bit vertical amplitude resolution.`,
    commonPitfalls:
      `A devastating software mistake is **truncating a Gaussian envelope before it naturally reaches zero**. The resulting digital 'step' at the boundary triggers a violent high-frequency transient that blasts spectral leakage across the entire chip. Always mathematically force the envelope to zero, or apply a smooth windowing function. Additionally, because DAC analog filters take a fraction of a nanosecond to settle, the first sample of an I/Q pulse often suffers a severe phase transient; it is wise to prepend a zero-amplitude buffer sample to let the hardware stabilize.`,
    references: [
      {
        label:
          "Gambetta et al., 'Analytic control methods for high-fidelity unitary operations in a weakly nonlinear oscillator', PRA 83, 012308 (2011)",
        url: "https://doi.org/10.1103/PhysRevA.83.012308",
      },
      {
        label:
          "McKay et al., 'Efficient Z gates for quantum computing', PRA 96, 022330 (2017)",
        url: "https://doi.org/10.1103/PhysRevA.96.022330",
      },
    ],
  },
  sample_rate: {
    term: "Sample Rate",
    shortDefinition: "Digitization rate of control/readout electronics",
    deepDefinition:
      "The sample rate is the number of analog samples generated (DAC) or captured (ADC) per second, typically 1–4 GS/s for modern quantum control systems. It determines the Nyquist bandwidth available for pulse shaping and sets the minimum time resolution of waveform features. Higher sample rates enable faster gates and finer pulse engineering.",
    relatedConcepts: ["dac", "adc", "iq_envelope"],
    labContext:
      `To correctly orchestrate the timing architecture:

* **Nyquist Verification**: Confirm that your intended waveform's highest frequency component is strictly less than half your DAC's sample rate ($f_s/2$).
* **Synthesis Strategy**: If operating a 2 GS/s DAC, you absolutely cannot generate a 5 GHz tone natively. You must synthesize a low-frequency IF tone (e.g., 100 MHz) and mathematically upconvert it using an analog local oscillator.
* **Filter Checks**: Rigorously verify that the DAC's analog reconstruction filter rolls off fiercely before the Nyquist boundary to suppress higher-order digital images.
* **Memory Management**: Always calculate the exact array size required before compilation ($N_{\text{samples}} = f_s \times T_{\text{pulse}}$) to ensure you don't overflow the FPGA's local waveform memory buffers.`,
    keyEquations: [
      "f_{Nyquist} = f_s/2",
      `\\text{Waveform memory: } N = f_s T_{pulse}`,
      `\\text{Time resolution: } \\Delta t = 1/f_s`,
    ],
    typicalValues:
      `Modern pulse generators dictate the absolute temporal resolution of the experiment. Baseband DACs typically run at a sample rate of **1 to 4 GS/s**, while cutting-edge direct RF synthesis DACs clock a staggering **8 to 12 GS/s**. Readout ADCs sample more slowly, usually at 0.5 to 2 GS/s. To support deep RB sequences, the onboard FPGA RAM must cache between $10^6$ and $10^9$ discrete samples per channel, supporting a wide IF processing bandwidth of 250 to 500 MHz.`,
    commonPitfalls:
      `A fatal digital trap is **violating the Nyquist limit**. Undersampling a high-frequency waveform physically aliases the signal, folding the power into unpredictable 'ghost' tones that will unintentionally drive spectator qubits. Furthermore, programming a logical pulse duration that does not divide perfectly by the discrete hardware sample period ($dt$) forces the compiler to interpolate or round the values. This mathematical rounding induces shot-to-shot timing jitter that severely limits the ultimate floor of your two-qubit gate fidelity.`,
    references: [
      {
        label:
          "Oppenheim & Willsky, Signals and Systems, 2nd ed., Pearson (1996)",
      },
      {
        label:
          "Stefanazzi et al., 'The QICK: Quantum Instrumentation Control Kit', Rev. Sci. Instrum. 93, 044709 (2022)",
        url: "https://doi.org/10.1063/5.0076249",
      },
    ],
  },
  shot: {
    term: "Shot",
    shortDefinition: "Single execution of a circuit followed by measurement",
    deepDefinition:
      "A shot is one complete cycle of state preparation, gate application, and measurement. Because quantum measurement is probabilistic, experiments collect thousands of shots (typically 1,000–100,000) to estimate expectation values and probability distributions. Shot budget determines statistical uncertainty: standard error scales as 1/√N.",
    relatedConcepts: ["state_discrimination", "fidelity"],
    labContext:
      `To optimize data acquisition strategies:

1. **Define the Goal**: Tailor the shot count strictly to the needed statistical precision. Use 500 shots for a rapid, binary sanity check, but push to 10,000+ when chasing the final hundredth of a percent in gate fidelity.
2. **Repetition Rate**: Set the inter-shot delay aggressively based on the specific $T_1$ of the qubit. Waiting 10 seconds between shots on a transmon is absurd; waiting 10 $\mu$s guarantees the qubit hasn't relaxed yet.
3. **Drift Detection**: When debugging a noisy calibration, do not simply look at the averaged outcome. Plot the raw, un-averaged single-shot outcomes directly against time to visually hunt for sudden jumps, discrete TLS fluctuators, or slow thermal drifts.`,
    keyEquations: [
      `\\text{Standard error: } \\sigma_p = \\sqrt{p(1-p)/N}`,
      `\\text{Shots for precision } \\delta: N \\geq p(1-p)/\\delta^2`,
      `\\text{Expectation value: } \\langle O \\rangle \\approx \\frac{1}{N} \\sum_i o_i`,
    ],
    typicalValues:
      `Quantum states are probabilistic, requiring massive statistical sampling. A simple calibration check might use just 1,000 shots, whereas high-precision tomography demands **up to 100,000 shots**. The repetition rate is usually bottlenecked to **1 to 50 kHz** because the qubit requires roughly $5 \times T_1$ to passively relax between iterations. The fundamental statistical precision of a binomial measurement scales with $1/\sqrt{N}$; taking 10,000 shots yields an uncertainty of roughly $\pm 0.5\%$ on $P(|1\rangle)$.`,
    commonPitfalls:
      `A common shortcut that destroys automated calibrations is **running too few shots per point**. Starving the optimizer of data creates a violently noisy cost function landscape, completely breaking gradient-descent algorithms. Conversely, executing a massive 2-hour 2D sweep with high shot counts invites a different disaster: **slow system drift**. A 50 kHz qubit frequency drift midway through the sweep will make the first row of data entirely inconsistent with the last row. You must actively randomize or interleave the grid points to decorrelate long-term drift from the swept parameters.`,
    references: [
      {
        label:
          "Nielsen & Chuang, Quantum Computation and Quantum Information, Cambridge Univ. Press (2010)",
      },
      {
        label:
          "van den Berg et al., 'Probabilistic error cancellation', PRL 131, 210601 (2023)",
        url: "https://doi.org/10.1103/PhysRevLett.131.210601",
      },
    ],
  },
  state_discrimination: {
    term: "State Discrimination",
    shortDefinition: "Classifying measurement outcomes as |0⟩ or |1⟩",
    deepDefinition:
      "State discrimination converts raw I/Q readout data into binary outcomes by applying a classification boundary (linear or trained via machine learning) in the I/Q plane. Assignment fidelity measures the accuracy of this classification. Optimal discriminators account for readout-induced transitions and multi-level leakage.",
    relatedConcepts: ["iq_plane", "dispersive_readout", "shot"],
    labContext:
      `To train a robust state discriminator:

* **Calibration Gathering**: Rapidly collect thousands of single-shot demodulated I/Q points with the qubit prepared entirely in the ground state $|0\rangle$, then repeat the protocol after applying a sharp $\pi$-pulse to gather the $|1\rangle$ cloud.
* **Boundary Drawing**: Feed the data into a Gaussian Mixture Model to find the exact centroid and covariance of each blob, and calculate the optimal linear hyperplane that perfectly bisects them.
* **Higher States**: If your algorithm requires $|2\rangle$ detection (e.g., for leakage benchmarking), append an additional $e \rightarrow f$ $\pi$-pulse to map out the third, distinct phase-shifted blob.
* **Continuous Updating**: The boundary is highly sensitive to frequency and attenuation drift; automate the retraining of this classifier to run at the start of every major experimental block.`,
    keyEquations: [
      `\\text{Assignment fidelity: } F_{assign} = 1 - \\frac{1}{2}(P(1|0) + P(0|1))`,
      "\\text{SNR} = \\frac{|\\mu_1 - \\mu_0|}{\\sqrt{\\sigma_0^2 + \\sigma_1^2}}",
      `\\text{Optimal threshold: } \\operatorname{argmin}_\\theta [P(0)P(1|0,\\theta) + P(1)P(0|1,\\theta)]`,
    ],
    typicalValues:
      `High-performance state discrimination transforms noisy analog voltages into crisp digital bitstrings. In dispersive systems, the assignment fidelity typically ranges from **95% to 99.5%**. This requires the I/Q voltage blobs to be separated by a distance of **3 to 10 $\sigma$**, achieved over a tight integration window of 300 to 2000 ns. The final analog-to-digital decision is usually processed by a fast, hardware-level linear discriminant classifier.`,
    commonPitfalls:
      `The most asymmetric bias in state discrimination is **in-flight $T_1$ decay**. If a qubit starts in $|1\rangle$ but spontaneously decays to $|0\rangle$ precisely halfway through the 1000 ns readout pulse, the resulting voltage point smears into the empty space between the two blobs. This artificially inflates the $|0\rangle$ count. You must mathematically invert the measured distribution using a rigorous calibration confusion matrix. Furthermore, if you retrain the discriminator boundary using stale, day-old I/Q data, slow phase drift in the control stack will cause catastrophic misclassification.`,
    references: [
      {
        label:
          "Magesan et al., 'Machine learning for discriminating quantum measurement trajectories', PRL 114, 200501 (2015)",
        url: "https://doi.org/10.1103/PhysRevLett.114.200501",
      },
      {
        label:
          "Walter et al., 'Rapid high-fidelity single-shot dispersive readout of superconducting qubits', PRApplied 7, 054020 (2017)",
        url: "https://doi.org/10.1103/PhysRevApplied.7.054020",
      },
    ],
  },

  // ── Calibration ────────────────────────────────────────────────────

  rabi_oscillation: {
    term: "Rabi Oscillation",
    shortDefinition: "Oscillation between |0⟩ and |1⟩ under resonant drive",
    deepDefinition:
      "Rabi oscillations are the periodic exchange of population between |0⟩ and |1⟩ as a function of drive amplitude or pulse duration at the qubit resonance frequency. The oscillation period yields the Rabi frequency Ω, from which the π-pulse amplitude and duration are extracted. Decay of the oscillation envelope reveals driven-decoherence rates.",
    relatedConcepts: ["rabi_frequency", "pi_pulse", "pulse_shaping"],
    labContext:
      `To execute a rigorous Rabi calibration:

1. **Configure the Drive**: Ensure the microwave generator is locked strictly on resonance with the target qubit.
2. **Execute the Sweep**: Systematically sweep the digital amplitude of the drive pulse (Power Rabi) while holding the duration rigidly fixed, or sweep the temporal duration (Time Rabi) at a constant amplitude.
3. **Analyze the Curve**: Plot the averaged $P(|1\rangle)$ outcome against the swept variable. The curve must trace a mathematically pure sinusoid.
4. **Extract the Pulse**: The precise x-coordinate of the first maximum entirely defines your optimal $\pi$-pulse. The first minimum defines the $2\pi$-pulse.
5. **Troubleshoot**: If the oscillations damp out rapidly after only a few periods, strongly suspect heavy detuning or aggressive amplitude noise from the room-temperature amplifiers.`,
    keyEquations: [
      `P(|1\\rangle) = \\sin^2(\\Omega t/2) \\quad \\text{(resonant drive)}`,
      `\\Omega = dE/\\hbar \\quad \\text{(drive amplitude } \\times \\text{ dipole moment)}`,
      "t_\\pi = \\pi/\\Omega, \\quad t_{\\pi/2} = \\pi/(2\\Omega)",
    ],
    typicalValues:
      `Driving a quantum state yields classic Rabi oscillations. The drive strength, parameterized by $\Omega/2\pi$, typically operates between **5 and 100 MHz**, locking the precise $\pi$-pulse duration between 10 and 100 ns. A standard tune-up sweep involves collecting 50 to 200 granular amplitude points, averaging 1000 shots each. A healthy, well-thermalized qubit will exhibit a crisp oscillation visibility strictly exceeding **95%**.`,
    commonPitfalls:
      `A classic symptom of a poorly tuned setup is a **crushed Rabi envelope**. If the microwave drive is even fractionally off-resonance, the physical rotation axis tilts away from the equator; mathematically, the population $P(|1\rangle)$ will physically never reach 1.0, flattening the curve. Always lock the frequency via Ramsey first. Additionally, violently fast drives (where $\Omega > |\alpha|/4$) forcibly excite the $|1\rangle \rightarrow |2\rangle$ transition. This severe leakage warps the pristine sinusoid into a chaotic, beating waveform.`,
    references: [
      {
        label:
          "Krantz et al., 'A quantum engineer's guide to superconducting qubits', Appl. Phys. Rev. 6, 021318 (2019)",
        url: "https://doi.org/10.1063/1.5089550",
      },
      {
        label:
          "Rabi, 'Space quantization in a gyrating magnetic field', Phys. Rev. 51, 652 (1937)",
        url: "https://doi.org/10.1103/PhysRev.51.652",
      },
    ],
  },
  ramsey_fringe: {
    term: "Ramsey Fringe",
    shortDefinition: "Interference pattern measuring qubit frequency and T2*",
    deepDefinition:
      "Ramsey fringes are oscillatory signals in a Ramsey experiment caused by a deliberate detuning between the drive and qubit frequencies. Fitting the fringe frequency gives the detuning, and the exponential decay envelope yields T2*. This is the standard method for fine-tuning qubit frequency calibration after initial spectroscopy.",
    relatedConcepts: ["ramsey", "t2", "qubit_frequency"],
    labContext:
      `To orchestrate a Ramsey frequency tune-up:

* **Preparation**: Relying on a previously calibrated $\pi/2$ pulse, intentionally program the microwave generator to be off-resonance by exactly $1.0$ MHz.
* **The Sequence**: Fire the first $\pi/2$ pulse to drop the state onto the equator. Allow it to precess freely for a swept duration $\tau$. Fire the second $\pi/2$ pulse to project the accumulated phase onto the Z-axis for readout.
* **Curve Fitting**: Fit the resulting data to a decaying cosine function. The exponential decay envelope mathematically defines $T_2^*$.
* **Frequency Lock**: Subtract the fitted oscillation frequency from your deliberate 1.0 MHz offset. The difference is exactly how far your baseline frequency drifted, allowing for a permanent, sub-kHz software correction.`,
    keyEquations: [
      "P(|1\\rangle) = \\frac{1}{2}[1 - \\cos(2\\pi\\Delta f \\tau) e^{-\\tau/T_2^*}]",
      `f_{qubit} = f_{drive} - \\Delta f_{measured}`,
      `T_2^* = \\frac{1}{\\pi\\Delta\\nu} \\quad \\text{where } \\Delta\\nu \\text{ is FWHM Lorentzian dephasing linewidth}`,
    ],
    typicalValues:
      `Ramsey fringe experiments demand highly specific parameterization. The deliberate software detuning is typically bounded between **0.5 and 5 MHz**. The idle delay $\tau$ is swept from zero out to roughly **$5 \times T_2^*$**. Because transmon $T_2^*$ times hover between 10 and 100 $\mu$s, fitting the resulting 3 to 20 discrete oscillation fringes reliably yields a remarkable frequency estimation precision of 10 to 100 kHz.`,
    commonPitfalls:
      `Failure to adhere to the Nyquist theorem ruins Ramsey data. **Severe digital aliasing occurs** if the programmed detuning $\Delta f$ oscillates faster than the discrete delay step $1/(2\Delta\tau)$. Always mandate a bare minimum of 4 to 5 data points per single oscillation period. Furthermore, if the extracted $T_2^*$ is catastrophically shorter than the $T_1$ limit, the qubit is being hammered by severe low-frequency $1/f$ noise. You must instantly run a spin-echo sequence to quantify how much of that dephasing is actually reversible.`,
    references: [
      {
        label:
          "Ramsey, 'A molecular beam resonance method with separated oscillating fields', Phys. Rev. 78, 695 (1950)",
        url: "https://doi.org/10.1103/PhysRev.78.695",
      },
      {
        label:
          "Bylander et al., 'Noise spectroscopy through dynamical decoupling with a superconducting flux qubit', Nature Physics 7, 565 (2011)",
        url: "https://doi.org/10.1038/nphys1994",
      },
    ],
  },
  allxy_sequence: {
    term: "AllXY Sequence",
    shortDefinition: "21-element gate sequence for diagnosing calibration errors",
    deepDefinition:
      "The AllXY experiment applies all 21 combinations of two consecutive single-qubit gates from {I, X, Y, X/2, Y/2} and measures the resulting |1⟩ population. The ideal output is a staircase pattern; deviations reveal specific calibration errors — amplitude miscalibration, DRAG errors, frequency detuning, or mixer imbalance — each producing a characteristic signature.",
    relatedConcepts: ["rabi_oscillation", "drag", "fidelity"],
    labContext:
      `To execute and interpret the AllXY sequence:

1. **Run the Suite**: Iterate through the 21 prescribed gate pairs (e.g., $I-I$, $X-Y$, $Y/2-X/2$) in a single, rapid batch.
2. **Visualize the Staircase**: Plot the measured populations as a simple bar chart. The first 5 pairs must sit at 0.0, the next 12 must hover exactly at 0.5, and the final 4 must hit 1.0.
3. **Pattern Recognition**: Treat the deviations as a specific diagnostic barcode.
    * A uniform slope across the 0.5 plateau indicates a raw **amplitude error**.
    * A zig-zag, alternating deviation strongly points to an uncalibrated **DRAG coefficient**.
    * Severe asymmetry between the $X$ and $Y$ gates proves the analog **IQ mixer is deeply imbalanced**.`,
    keyEquations: [
      `\\text{Ideal } P(|1\\rangle) \\text{ staircase: } [0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1, 1, 1, 1]`,
      `\\text{Amplitude error signature: symmetric deviation from staircase}`,
      `\\text{DRAG error signature: } X/2-Y/2 \\neq Y/2-X/2`,
    ],
    typicalValues:
      `The AllXY sequence is a ruthlessly efficient diagnostic tool. It consists of exactly **21 specific gate pairs**. Running 1000 to 5000 shots per pair takes less than a minute. In an impeccably calibrated system, the resulting $P(|1\rangle)$ populations form a perfect, three-level staircase resting rigidly at exactly **0.0, 0.5, and 1.0**. It is highly sensitive, easily visualizing amplitude miscalibrations as small as $1\%$.`,
    commonPitfalls:
      `Do not over-interpret the AllXY results. **It is strictly a single-qubit diagnostic protocol**; it provides zero information regarding two-qubit entangling fidelity. Crucially, if you observe the entire theoretical staircase uniformly shifted upward or downward, the microwave pulses are likely fine—your readout discriminator has simply drifted and is wildly misclassifying states. Always run raw $|0\rangle$ and $|1\rangle$ SPAM fidelity checks directly adjacent to the AllXY sequence to rule out measurement drift.`,
    references: [
      {
        label:
          "Reed, 'Entanglement and quantum error correction with superconducting qubits', PhD thesis, Yale (2013)",
        url: "https://rsl.yale.edu/sites/default/files/files/RSL_Theses/reed.pdf",
      },
      {
        label:
          "Chen et al., 'Measuring and suppressing quantum state leakage in a superconducting qubit', PRL 116, 020501 (2016)",
        url: "https://doi.org/10.1103/PhysRevLett.116.020501",
      },
    ],
  },
  readout_optimization: {
    term: "Readout Optimization",
    shortDefinition: "Tuning readout frequency and power for best discrimination",
    deepDefinition:
      "Readout optimization adjusts the resonator probe frequency, pulse amplitude, and integration window to maximize the separation between |0⟩ and |1⟩ clusters in the I/Q plane. It balances signal-to-noise ratio against readout-induced qubit transitions (T1-limited errors). Typical optimization sweeps readout power and frequency on a 2D grid.",
    relatedConcepts: ["dispersive_readout", "state_discrimination", "resonator"],
    labContext:
      `To construct an optimal readout discriminator profile:

* **The 2D Sweep**: Execute a massive, dense 2D sweep iterating across hundreds of permutations of readout frequency and DAC amplitude.
* **Data Gathering**: At every single pixel in that grid, collect thousands of single-shot I/Q points for both the $|0\rangle$ and $|1\rangle$ states.
* **Calculate Fidelity**: Programmatically draw a linear boundary and calculate the strict assignment fidelity for every point to generate a topological heat map.
* **Lock the Coordinates**: Select the absolute maximum fidelity point on the map.
* **Window Tuning**: Finally, iteratively stretch the temporal integration window. Stopping too early abandons valid signal, but integrating too long simply sweeps up empty baseline noise.`,
    keyEquations: [
      `\\text{SNR} \\propto \\sqrt{\\kappa \\bar{n}_{readout}} \\frac{2\\chi}{\\kappa} \\quad \\text{(dispersive readout)}`,
      `\\text{Optimal readout time: } t_{opt} \\approx 4/\\kappa`,
      "\\text{Assignment fidelity: } F = 1 - \\frac{1}{2}(P(1|0) + P(0|1))",
    ],
    typicalValues:
      `Maximizing measurement fidelity requires aggressively sweeping parameters. The readout microwave power at the chip typically varies from a gentle **$-40$ dBm** up to a heavy **$-10$ dBm**. The probe frequency is meticulously scanned within a $\pm 5$ MHz window around the bare $\omega_r$. The temporal integration window is tuned between 300 and 2000 ns, hunting for an optimal SNR of 3 to 10 that routinely yields an assignment fidelity of $>99\%$.`,
    commonPitfalls:
      `A classic blunder in optimization is simply **cranking the readout power to maximum** to artificially boost SNR. Bombarding the resonator with massive photon populations violently violates the dispersive approximation, triggering readout-induced state transitions that flip the qubit mid-measurement. You must verify that your false-positive $P(|1\rangle | \text{prep } |0\rangle)$ rate remains flat as power increases. Furthermore, remember the optimal probe frequency is almost never the bare $\omega_r$; the ideal point fundamentally shifts by $\sim \pm \chi$ based on your specific bias toward $|0\rangle$ or $|1\rangle$ accuracy.`,
    references: [
      {
        label:
          "Walter et al., 'Rapid high-fidelity single-shot dispersive readout of superconducting qubits', PRApplied 7, 054020 (2017)",
        url: "https://doi.org/10.1103/PhysRevApplied.7.054020",
      },
      {
        label:
          "Gambetta et al., 'Qubit-photon interactions in a cavity: Measurement-induced dephasing and number splitting', PRA 74, 042318 (2006)",
        url: "https://doi.org/10.1103/PhysRevA.74.042318",
      },
    ],
  },
  flux_pulse: {
    term: "Flux Pulse",
    shortDefinition: "Voltage pulse tuning qubit frequency for two-qubit gates",
    deepDefinition:
      "A flux pulse is a fast voltage step applied to a dedicated flux line to temporarily shift a qubit's frequency via the flux-tunable SQUID loop. Bringing two qubits into resonance (or a specific avoided crossing) enables CZ or iSWAP two-qubit gates. Precise calibration of pulse amplitude, duration, and distortion compensation is critical for high gate fidelity.",
    relatedConcepts: ["qubit_frequency", "coupling_map", "fidelity"],
    labContext:
      `To engineer high-fidelity flux-controlled gates:

1. **DC Mapping**: Sweep the static flux bias while monitoring a Ramsey sequence to perfectly map out the qubit's parabolic flux-to-frequency transfer curve.
2. **Hunt the Crossing**: To calibrate a CZ gate, aggressively sweep both the fast flux pulse amplitude and the temporal interaction length. Look for the distinct 'chevron' interference pattern that signifies the critical avoided crossing between the $|11\rangle$ and $|02\rangle$ levels.
3. **Tune the Edge**: Adjust the rise/fall times to be highly adiabatic, guaranteeing the state successfully traverses the crossing without jumping levels.
4. **Apply Pre-distortion**: Utilize complex FIR/IIR digital filters on the FPGA to preemptively warp the pulse, perfectly counteracting the severe low-pass nature of the cryogenic coaxial cables.`,
    keyEquations: [
      `\\omega(\\Phi) = \\omega_{max} |\\cos(\\pi\\Phi/\\Phi_0)| [1 + d^2\\tan^2(\\pi\\Phi/\\Phi_0)]^{-1/4} \\quad \\text{(asymmetric SQUID)}`,
      `\\text{CZ phase: } \\phi_{CZ} = \\int \\zeta(t) dt = \\pi \\quad \\text{(conditional phase)}`,
      `\\text{Adiabaticity: } d\\omega/dt \\ll \\Delta^2 \\quad \\text{(gap-squared criterion)}`,
    ],
    typicalValues:
      `Executing two-qubit gates on tunable architectures requires massive, fast DC pulses. The flux amplitude rapidly sweeps from $0$ up to $1\,\Phi_0$. To minimize diabatic errors, the pulse edges require extreme rise times of **1 to 5 ns**. The total CZ entangling interaction typically completes in 30 to 200 ns. Because the flux line must carry both DC biases and nanosecond edges, the bandwidth must safely clear DC–500 MHz. Fixing hardware distortion requires robust digital pre-distortion using 2 to 10 tap IIR filters.`,
    commonPitfalls:
      `It is universally acknowledged that **analog flux pulse distortion is the absolute #1 source of CZ gate infidelity**. The complex transfer function of the cryogenic wiring severely warps the square wave, meaning the qubit experiences a ringing, chaotic trajectory. You absolutely must measure the physical step response and violently invert it in software. Additionally, an excessively fast flux slew rate will act as a microwave pump, blasting Cooper pairs apart and spawning highly destructive quasiparticles. Finally, remember that even when the pulse is off, persistent residual $ZZ$ coupling will continuously accumulate lethal phase errors across deep circuits.`,
    references: [
      {
        label:
          "Rol et al., 'Fast, high-fidelity conditional-phase gate exploiting leakage interference in weakly anharmonic superconducting qubits', PRL 123, 120502 (2019)",
        url: "https://doi.org/10.1103/PhysRevLett.123.120502",
      },
      {
        label:
          "Martinis & Geller, 'Fast adiabatic qubit gates using only σ_z control', PRA 90, 022307 (2014)",
        url: "https://doi.org/10.1103/PhysRevA.90.022307",
      },
    ],
  },
  cross_resonance_gate: {
    term: "Cross-Resonance Gate",
    shortDefinition: "Two-qubit gate via driving control qubit at target frequency",
    deepDefinition:
      "The cross-resonance (CR) gate drives the control qubit at the target qubit's frequency, generating a ZX interaction mediated by the static coupling. Gate speed depends on the coupling strength and frequency detuning. Active cancellation tones on the target qubit suppress unwanted IX and ZI terms. CR gates are the native two-qubit gate for fixed-frequency transmon architectures.",
    relatedConcepts: ["coupling_map", "transmon", "fidelity"],
    labContext:
      `To calibrate the notoriously complex Cross-Resonance gate:

* **The Primary Drive**: Forcefully apply a strong microwave tone matching the *target* qubit's frequency directly onto the *control* qubit's physical drive line.
* **Measure the Rate**: Sweep the CR pulse duration and calculate the resulting coherent oscillation rate of the target state.
* **Echo Sequence**: It is utterly mandatory to construct an 'echoed' CR sequence (CR $\rightarrow$ $X_{\text{control}}$ $\rightarrow$ -CR $\rightarrow$ $X_{\text{control}}$) to mathematically cancel out the massive, unwanted single-qubit $IX$ and $ZI$ rotations.
* **Active Cancellation**: Simultaneously inject a weak, highly phase-locked cancellation tone directly onto the target line. Continuously tune its amplitude and phase until the parasitic $IX$ leakage is totally nullified.`,
    keyEquations: [
      `H_{CR} = \\frac{\\omega_{ZX}}{2} Z_c \\otimes X_t + \\frac{\\omega_{IX}}{2} I_c \\otimes X_t + \\dots \\quad \\text{(CR Hamiltonian)}`,
      `\\omega_{ZX} \\propto \\frac{J \\Omega_{CR}}{\\Delta} \\quad \\text{(ZX rate, } \\Omega_{CR} = \\text{CR drive amplitude, } \\Delta = \\text{frequency detuning)}`,
      `\\text{Echoed CR: removes IX, ZI terms to first order}`,
    ],
    typicalValues:
      `The Cross-Resonance (CR) gate is a microwave-only entangling protocol. Due to its indirect nature, it is slow, requiring a gate duration of **100 to 500 ns**. It relies on an effective $ZX$ interaction rate of roughly 0.5 to 5 MHz, built upon a static qubit-qubit detuning of 50 to 200 MHz and a physical exchange coupling $J$ of 1 to 5 MHz. When augmented by a tightly calibrated active cancellation tone, state-of-the-art CR operations achieve two-qubit fidelities of **99.0% to 99.8%**.`,
    commonPitfalls:
      `The fundamental fragility of the CR gate lies in its **extreme sensitivity to frequency detuning**. A microscopic 100 kHz drift in either the control or target qubit frequency will violently alter the $ZX$ interaction rate, destroying gate fidelity. Furthermore, cranking the microwave drive amplitude to accelerate the gate is disastrous; it aggressively magnifies higher-order parasitic terms (like $ZY$ and $ZZ$) that are impossible to echo out, while simultaneously blasting the control qubit into the non-computational $|2\rangle$ state.`,
    references: [
      {
        label:
          "Rigetti & Devoret, 'Fully microwave-tunable universal gates in superconducting qubits', PRB 81, 134507 (2010)",
        url: "https://doi.org/10.1103/PhysRevB.81.134507",
      },
      {
        label:
          "Sheldon et al., 'Procedure for systematically tuning up crosstalk in the cross-resonance gate', PRA 93, 060302(R) (2016)",
        url: "https://doi.org/10.1103/PhysRevA.93.060302",
      },
    ],
  },

  // ── Sweeps ─────────────────────────────────────────────────────────

  parameter_sweep: {
    term: "Parameter Sweep",
    shortDefinition: "Systematic variation of experimental parameters",
    deepDefinition:
      "A parameter sweep systematically varies one or more experimental parameters (e.g., pulse amplitude, frequency, delay) across a defined grid while recording a figure of merit at each point. Sweeps are the primary tool for calibration, characterization, and landscape exploration. Multi-dimensional sweeps grow exponentially in cost, motivating adaptive and Bayesian optimization strategies.",
    relatedConcepts: ["cost_function", "rabi_oscillation", "ramsey_fringe"],
    labContext:
      `To execute an efficient multi-parameter scan:

1. **Grid Definition**: In your control software, strictly define the swept parameters (e.g., DAC amplitude vs. frequency), the absolute boundaries, and the specific observable (e.g., $P(|1\rangle)$).
2. **Spacing Logic**: Utilize linear arrays for simple responses, but heavily lean on logarithmic spacing for parameters spanning multiple orders of magnitude (like $T_1$ delays).
3. **Iterative Zooming**: Never start with a $200\times 200$ high-resolution grid. Run a rapid $20\times 20$ coarse scan to roughly identify the region of interest, then violently narrow the boundaries and increase the density.
4. **Decorrelation**: Always program the sequencer to evaluate the coordinates in a totally random order, ensuring low-frequency thermal drifts are evenly distributed as white noise across the entire dataset.`,
    keyEquations: [
      `\\text{Grid points: } N = \\prod \\frac{\\text{stop}_i - \\text{start}_i}{\\text{step}_i} \\quad \\text{(each dimension } i \\text{)}`,
      `\\text{Total shots: } N_{total} = N_{points} \\times \\text{shots\\_per\\_point}`,
      `\\text{Measurement time: } T = N_{total} \\times (\\text{circuit\\_time} + \\text{overhead})`,
    ],
    typicalValues:
      `Calibration relies entirely on sweeping parameters across wide landscapes. A typical 1D optimization sweep evaluates **50 to 500 discrete points**, while a comprehensive 2D sweep requires a massive grid spanning $50\times 50$ to $200\times 200$ pixels. At 500 to 5000 shots per coordinate, a 1D sweep typically resolves in roughly 1 minute, whereas a dense 2D sweep can easily lock up the hardware for over an hour.`,
    commonPitfalls:
      `Choosing the wrong sweep resolution is a ubiquitous failure mode. **Sweeping too coarsely** guarantees you will entirely step over ultra-narrow quantum features, such as sharp avoided crossings or localized TLS resonances. Conversely, **sweeping too finely** across massive flat plateaus wastes hours of expensive cryostat time. More critically, slow environmental drift during a 2-hour 2D sweep ensures that data recorded at the beginning is fundamentally inconsistent with data at the end. You must combat this by aggressively randomizing the sweep order or injecting periodic, drift-tracking reference pulses.`,
    references: [
      {
        label:
          "Kelly et al., 'Optimal quantum control using randomized benchmarking', PRL 112, 240504 (2014)",
        url: "https://doi.org/10.1103/PhysRevLett.112.240504",
      },
      {
        label:
          "Wittler et al., 'Integrated tool set for control, calibration, and characterization of quantum devices', PRA 104, 032612 (2021)",
        url: "https://doi.org/10.1103/PhysRevA.104.032612",
      },
    ],
  },
  cost_function: {
    term: "Cost Function",
    shortDefinition: "Scalar metric being optimized in a sweep",
    deepDefinition:
      "A cost function maps experimental outcomes to a single scalar value that an optimizer seeks to minimize (or maximize). Common examples: gate infidelity (1 − F), leakage population, or residual ZZ coupling strength. The choice of cost function and its noise properties determine which optimization algorithm (Nelder-Mead, COBYLA, Bayesian) is most effective.",
    relatedConcepts: ["parameter_sweep", "fidelity", "leakage"],
    labContext:
      `To engineer an unbreakable automated optimization loop:

* **Metric Alignment**: Ensure the cost function mathematically mirrors your actual physical goal. For single-qubit gates, the objective must be the strict $\varepsilon$ extracted from RB. For measurement, it must be $(1 - \text{Assignment Fidelity})$.
* **Noise Suppression**: Actively smooth the cost function landscape. If the topology is jagged due to finite sampling, standard gradient-descent will instantly fail; you must pivot to gradient-free methods like COBYLA or advanced Bayesian optimization.
* **Sanity Checks**: Never blindly trust the optimizer's final report. Always execute an entirely independent, deep algorithmic benchmark to physically verify that minimizing the artificial cost function actually improved the real-world quantum performance.`,
    keyEquations: [
      `\\text{Gate infidelity: } C = 1 - F_{RB}`,
      `\\text{Leakage cost: } C = L_1 \\quad \\text{(leakage per gate)}`,
      `\\text{Composite: } C = w_1(1-F) + w_2 L_1 + w_3 |ZZ| \\quad \\text{(weighted sum)}`,
    ],
    typicalValues:
      `Automated calibration algorithms chase highly specific numeric targets. An acceptable cost function minimum for single-qubit gate infidelity is strictly **$< 10^{-3}$**, while two-qubit gates aim for $< 10^{-2}$. The inherent statistical noise floor of the cost evaluation is strictly bounded by $1/\sqrt{N_{\text{shots}}}$. To navigate this noisy terrain, optimization loops typically require 20 to 200 physical iterations, heavily relying on resilient algorithms like Nelder-Mead, CMA-ES, or Gaussian Process-based Bayesian optimizers.`,
    commonPitfalls:
      `The most dangerous aspect of automated tune-up is a **poorly designed cost function**. If your mathematical objective relies purely on standard $|0\rangle$/$|1\rangle$ benchmarking without explicitly penalizing leakage, the optimizer will 'succeed' by violently driving the qubit into the $|2\rangle$ state, declaring a false victory. Always forcefully append a weighted leakage penalty term. Furthermore, feeding an optimizer highly stochastic, low-shot data causes it to catastrophically overshoot local minima. It is far better to run fewer iterations with massive shot counts than to let an optimizer wander blindly through shot noise.`,
    references: [
      {
        label:
          "Kelly et al., 'Optimal quantum control using randomized benchmarking', PRL 112, 240504 (2014)",
        url: "https://doi.org/10.1103/PhysRevLett.112.240504",
      },
      {
        label:
          "Werninghaus et al., 'Leakage reduction in fast superconducting qubit gates via optimal control', npj Quantum Inf 7, 14 (2021)",
        url: "https://doi.org/10.1038/s41534-020-00346-2",
      },
    ],
  },

  // ── QubiC Architecture ──────────────────────────────────────────────

  qubic_controller: {
    term: "QubiC Controller",
    shortDefinition: "RFSoC-based distributed processor architecture for quantum control",
    deepDefinition:
      "The QubiC controller is a distributed quantum control processor built on Xilinx RFSoC FPGAs. Each QubiC board hosts multiple independent processor cores, each executing a 128-bit instruction set at a 500 MHz clock rate. The architecture integrates high-speed DACs and ADCs directly on-chip, enabling tight feedback loops between qubit control and measurement. Multiple boards synchronize via a shared clock distribution network, scaling the system to hundreds of qubits while maintaining nanosecond-level timing coherence across all channels.",
    relatedConcepts: ["qubic_isa", "register_file", "pulse_interface"],
    labContext:
      `The QubiC controller sits at the heart of the experimental control stack:

1. **Board Configuration**: Each RFSoC board provides multiple DAC and ADC channels. Map each channel to a specific qubit drive, readout resonator, or flux bias line during the initial hardware setup.
2. **Core Assignment**: Assign one processor core per qubit (or per coupled pair). Each core independently executes its own instruction sequence, enabling parallel qubit operations without software arbitration.
3. **Clock Distribution**: The 500 MHz master clock is distributed via a low-jitter clock tree. Verify clock phase alignment across boards using a loopback calibration routine — channel-to-channel skew must be held below 50 ps.
4. **Firmware Updates**: QubiC firmware is loaded via JTAG or network. Always verify the firmware version hash matches across all boards before launching an experiment to avoid subtle timing inconsistencies.`,
    keyEquations: [
      `t_{\\text{tick}} = \\frac{1}{f_{\\text{clk}}} = \\frac{1}{500\\,\\text{MHz}} = 2\\,\\text{ns}`,
      `N_{\\text{channels}} = N_{\\text{boards}} \\times n_{\\text{DAC/board}} \\quad \\text{(total analog output channels)}`,
      `t_{\\text{latency}} = N_{\\text{pipeline}} \\times t_{\\text{tick}} \\quad \\text{(instruction-to-output latency)}`,
    ],
    typicalValues:
      `A single QubiC RFSoC board typically provides **8 to 16 DAC channels** (14-bit, up to 6.4 GSPS) and **8 to 16 ADC channels** (12-bit, up to 4 GSPS). Each processor core executes at **500 MHz** with a 128-bit instruction width, yielding a raw throughput of 8 GB/s per core. The instruction-to-analog-output pipeline latency is approximately **100 to 200 ns** (50 to 100 clock cycles). A typical multi-qubit experiment deploys 4 to 16 boards, synchronized to within **±200 ps** of jitter.`,
    commonPitfalls:
      `The most insidious failure mode is **clock synchronization drift** between boards. Even 500 ps of relative skew will destroy the fidelity of multi-qubit gates that rely on coordinated timing. Always run a clock alignment check before critical experiments. Additionally, firmware version mismatches between boards can introduce subtle timing offsets that are nearly impossible to diagnose from the quantum data alone — enforce strict version pinning. Finally, thermal throttling on heavily loaded RFSoC boards can cause intermittent clock instabilities; ensure adequate cooling and monitor FPGA junction temperatures.`,
    references: [
      {
        label:
          "Xu et al., 'QubiC: An open-source FPGA-based control and measurement system for superconducting quantum information processors', IEEE Trans. Quantum Eng. (2021)",
        url: "https://doi.org/10.1109/TQE.2021.3116540",
      },
      {
        label:
          "Xu et al., 'QubiC 2.0: An extensible open-source qubit controller', IEEE Trans. Quantum Eng. (2023)",
        url: "https://doi.org/10.1109/TQE.2023.3311874",
      },
    ],
  },
  qubic_isa: {
    term: "QubiC ISA",
    shortDefinition: "128-bit instruction set architecture for quantum control processors",
    deepDefinition:
      "The QubiC Instruction Set Architecture (ISA) defines a 128-bit instruction format divided into two logical spaces: pulse-space instructions that drive waveform generation (specifying envelope address, amplitude, phase, frequency, and duration), and control-space instructions that perform classical computation (ALU operations, conditional jumps, register manipulation, and timing control). This dual-space design allows a single processor core to seamlessly interleave quantum pulse generation with real-time classical decision-making, enabling mid-circuit measurement feedback within a single instruction stream.",
    relatedConcepts: ["instruction_memory", "qubic_controller"],
    labContext:
      `Understanding the ISA is essential for writing efficient quantum programs:

1. **Pulse-Space Instructions**: These encode the full parameterization of a pulse — envelope memory address, amplitude scaling, NCO phase, NCO frequency, and duration in QCLK ticks. A single 128-bit instruction can launch a fully parameterized pulse in one clock cycle.
2. **Control-Space Instructions**: These include ALU operations (ADD, SUB, MUL, AND, OR, XOR), register loads (immediate and memory), conditional and unconditional jumps, and the critical INC_QCLK instruction that advances the quantum timing reference.
3. **Instruction Pipelining**: Instructions are fetched, decoded, and executed in a multi-stage pipeline. Be aware of pipeline hazards — a register written by an ALU instruction may not be available for one or two additional cycles.
4. **Assembly vs. Compiler**: While you can write raw QubiC assembly for maximum control, most users work through the cudaq::pulse compiler within CUDA-Q, which handles scheduling and register allocation automatically.`,
    keyEquations: [
      `\\text{Instruction width} = 128\\,\\text{bits} = 16\\,\\text{bytes}`,
      `\\text{Opcode field:}\\;\\text{bits}[127:120]\\;(8\\,\\text{bits} \\to 256\\,\\text{opcodes})`,
      `\\text{Pulse params:}\\;\\text{amp}[15:0],\\;\\text{phase}[15:0],\\;\\text{freq}[31:0],\\;\\text{dur}[15:0]`,
    ],
    typicalValues:
      `The ISA supports up to **256 distinct opcodes** encoded in the upper 8 bits. Pulse amplitude is specified as a 16-bit unsigned value (0 to 65535 DAC units), phase as a 16-bit fixed-point value representing $0$ to $2\\pi$ with a resolution of $2\\pi/2^{16} \\approx 96\\,\\mu\\text{rad}$, and frequency as a 32-bit NCO tuning word yielding sub-Hz resolution. Pulse durations range from **2 ns** (1 tick) to **131 $\\mu$s** (65536 ticks) per instruction, though longer pulses can be constructed by chaining instructions.`,
    commonPitfalls:
      `The most common mistake is **ignoring pipeline latency** when writing hand-optimized assembly. A conditional jump based on a register that was just written may read a stale value if you do not insert a NOP or reorder instructions. Similarly, confusing pulse-space and control-space instruction encoding leads to cryptic hardware faults — the opcode prefix bits determine the execution unit, and mixing them up will route your pulse data through the ALU or vice versa. Finally, exceeding the instruction memory depth (64K instructions) without implementing program segmentation will silently wrap the program counter.`,
    references: [
      {
        label:
          "Xu et al., 'QubiC 2.0: An extensible open-source qubit controller', IEEE Trans. Quantum Eng. (2023)",
        url: "https://doi.org/10.1109/TQE.2023.3311874",
      },
      {
        label:
          "LBNL QubiC documentation — Instruction Set Reference",
        url: "https://gitlab.com/LBL-QubiC/QubiC/-/wikis/home",
      },
    ],
  },
  register_file: {
    term: "Register File",
    shortDefinition: "16 × 32-bit general-purpose registers for real-time classical computation",
    deepDefinition:
      "The QubiC register file consists of 16 general-purpose 32-bit registers (r0 through r15) accessible by every processor core. These registers serve as loop counters for repeated pulse sequences, hold calibration constants (such as amplitude scaling factors or frequency offsets), accumulate phase values for virtual-Z gates, and store mid-circuit measurement results returned by the feedback processor. The register file operates at the full 500 MHz clock rate with single-cycle read and write access, enabling tight real-time control loops.",
    relatedConcepts: ["qubic_isa", "qubic_controller"],
    labContext:
      `The register file is your primary tool for real-time classical logic:

* **Loop Counters (r0–r3)**: By convention, lower registers are used for loop iteration. A typical shot-averaging loop loads the shot count into r0 and decrements it with a conditional jump, avoiding the overhead of re-uploading the entire program.
* **Calibration Constants (r4–r7)**: Pre-load amplitude correction factors, frequency offsets, or predistortion coefficients before the experiment starts. The compiler can emit LOAD_IMM instructions to initialize these during the preamble.
* **Phase Accumulators (r8–r11)**: Virtual-Z gates are implemented by accumulating phase offsets in a register and adding them to the NCO phase field of subsequent pulse instructions. This is exact, instantaneous, and costs zero wall-clock time.
* **Measurement Results (r12–r15)**: The feedback processor writes digitized measurement outcomes into designated registers. Conditional branching on these values enables real-time feed-forward for error correction or adaptive protocols.`,
    keyEquations: [
      `\\text{Register width} = 32\\,\\text{bits} \\quad (\\text{range: } 0 \\text{ to } 2^{32}-1 \\text{ unsigned, or } \\pm 2^{31} \\text{ signed})`,
      `\\theta_{\\text{VZ}} = \\sum_{k} \\Delta\\phi_k \\mod 2\\pi \\quad \\text{(accumulated virtual-Z phase in register)}`,
      `\\text{Access latency} = 1\\,\\text{cycle} = 2\\,\\text{ns}`,
    ],
    typicalValues:
      `The register file provides **16 registers × 32 bits** with **single-cycle** (2 ns) read/write access. In practice, shot-averaging loops use counts of 500 to 10,000 stored in a loop counter register. Phase accumulator registers hold values in the range $[0, 2^{16})$ representing $[0, 2\\pi)$ with $\\approx 96\\,\\mu$rad resolution. Measurement result registers receive binary classification outcomes (0 or 1) or raw integrated I/Q values (16-bit signed) depending on the feedback processor configuration.`,
    commonPitfalls:
      `A subtle but devastating mistake is **clobbering a register** that is still in use by another part of your program. Because QubiC assembly has no register allocation enforcement, writing a calibration constant into a register that a concurrent loop is using as its counter will cause the experiment to either hang or produce silently wrong results. Establish and strictly enforce a register allocation convention for your team. Additionally, the registers are **not preserved across program uploads** — always include explicit initialization in the program preamble rather than relying on residual values from a previous run.`,
    references: [
      {
        label:
          "Xu et al., 'QubiC: An open-source FPGA-based control and measurement system', IEEE Trans. Quantum Eng. (2021)",
        url: "https://doi.org/10.1109/TQE.2021.3116540",
      },
      {
        label:
          "Patterson & Hennessy, 'Computer Organization and Design', Morgan Kaufmann — Chapter 2: Register Files",
      },
    ],
  },
  qclk: {
    term: "Quantum Clock (QCLK)",
    shortDefinition: "Timing reference for pulse scheduling at 500 MHz (2 ns per tick)",
    deepDefinition:
      "The Quantum Clock (QCLK) is a logical timing counter that serves as the absolute time reference for all pulse scheduling within a QubiC processor core. Each QCLK tick corresponds to exactly 2 ns (one period of the 500 MHz master clock). Pulse instructions specify their start time relative to the current QCLK value, and the INC_QCLK instruction explicitly advances the clock by a programmable number of ticks. This explicit timing model gives the programmer deterministic, cycle-accurate control over pulse placement — critical for maintaining the sub-nanosecond timing precision required by multi-qubit entangling gates.",
    relatedConcepts: ["qubic_isa", "pulse_interface"],
    labContext:
      `QCLK management is the foundation of pulse timing:

1. **Explicit Advancement**: Unlike conventional processors where time passes implicitly, QCLK advances only when you execute an INC_QCLK instruction. This means you can insert arbitrary classical computation between pulses without disturbing the quantum timing.
2. **Scheduling Pulses**: A pulse instruction launches at the current QCLK value. To insert a 100 ns gap between two pulses, issue \`INC_QCLK 50\` (50 ticks × 2 ns = 100 ns) between them.
3. **Timing Verification**: Use the QubiC oscilloscope mode to capture the analog output and verify that pulse edges land at the expected QCLK-referenced times. Discrepancies indicate pipeline latency miscalibration.
4. **Multi-Core Alignment**: Each core maintains its own QCLK counter. Use SYNC barriers to realign QCLK values across cores before executing multi-qubit operations that require simultaneous pulses.`,
    keyEquations: [
      `t_{\\text{physical}} = N_{\\text{ticks}} \\times 2\\,\\text{ns}`,
      `N_{\\text{ticks}} = \\lceil t_{\\text{desired}} / 2\\,\\text{ns} \\rceil \\quad \\text{(ceiling to nearest tick)}`,
      `f_{\\text{QCLK}} = 500\\,\\text{MHz} = \\frac{1}{2\\,\\text{ns}}`,
    ],
    typicalValues:
      `The QCLK counter is a **32-bit unsigned integer**, providing a maximum unrolled timeline of $2^{32} \\times 2\\,\\text{ns} \\approx 8.6\\,\\text{seconds}$ before wrapping — far exceeding any single experimental sequence. Typical pulse durations consume 10 to 200 ticks (20 to 400 ns). Inter-pulse delays range from 0 ticks (back-to-back pulses) to $10^5$ ticks (200 $\\mu$s) for $T_1$ or $T_2$ measurement delays. The timing resolution is exactly **2 ns**, which is more than sufficient for superconducting qubit operations where gate durations are $\\geq 20$ ns.`,
    commonPitfalls:
      `The most frequent mistake is **forgetting to advance QCLK** between pulse instructions, causing two pulses to fire simultaneously on the same channel and produce a corrupted output waveform. Equally dangerous is advancing QCLK by the wrong amount — even a single extra tick (2 ns) will shift all subsequent pulses, destroying the calibrated timing of echo sequences and two-qubit gates. Always double-check your INC_QCLK values against the intended physical delays, and verify timing on an oscilloscope before committing to data runs. Additionally, note that QCLK wraps at $2^{32}$; while rare, extremely long delay sequences (e.g., $T_1$ > 4 seconds) may trigger a wrap.`,
    references: [
      {
        label:
          "Xu et al., 'QubiC 2.0: An extensible open-source qubit controller', IEEE Trans. Quantum Eng. (2023)",
        url: "https://doi.org/10.1109/TQE.2023.3311874",
      },
      {
        label:
          "LBNL QubiC documentation — Timing Model and QCLK",
        url: "https://gitlab.com/LBL-QubiC/QubiC/-/wikis/home",
      },
    ],
  },
  pulse_interface: {
    term: "Pulse Interface",
    shortDefinition: "Converts instruction data into analog waveforms on DAC channels",
    deepDefinition:
      "The Pulse Interface is the hardware subsystem that bridges the digital instruction pipeline and the analog DAC output. When a pulse-space instruction executes, the Pulse Interface fetches the specified envelope from Envelope Memory, applies real-time amplitude scaling and phase/frequency modulation via a numerically controlled oscillator (NCO), and streams the resulting I/Q sample pairs to the DAC at the sampling rate. This architecture allows a single compact instruction to generate a fully parameterized microwave pulse without requiring sample-by-sample waveform uploads.",
    relatedConcepts: ["qubic_controller", "envelope_memory"],
    labContext:
      `The Pulse Interface is where your abstract pulse parameters become physical microwave signals:

1. **Envelope Selection**: Each pulse instruction references an envelope address in BRAM. Pre-load your Gaussian, DRAG, flat-top, or custom envelopes before the experiment. The same envelope can be reused across many pulses with different amplitude/phase parameters.
2. **NCO Configuration**: The on-chip NCO generates the carrier tone. Set the NCO frequency to the qubit transition frequency (typically 4–6 GHz intermediate frequency after mixing). Phase coherence between pulses is maintained by the NCO's continuous accumulator.
3. **Amplitude Scaling**: The 16-bit amplitude field in the instruction multiplies the envelope samples in real time. This enables pulse-level amplitude sweeps without re-uploading envelopes.
4. **I/Q Modulation**: The Pulse Interface produces both I and Q components for single-sideband mixing. Verify I/Q balance by measuring carrier leakage and image rejection on a spectrum analyzer.`,
    keyEquations: [
      `s(t) = A \\cdot E(t) \\cdot \\cos(2\\pi f_{\\text{NCO}} t + \\phi) \\quad \\text{(I channel)}`,
      `\\hat{s}(t) = A \\cdot E(t) \\cdot \\sin(2\\pi f_{\\text{NCO}} t + \\phi) \\quad \\text{(Q channel)}`,
      `f_{\\text{NCO}} = \\frac{\\text{FTW}}{2^{32}} \\times f_{\\text{clk}} \\quad \\text{(frequency tuning word to Hz)}`,
    ],
    typicalValues:
      `The DACs operate at up to **6.4 GSPS** with 14-bit resolution, supporting output frequencies from DC to **3.2 GHz** (first Nyquist zone). NCO frequency resolution is $f_{\\text{clk}}/2^{32} \\approx 0.12\\,\\text{Hz}$ for a 500 MHz clock. Amplitude resolution is **16 bits** (1 part in 65536). Typical pulse bandwidths range from 5 to 200 MHz, and the envelope-to-output latency through the Pulse Interface is **40 to 80 ns** (20 to 40 clock cycles). Carrier leakage after I/Q calibration should be suppressed to below **−40 dBc**.`,
    commonPitfalls:
      `**I/Q imbalance** is the most persistent headache. Even a 1% amplitude mismatch or 1° phase error between I and Q paths will produce a spurious image tone that can drive unwanted transitions on neighboring qubits. Calibrate I/Q balance at every operating frequency, and recalibrate after any thermal cycle. Another common failure is **NCO phase discontinuity**: if you reset the NCO between pulses instead of letting it free-run, you lose the ability to perform frame tracking and virtual-Z gates. Always operate the NCO in continuous phase mode. Finally, be aware that the DAC output spectrum contains aliases; ensure your analog filter chain provides adequate suppression (>50 dB) of out-of-band images.`,
    references: [
      {
        label:
          "Xu et al., 'QubiC: An open-source FPGA-based control and measurement system', IEEE Trans. Quantum Eng. (2021)",
        url: "https://doi.org/10.1109/TQE.2021.3116540",
      },
      {
        label:
          "Krantz et al., 'A quantum engineer's guide to superconducting qubits', Appl. Phys. Rev. 6, 021318 (2019)",
        url: "https://doi.org/10.1063/1.5089550",
      },
    ],
  },
  fproc: {
    term: "Feedback Processor (FPROC)",
    shortDefinition: "Processes mid-circuit measurement results for real-time conditional logic",
    deepDefinition:
      "The Feedback Processor (FPROC) is the real-time measurement processing subsystem within the QubiC architecture. When a readout pulse is sent to a qubit's resonator, the return signal is digitized by the ADC and routed to FPROC, which performs matched filtering (weighted integration of the I/Q signal), thresholding or linear discrimination, and classification into a binary qubit state. The classified result is written back into the processor core's register file within a deterministic latency window, enabling conditional branching on measurement outcomes for mid-circuit feedback, real-time error correction, and adaptive quantum protocols.",
    relatedConcepts: ["qubic_isa", "register_file"],
    labContext:
      `FPROC is what enables the quantum-classical feedback loop:

1. **Matched Filter Configuration**: Upload optimal integration weights (derived from $|0\\rangle$ and $|1\\rangle$ calibration traces) to FPROC before the experiment. The weights define how the raw ADC time series is projected onto the measurement axis.
2. **Discrimination Threshold**: Set the decision boundary from a separate calibration experiment where you prepare known $|0\\rangle$ and $|1\\rangle$ states and histogram the integrated values. The optimal threshold minimizes the total classification error.
3. **Feedback Latency Budget**: The round-trip from readout pulse launch to classified result in the register file is typically 200–600 ns. Your conditional gate sequence must account for this dead time.
4. **Multi-Qubit Decoding**: For correlated readout (e.g., repetition code syndrome extraction), FPROC can be configured to compute parity checks across multiple measurement results before writing back a single correction flag.`,
    keyEquations: [
      `I_{\\text{int}} = \\sum_{k=0}^{N-1} w_k \\cdot s[k] \\quad \\text{(weighted integration, } w_k = \\text{optimal filter)}`,
      `\\hat{q} = \\begin{cases} 0 & \\text{if } I_{\\text{int}} < \\theta \\\\ 1 & \\text{if } I_{\\text{int}} \\geq \\theta \\end{cases} \\quad \\text{(threshold classification)}`,
      `t_{\\text{feedback}} = t_{\\text{readout}} + t_{\\text{ADC}} + t_{\\text{FPROC}} + t_{\\text{writeback}}`,
    ],
    typicalValues:
      `ADCs sample at up to **4 GSPS** with 12-bit resolution. The matched filter integration window is typically **0.5 to 2 $\\mu$s**, matching the readout resonator ring-up time. FPROC classification latency is **80 to 200 ns** from the last ADC sample to the register write. The total feedback loop latency (measurement pulse start to conditional gate start) is **300 to 800 ns** depending on readout duration and pipeline depth. State-of-the-art single-shot readout fidelity with FPROC is **97% to 99.5%**, limited primarily by $T_1$ decay during the measurement window.`,
    commonPitfalls:
      `The most dangerous failure is using **stale integration weights** after the qubit frequency has drifted. Even a 1 MHz shift changes the optimal discrimination axis, silently degrading readout fidelity by several percent. Recalibrate weights after every qubit frequency retune. Additionally, the feedback latency is not infinitely compressible — attempting to shorten the readout pulse below the resonator's ring-up time destroys signal-to-noise ratio faster than it saves time. Finally, in multi-qubit systems, readout crosstalk can cause FPROC to misclassify one qubit based on another qubit's state. Always characterize the assignment fidelity matrix and apply classical correction if needed.`,
    references: [
      {
        label:
          "Xu et al., 'QubiC 2.0: An extensible open-source qubit controller', IEEE Trans. Quantum Eng. (2023)",
        url: "https://doi.org/10.1109/TQE.2023.3311874",
      },
      {
        label:
          "Ryan-Anderson et al., 'Realization of real-time fault-tolerant quantum error correction', Phys. Rev. X 11, 041058 (2021)",
        url: "https://doi.org/10.1103/PhysRevX.11.041058",
      },
    ],
  },
  sync_barrier: {
    term: "Sync Barrier",
    shortDefinition: "Multi-core synchronization primitive for coordinated qubit operations",
    deepDefinition:
      "A Sync Barrier is a hardware synchronization mechanism in the QubiC multi-core architecture. When a processor core executes a SYNC instruction, it stalls its instruction pipeline and waits until all other active cores in the synchronization group have also reached a SYNC instruction. Only when every core is stalled at the barrier does execution resume simultaneously across all cores. This ensures that the QCLK counters are realigned and subsequent pulse instructions fire at precisely the same physical time — a strict requirement for multi-qubit entangling gates where control pulses on different qubits must overlap within sub-nanosecond tolerance.",
    relatedConcepts: ["qubic_controller", "qubic_isa"],
    labContext:
      `Sync barriers are critical whenever multiple cores must act in concert:

* **Before Two-Qubit Gates**: Always insert a SYNC barrier immediately before a cross-resonance, iSWAP, or CZ gate sequence. Without it, drift between cores' QCLK counters (accumulated from differing instruction counts) will misalign the simultaneous drive pulses.
* **After Measurement + Feedback**: If one core performs a measurement and another core needs to act on the result, a SYNC barrier ensures the result is available before the dependent core proceeds.
* **Synchronization Groups**: The SYNC instruction can specify a bitmask of cores that participate. Cores outside the group continue executing without stalling — use this to avoid unnecessarily blocking idle qubits.
* **Barrier Overhead**: A SYNC stalls all participating cores until the slowest one arrives. Minimize pre-barrier instruction count imbalance by padding shorter sequences with NOPs or restructuring the schedule.`,
    keyEquations: [
      `t_{\\text{sync}} = \\max_i(t_{\\text{arrival},i}) \\quad \\text{(barrier completes when the last core arrives)}`,
      `t_{\\text{overhead}} = t_{\\text{sync}} - t_{\\text{arrival,fastest}} \\quad \\text{(wasted cycles on fastest core)}`,
      `\\Delta t_{\\text{post-sync}} < 1\\,\\text{tick} = 2\\,\\text{ns} \\quad \\text{(alignment guarantee after barrier)}`,
    ],
    typicalValues:
      `A SYNC instruction typically adds **2 to 100 ns** of overhead depending on the imbalance between core arrival times. In well-optimized programs where cores execute similar instruction counts, the overhead is negligible (2–4 ns). For a 20-qubit system with 20 cores, the maximum synchronization skew after a barrier is guaranteed to be **< 2 ns** (one QCLK tick). In a typical quantum error correction cycle, 3 to 10 SYNC barriers are executed per syndrome extraction round, contributing a total overhead of roughly **20 to 200 ns** per round.`,
    commonPitfalls:
      `The deadliest bug is a **missing SYNC barrier** before a multi-qubit gate. The resulting timing misalignment may be small enough that the gate still partially works, but fidelity silently degrades by 5–20%, and the source is extremely difficult to diagnose from quantum tomography data alone. Conversely, inserting **excessive SYNC barriers** (e.g., before every single-qubit gate) serializes the entire program and destroys throughput. Another subtle issue: if one core in the synchronization group encounters an error and halts, all other cores will stall at the barrier forever. Implement a hardware watchdog timeout (typically 10 ms) to break deadlocked barriers and flag the fault.`,
    references: [
      {
        label:
          "Xu et al., 'QubiC 2.0: An extensible open-source qubit controller', IEEE Trans. Quantum Eng. (2023)",
        url: "https://doi.org/10.1109/TQE.2023.3311874",
      },
      {
        label:
          "Fu et al., 'An experimental microarchitecture for a superconducting quantum processor', MICRO-50 (2017)",
        url: "https://doi.org/10.1145/3123939.3123952",
      },
    ],
  },
  envelope_memory: {
    term: "Envelope Memory",
    shortDefinition: "BRAM storage for pre-computed pulse envelope waveforms",
    deepDefinition:
      "Envelope Memory is a block RAM (BRAM) subsystem within each QubiC processor core that stores pre-computed waveform envelope shapes for both I (in-phase) and Q (quadrature) channels. Each envelope defines the time-domain amplitude profile of a pulse — Gaussian, DRAG, flat-top, cosine, or arbitrary shapes — as a sequence of samples. During pulse execution, the Pulse Interface reads envelope samples at the DAC rate and modulates them with the NCO carrier, amplitude scaling, and phase offset specified by the instruction. By storing commonly used envelopes in BRAM, the system avoids re-uploading waveform data for every pulse, dramatically reducing programming overhead.",
    relatedConcepts: ["pulse_interface", "qubic_controller"],
    labContext:
      `Envelope Memory management is a key part of experiment setup:

1. **Envelope Upload**: Before any experiment, upload your library of pulse shapes (Gaussian, DRAG, flat-top, etc.) to Envelope Memory via the host interface. Each envelope is a pair of I/Q arrays, typically 32 to 512 samples long.
2. **Address Assignment**: Each envelope occupies a contiguous block in BRAM, addressed by a 12-bit starting address. Maintain a map of envelope addresses to pulse types so your compiler can reference them correctly.
3. **Sample Rate Matching**: Envelope samples must be pre-computed at the DAC output rate (or a rational fraction of it). For a 2 GSPS DAC, a 100 ns Gaussian pulse requires 200 samples.
4. **Memory Budget**: With 4096 total sample slots, plan your envelope library carefully. A typical single-qubit gate set (X, Y, X/2, Y/2, and their DRAG variants) consumes 6 to 12 envelopes × 64 samples ≈ 384–768 slots, leaving ample room for readout and two-qubit gate envelopes.`,
    keyEquations: [
      `E_{\\text{Gauss}}[n] = \\exp\\!\\left(-\\frac{(n - n_0)^2}{2\\sigma^2}\\right) \\quad \\text{(Gaussian envelope)}`,
      `E_{\\text{DRAG}}^Q[n] = -\\frac{\\dot{E}_I[n]}{\\alpha} \\quad \\text{(DRAG correction on Q channel, } \\alpha = \\text{anharmonicity)}`,
      `N_{\\text{samples}} = t_{\\text{pulse}} \\times f_{\\text{DAC}} \\quad \\text{(samples per envelope)}`,
    ],
    typicalValues:
      `Envelope Memory provides **4096 sample slots** per channel (I and Q), each sample stored as a **16-bit signed integer**. Typical pulse envelopes range from **16 to 512 samples** (8 to 256 ns at 2 GSPS). A full gate calibration set for one qubit (6 envelopes × 64 samples) occupies about **384 slots** (9% of capacity). Gaussian sigma values of $\\sigma = t_{\\text{gate}}/4$ to $t_{\\text{gate}}/6$ are standard. DRAG derivative envelopes share the same sample count. The 12-bit address field supports **4096 addressable locations**, with wrap-around if the envelope extends past the end of BRAM.`,
    commonPitfalls:
      `**Envelope memory overflow** is silent and catastrophic — if an envelope extends past the 4096-slot boundary, it wraps around and reads garbage samples from address 0, producing wildly distorted pulses. Always validate that (start_address + envelope_length) ≤ 4096 before uploading. A second common error is **forgetting to re-upload envelopes** after a firmware reload or power cycle — BRAM contents are volatile and do not persist. Build an automatic envelope initialization routine into your experiment startup sequence. Finally, truncating a Gaussian envelope too aggressively (< 4σ total width) introduces spectral leakage that drives transitions on neighboring qubits.`,
    references: [
      {
        label:
          "Xu et al., 'QubiC: An open-source FPGA-based control and measurement system', IEEE Trans. Quantum Eng. (2021)",
        url: "https://doi.org/10.1109/TQE.2021.3116540",
      },
      {
        label:
          "Motzoi et al., 'Simple pulses for elimination of leakage in weakly nonlinear qubits', PRL 103, 110501 (2009)",
        url: "https://doi.org/10.1103/PhysRevLett.103.110501",
      },
    ],
  },
  instruction_memory: {
    term: "Instruction Memory",
    shortDefinition: "128-bit × 64K storage for QubiC program instructions",
    deepDefinition:
      "Instruction Memory is the primary program storage within each QubiC processor core, organized as a 128-bit-wide × 65536-entry deep BRAM array. The Program Counter (PC) indexes into this memory to fetch instructions sequentially. The memory holds both pulse-space and control-space instructions intermixed in program order. It supports linear sequencing, unconditional jumps, conditional branches (based on register comparisons or measurement outcomes), and loop constructs. The entire program for a single qubit's control sequence — including calibration preambles, gate sequences, measurement, and feedback logic — must fit within this 64K instruction budget.",
    relatedConcepts: ["qubic_isa", "register_file"],
    labContext:
      `Managing Instruction Memory effectively is essential for complex experiments:

1. **Program Upload**: The host interface writes the compiled binary program into Instruction Memory before execution. Upload time is typically 1–10 ms for a full 64K program, dominated by the PCIe or Ethernet transfer.
2. **Program Size Estimation**: A simple Ramsey sequence might use 20–50 instructions. A full randomized benchmarking sequence with 1000 Clifford gates expands to 3,000–10,000 instructions. A real-time error correction cycle can consume 500–2,000 instructions per syndrome round.
3. **Loop Optimization**: Rather than unrolling repeated pulse sequences, use the ISA's loop instructions (LOAD counter, conditional JUMP) to reuse the same instruction block, reducing memory footprint by 10–100×.
4. **Segmented Programs**: For experiments exceeding 64K instructions, implement program segmentation: pause the core, upload the next segment, and resume. This adds latency but removes the memory ceiling.`,
    keyEquations: [
      `\\text{Memory depth} = 2^{16} = 65536\\,\\text{instructions}`,
      `\\text{Memory size} = 65536 \\times 128\\,\\text{bits} = 1\\,\\text{MiB}`,
      `\\text{PC range: } 0 \\leq \\text{PC} < 65536 \\quad \\text{(16-bit program counter)}`,
    ],
    typicalValues:
      `Instruction Memory holds **65,536 instructions** of **128 bits** each, totaling **1 MiB** of program storage per core. Typical program sizes range from **50 instructions** (simple characterization pulse) to **30,000 instructions** (deep randomized benchmarking or error correction sequences). The PC advances by 1 each clock cycle (2 ns), so a 1000-instruction straight-line program executes in **2 $\\mu$s**. Conditional branch resolution takes **1 extra cycle** (2 ns penalty for taken branches due to pipeline flush). Upload bandwidth from the host is approximately **100 MB/s**, filling the entire memory in about **10 ms**.`,
    commonPitfalls:
      `**Program counter overflow** is the most dangerous silent failure: if a jump target is miscalculated or a loop fails to terminate, the PC wraps from 65535 to 0 and re-executes the program preamble, producing nonsensical experimental results. Always include a HALT instruction at the end of your program as a safety net. Another common issue is **instruction cache coherency** — if you modify Instruction Memory while a core is running (e.g., during a hot-patch), the core may fetch a partially written instruction. Always halt the core before modifying its program. Finally, very long programs that approach the 64K limit should be profiled for instruction count to leave headroom for debug NOPs and safety halts.`,
    references: [
      {
        label:
          "Xu et al., 'QubiC 2.0: An extensible open-source qubit controller', IEEE Trans. Quantum Eng. (2023)",
        url: "https://doi.org/10.1109/TQE.2023.3311874",
      },
      {
        label:
          "Fu et al., 'An experimental microarchitecture for a superconducting quantum processor', MICRO-50 (2017)",
        url: "https://doi.org/10.1145/3123939.3123952",
      },
    ],
  },
  lut_bram: {
    term: "LUT BRAM",
    shortDefinition: "8 lookup tables × 256 entries for calibration data and nonlinear corrections",
    deepDefinition:
      "LUT BRAM (Lookup Table Block RAM) provides 8 independent lookup tables, each containing 256 entries, within every QubiC processor core. These tables store pre-computed calibration data such as nonlinear DAC correction curves, predistortion values that compensate for amplifier and mixer nonlinearities, phase-to-amplitude mapping for optimized pulse shaping, and arbitrary function evaluations that would be too expensive to compute in real time. During execution, an instruction can index into any LUT with an 8-bit address derived from a register value, retrieving the stored correction in a single clock cycle.",
    relatedConcepts: ["qubic_isa", "register_file"],
    labContext:
      `LUT BRAM is your secret weapon for real-time calibration corrections:

* **DAC Predistortion**: Upload a 256-entry correction curve that maps ideal amplitude values to predistorted DAC codes, compensating for the DAC's integral nonlinearity. This is especially important at high output amplitudes where DNL errors can reach 1–2 LSB.
* **Mixer Linearization**: Store I/Q imbalance correction factors as a function of NCO frequency or amplitude. The processor can look up the correction and apply it in real time, maintaining image rejection across a wide frequency range.
* **Phase Lookup**: For virtual-Z gate frame tracking in multi-qubit systems, store a table of accumulated phase corrections indexed by qubit state or gate index. This avoids the overhead of real-time trigonometric computation.
* **Custom Functions**: Any nonlinear mapping that can be discretized into 256 points (e.g., sinc correction for DAC sinc roll-off, or DRAG scaling vs. detuning) can be stored in a LUT for single-cycle evaluation.`,
    keyEquations: [
      `y = \\text{LUT}[i][x] \\quad \\text{where } i \\in [0,7], \\; x \\in [0,255]`,
      `V_{\\text{corrected}} = V_{\\text{ideal}} + \\text{LUT}_{\\text{predist}}[V_{\\text{ideal}} \\gg 8] \\quad \\text{(predistortion lookup)}`,
      `\\text{Total LUT capacity} = 8 \\times 256 \\times 32\\,\\text{bits} = 8\\,\\text{KiB}`,
    ],
    typicalValues:
      `Each LUT provides **256 entries × 32 bits** (4 bytes per entry), for a total of **8 KiB** across all 8 tables. Predistortion corrections typically span **±0.1% to ±2%** of full-scale DAC range. I/Q balance corrections are on the order of **±0.5 dB amplitude** and **±2° phase**. The lookup latency is exactly **1 clock cycle** (2 ns), making it suitable for inline correction during pulse generation. The 8-bit address space (256 entries) provides sufficient resolution for most calibration curves; finer interpolation can be achieved by combining LUT output with a linear interpolation in the ALU.`,
    commonPitfalls:
      `The primary risk is **using stale LUT data** after a system recalibration. If you update qubit frequencies or re-tune the analog chain but forget to re-upload the LUT correction tables, the predistortion will be actively wrong — applying corrections for the old operating point that make the new operating point worse. Build LUT uploads into your calibration automation pipeline so they are always refreshed together. Another subtle issue is **quantization error** from the 256-entry discretization: if your correction curve has sharp features, 256 points may not capture them faithfully. In such cases, use two LUTs — one for coarse correction and one for fine interpolation residuals. Finally, ensure your 8-bit index computation correctly maps the input range to [0, 255]; off-by-one errors at the boundaries produce edge glitches.`,
    references: [
      {
        label:
          "Xu et al., 'QubiC: An open-source FPGA-based control and measurement system', IEEE Trans. Quantum Eng. (2021)",
        url: "https://doi.org/10.1109/TQE.2021.3116540",
      },
      {
        label:
          "Raftery et al., 'Spurious-free dynamic range in control electronics for superconducting qubits', IEEE MTT (2017)",
      },
    ],
  },
  // ==========================================
  // Qblox-specific entries
  // ==========================================
  qblox_cluster: {
    term: "Qblox Cluster",
    shortDefinition: "A modular rack-mounted instrument comprising up to 20 QCM/QRM modules, each with 6 sequencers, for scalable qubit control and readout",
    deepDefinition:
      "The Qblox Cluster is a commercially available quantum control platform designed around a modular architecture. A single Cluster chassis hosts up to 20 modules (QCM for control, QRM for readout, with RF and baseband variants). Each module contains 6 independent sequencers that execute Q1ASM programs in lockstep with the real-time engine, enabling deterministic timing at nanosecond resolution. The Cluster provides a shared backplane trigger bus for cross-module synchronization and supports feedback-based protocols through acquisition-to-trigger routing.",
    relatedConcepts: ["q1asm", "qblox_sequencer", "nco", "trigger_network", "awg", "acquisition"],
    labContext:
      `The Qblox Cluster is the instrument driving your qubits. Think of it as a rack of specialized signal generators and digitizers:

* **QCM modules** generate microwave drive pulses for qubit control
* **QRM modules** both generate readout tones and digitize the returning signal
* Each sequencer runs its own Q1ASM program with independent NCO, gain, and waveform memory
* Synchronization between sequencers uses the backplane trigger bus and wait_sync barriers`,
    typicalValues:
      "Up to **120 sequencers** (20 modules × 6 each). Baseband: **1 GSPS**, 16-bit DAC. RF: **6 GSPS**, 16-bit DAC. NCO range: **±500 MHz**. Register file: **64 × 32-bit** registers per sequencer.",
    commonPitfalls:
      "Ensure all sequencers that need to synchronize include matching wait_sync barriers. Forgetting a sync point causes indefinite hangs. Also, the minimum RT interval is 4ns — shorter durations are clamped and may produce unexpected timing.",
    references: [
      { label: "Qblox Cluster documentation", url: "https://docs.qblox.com" },
    ],
  },
  q1asm: {
    term: "Q1ASM",
    shortDefinition: "The assembly language for Qblox Q1 sequencers, with a dual classical/real-time pipeline model",
    deepDefinition:
      "Q1ASM (Q1 Assembly) is the low-level instruction set executed by each Qblox sequencer. It features a dual-pipeline architecture: a classical core handles ALU operations, branching, and register manipulation, while the real-time engine handles timing-critical operations like waveform playback, parameter updates, and acquisitions. Instructions like play, wait, wait_sync, and acquire are dispatched to the RT engine with deterministic timing. The classical side supports 64 general-purpose 32-bit registers and conditional execution via set_cond/set_latch_en.",
    relatedConcepts: ["qblox_cluster", "qblox_sequencer", "nco", "awg", "acquisition"],
    labContext:
      `Q1ASM is what the sequencer actually executes. Key patterns:

* **play I, Q, duration** — play waveforms from memory through the AWG
* **wait duration** — advance the timeline without output
* **wait_sync duration** — synchronize with all other sequencers
* **acquire bin, idx, duration** — digitize the input signal
* **set_cond / set_latch_en / latch_rst** — conditional execution for feedback`,
    typicalValues:
      "Max instructions: **16384** (QCM) or **12288** (QRM). Min RT interval: **4ns**. Max wait immediate: **65532ns**. 64 registers, all 32-bit signed.",
    commonPitfalls:
      "RT instructions must have durations ≥ 4ns. The wait_trigger instruction blocks until an external trigger arrives or timeout expires. Conditional execution via set_cond only affects the next RT instruction.",
    references: [
      { label: "Q1ASM reference", url: "https://docs.qblox.com/en/main/cluster/q1_sequence_processor.html" },
    ],
  },
  qblox_sequencer: {
    term: "Qblox Sequencer",
    shortDefinition: "An independent execution unit within a Qblox module that runs its own Q1ASM program with dedicated NCO, AWG, and registers",
    deepDefinition:
      "Each Qblox module (QCM or QRM) contains 6 independent sequencers. Each sequencer has its own instruction memory, 64 registers, NCO (Numerically Controlled Oscillator), AWG gain/offset parameters, and waveform memory. Sequencers execute Q1ASM programs in parallel and can synchronize via the wait_sync barrier mechanism. For readout modules (QRM), sequencers also include an acquisition engine that digitizes input signals and stores results in acquisition bins.",
    relatedConcepts: ["qblox_cluster", "q1asm", "nco", "awg"],
    labContext:
      `Each qubit typically maps to one sequencer. The sequencer handles everything for that qubit: drive frequency (NCO), pulse amplitude (AWG gain), waveform shape (waveform memory), and timing (RT engine).`,
    typicalValues:
      "6 sequencers per module. 64 registers each. Up to 16384 waveform samples. Independent NCO per sequencer.",
    commonPitfalls:
      "Sequencers share the module's analog output — IQ modulation is done digitally per-sequencer but the resulting signals are summed at the DAC. Ensure sequencer programs don't produce overlapping output windows that cause saturation.",
    references: [],
  },
  nco: {
    term: "NCO (Numerically Controlled Oscillator)",
    shortDefinition: "A digital oscillator in each sequencer that provides carrier frequency and phase modulation for IQ signals",
    deepDefinition:
      "The NCO is a 32-bit phase accumulator that generates a digital sine/cosine carrier at a programmable frequency (±500 MHz range) with sub-Hz resolution. Each Q1ASM sequencer has its own NCO, controlled via set_freq (sets absolute frequency), set_ph_delta (accumulates relative phase), and reset_ph (zeros the phase accumulator). The NCO output is mixed with the AWG waveform to produce the final IQ signal, enabling virtual-Z gates, frame tracking, and detuned pulses.",
    relatedConcepts: ["qblox_sequencer", "q1asm", "awg"],
    labContext:
      `The NCO is how you set the qubit drive or readout frequency. set_freq programs the NCO frequency in steps (4.0 steps/Hz). set_ph_delta adds a phase offset for frame tracking, enabling virtual-Z gates with zero pulse cost.`,
    typicalValues:
      "Range: **±500 MHz**. Resolution: **0.25 Hz** (4.0 steps/Hz). Phase resolution: **~0.3 mdeg** (1e9/360 steps/deg).",
    commonPitfalls:
      "The NCO phase accumulates continuously — forgetting to reset_ph between experiments causes phase drift. Also, NCO frequency changes take effect on the next upd_param or play instruction.",
    references: [],
  },
  trigger_network: {
    term: "Trigger Network",
    shortDefinition: "The backplane bus that routes synchronization signals and acquisition feedback between Qblox modules and sequencers",
    deepDefinition:
      "The Qblox Cluster's backplane trigger bus provides hardware-level synchronization between all modules and sequencers. The wait_sync instruction causes a sequencer to stall until all participating sequencers reach the same barrier, then they all resume simultaneously. The wait_trigger instruction blocks until an external trigger signal arrives on the bus (or a timeout expires). For feedback protocols like active reset, acquisition results can route through the trigger network to conditionally control subsequent pulses via set_cond / set_latch_en.",
    relatedConcepts: ["qblox_cluster", "qblox_sequencer", "q1asm", "acquisition"],
    labContext:
      `The trigger network is essential for multi-qubit gate synchronization and feedback protocols. Without it, sequencers would drift apart in time. Use wait_sync at segment boundaries to keep all qubits aligned.`,
    typicalValues:
      "Trigger latency: < 5ns between modules. Up to 20 modules participate in sync barriers.",
    commonPitfalls:
      "If one sequencer misses a wait_sync, all others will hang indefinitely. Always ensure symmetric barrier placement across sequencer programs.",
    references: [],
  },
  awg: {
    term: "AWG (Arbitrary Waveform Generator)",
    shortDefinition: "The digital signal generation engine in each sequencer that produces shaped IQ pulses at up to 1 GSPS",
    deepDefinition:
      "The AWG in each Qblox sequencer reads waveform samples from the sequencer's waveform memory (up to 16384 samples), scales them by the programmed gain (set_awg_gain), and outputs them through the DAC. For baseband modules, the sample rate is 1 GSPS with 16-bit resolution. For RF modules, the digital upconversion chain runs at 6 GSPS. The AWG supports independent I and Q channels, enabling arbitrary pulse shapes including Gaussian, DRAG, flat-top, and custom envelopes.",
    relatedConcepts: ["qblox_sequencer", "q1asm", "nco"],
    labContext:
      `The AWG is what actually produces the pulse shapes. Upload your envelope (Gaussian, DRAG, etc.) to waveform memory, set the gain and NCO parameters, then issue a play instruction. The I/Q channels are independent — DRAG pulses use both.`,
    typicalValues:
      "Baseband: **1 GSPS**, 16-bit DAC. RF: **6 GSPS**, 16-bit DAC. Max waveform samples: **16384**. Gain range: **-32768 to +32767**.",
    commonPitfalls:
      "Waveform memory is per-sequencer, not shared. Ensure waveform indices in play instructions reference valid uploaded waveforms. Gain values that exceed the DAC range will clip.",
    references: [],
  },
  acquisition: {
    term: "Acquisition (Qblox)",
    shortDefinition: "The digitization and integration engine in QRM sequencers that captures qubit readout signals",
    deepDefinition:
      "QRM modules include an acquisition engine that digitizes the incoming readout signal (12-bit ADC) and integrates it against configurable weight functions. The acquire instruction triggers a measurement of specified duration, storing the result in one of up to 131072 acquisition bins. acquire_weighed applies weighted integration with user-defined weight functions. Acquisition results can feed back into the sequencer through the trigger/latch mechanism (set_latch_en / set_cond) for conditional feedback protocols like active reset.",
    relatedConcepts: ["qblox_cluster", "qblox_sequencer", "trigger_network", "q1asm"],
    labContext:
      `Acquisition is how you read out qubit states. The QRM sends a readout tone (via AWG), then the acquisition engine captures the returning signal and integrates it. Results are stored in bins for later retrieval.`,
    typicalValues:
      "ADC: **12-bit**, 1 GSPS. Max bins: **131072**. Integration time: typically **1-10 μs** for dispersive readout.",
    commonPitfalls:
      "Only QRM modules have acquisition capability — don't issue acquire on a QCM sequencer. Also, only one acquisition can be active per sequencer at a time.",
    references: [],
  },
};

export function getGlossaryEntry(term: string): GlossaryEntry | undefined {
  const key = term.toLowerCase().replace(/[^a-z0-9]/g, "_");
  return GLOSSARY[key];
}
