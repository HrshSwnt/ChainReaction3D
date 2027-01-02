//! Where the luck comes from: mulberry32.

#[derive(Clone, Copy)]
pub struct Random {
    pub state: u32,
}

impl Random {
    pub fn next(&mut self) -> f64 {
        self.state = self.state.wrapping_add(0x6D2B_79F5);
        let state = self.state;
        let mut t = (state ^ (state >> 15)).wrapping_mul(state | 1);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61)) ^ t;
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }

    /// A whole number from `low` to `high`.
    pub fn draw(&mut self, low: usize, high: usize) -> usize {
        low + (self.next() * (high - low + 1) as f64) as usize
    }

    pub fn draw_from<T: Copy>(&mut self, options: &[T]) -> T {
        options[self.draw(0, options.len() - 1)]
    }
}
