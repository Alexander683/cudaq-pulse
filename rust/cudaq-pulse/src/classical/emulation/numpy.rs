// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0
//
// PCG64, SeedSequence, and exponential sampling adapted from NumPy 2.5.3.
// See the crate's THIRD_PARTY_NOTICES for attribution and licenses.

use crate::{Error, simulation::Measurement};

use super::{EmulationRandom, invalid};

mod exponential;

/// Measurement and transport draws matching Python's NumPy-seeded emulator.
///
/// Supply this source to [`super::emulate_with`] with the same numeric seed
/// as Python. One instance advances through all shots in invocation order.
#[derive(Debug)]
pub struct NumpyEmulationRandom {
    state: u128,
    increment: u128,
    saved_u32: Option<u32>,
}

impl NumpyEmulationRandom {
    /// Reproduce the scalar stream of NumPy's `default_rng(seed)`.
    pub fn from_seed(seed: u128) -> Self {
        let [state_high, state_low, sequence_high, sequence_low] = seed_sequence(seed);
        let pack = |high: u64, low: u64| (u128::from(high) << 64) | u128::from(low);
        let state = pack(state_high, state_low);
        let sequence = pack(sequence_high, sequence_low);
        let increment = (sequence << 1) | 1;
        let mut stream = Self {
            state: state.wrapping_add(increment),
            increment,
            saved_u32: None,
        };
        stream.step();
        stream
    }

    fn step(&mut self) {
        self.state = self
            .state
            .wrapping_mul(0x2360_ed05_1fc6_5da4_4385_df64_9fcc_f645)
            .wrapping_add(self.increment);
    }

    fn next_u64(&mut self) -> u64 {
        self.step();
        let high = (self.state >> 64) as u64;
        let low = self.state as u64;
        (high ^ low).rotate_right((high >> 58) as u32)
    }

    fn next_u32(&mut self) -> u32 {
        if let Some(value) = self.saved_u32.take() {
            return value;
        }
        let word = self.next_u64();
        self.saved_u32 = Some((word >> 32) as u32);
        word as u32
    }

    fn uniform(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 * (1.0 / 9_007_199_254_740_992.0)
    }

    fn index(&mut self, count: u64) -> u64 {
        if count == 1 {
            return 0;
        }
        if let Ok(count) = u32::try_from(count) {
            let threshold = count.wrapping_neg() % count;
            loop {
                let product = u64::from(self.next_u32()) * u64::from(count);
                if product as u32 >= threshold {
                    return product >> 32;
                }
            }
        }
        if count == 1 << 32 {
            return u64::from(self.next_u32());
        }
        let threshold = count.wrapping_neg() % count;
        loop {
            let product = u128::from(self.next_u64()) * u128::from(count);
            if product as u64 >= threshold {
                return (product >> 64) as u64;
            }
        }
    }

    fn standard_exponential(&mut self) -> f64 {
        use exponential::{ADMISSION, DENSITY, TAIL_START, WIDTH};

        loop {
            let bits = self.next_u64() >> 3;
            let index = (bits & 0xff) as usize;
            let magnitude = bits >> 8;
            let value = magnitude as f64 * WIDTH[index];
            if magnitude < ADMISSION[index] {
                return value;
            }
            if index == 0 {
                return TAIL_START - (-self.uniform()).ln_1p();
            }
            if (DENSITY[index - 1] - DENSITY[index]) * self.uniform() + DENSITY[index]
                < (-value).exp()
            {
                return value;
            }
        }
    }
}

impl EmulationRandom for NumpyEmulationRandom {
    fn outcome(&mut self, _measurement: &Measurement) -> Result<i64, Error> {
        Ok(self.index(2) as i64)
    }

    fn exponential(&mut self, mean_ns: f64) -> Result<f64, Error> {
        if !mean_ns.is_finite() || mean_ns < 0.0 {
            return Err(invalid("jitter mean must be finite and nonnegative"));
        }
        Ok(mean_ns * self.standard_exponential())
    }

    fn random_index(&mut self, count: i64) -> Result<i64, Error> {
        let count = u64::try_from(count)
            .ok()
            .filter(|&count| count != 0)
            .ok_or_else(|| invalid("controller random range must be positive"))?;
        Ok(self.index(count) as i64)
    }
}

fn hash_entropy(word: u32, multiplier: &mut u32) -> u32 {
    let mixed = word ^ *multiplier;
    *multiplier = multiplier.wrapping_mul(0x931e_8875);
    let mixed = mixed.wrapping_mul(*multiplier);
    mixed ^ (mixed >> 16)
}

fn seed_sequence(seed: u128) -> [u64; 4] {
    let mut multiplier = 0x43b0_d7e5;
    let mut pool =
        [0, 32, 64, 96].map(|shift| hash_entropy((seed >> shift) as u32, &mut multiplier));
    for source in 0..pool.len() {
        let word = pool[source];
        for (destination, target) in pool.iter_mut().enumerate() {
            if source != destination {
                let incoming = hash_entropy(word, &mut multiplier);
                let mixed = 0xca01_f9dd_u32
                    .wrapping_mul(*target)
                    .wrapping_sub(0x4973_f715_u32.wrapping_mul(incoming));
                *target = mixed ^ (mixed >> 16);
            }
        }
    }

    let mut multiplier = 0x8b51_f9dd_u32;
    let generated: [u32; 8] = std::array::from_fn(|index| {
        let word = pool[index % pool.len()] ^ multiplier;
        multiplier = multiplier.wrapping_mul(0x58f3_8ded);
        let mixed = word.wrapping_mul(multiplier);
        mixed ^ (mixed >> 16)
    });
    std::array::from_fn(|index| {
        u64::from(generated[2 * index]) | (u64::from(generated[2 * index + 1]) << 32)
    })
}

#[cfg(test)]
mod tests {
    use super::NumpyEmulationRandom;

    #[test]
    fn pcg64_seed_sequence_matches_numpy_raw_outputs() {
        let mut rng = NumpyEmulationRandom::from_seed((1 << 127) + 0x0971_53b1);
        let draws: [u64; 4] = std::array::from_fn(|_| rng.next_u64());
        assert_eq!(
            draws,
            [
                7_978_729_114_121_736_056,
                79_208_491_210_204_598,
                6_596_596_662_675_159_640,
                15_226_614_480_103_201_204,
            ]
        );
    }

    #[test]
    fn integer_draws_keep_the_saved_half_between_wide_ranges() {
        let mut rng = NumpyEmulationRandom::from_seed(u128::from(u64::MAX));
        let counts = [1, 2, 1 << 32, (1 << 32) + 1, 7, i64::MAX as u64, 5, 2, 1, 3];
        assert_eq!(
            counts.map(|count| rng.index(count)),
            [
                0,
                1,
                2_920_692_346,
                3_630_586_358,
                2,
                8_250_934_642_460_399_319,
                0,
                1,
                0,
                0
            ]
        );
    }
}
