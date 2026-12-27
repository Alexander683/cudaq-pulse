"""Map optical Rabi excitation against laser amplitude and detuning."""

import cudaq_pulse as pulse


@pulse.kernel
def rydberg_rabi(atom, amplitude: float, detuning_hz: float):
    laser = get_drive_line(atom)
    shift_frequency(laser.tone, detuning_hz)
    drive(laser, square(250 * pulse.ns, amplitude))
