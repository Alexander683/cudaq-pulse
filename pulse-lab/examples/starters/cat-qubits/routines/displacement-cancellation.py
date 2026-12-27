"""Find the relative phase that returns the storage mode to vacuum."""

import cudaq_pulse as pulse


@pulse.kernel
def displacement_cancellation(storage, phase_rad: float):
    control = get_drive_line(storage)
    envelope = square(32 * pulse.ns, 0.35)
    drive(control, envelope)
    shift_phase(control.tone, phase_rad)
    drive(control, envelope)
