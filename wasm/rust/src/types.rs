//! What a game consists of. Everything has a fixed size, so that copying a game needs no memory.

pub const MAX_SIZE: usize = 11;
pub const MAX_CELLS: usize = MAX_SIZE * MAX_SIZE;
pub const MAX_PLAYERS: usize = 6;
pub const MAX_SAVED: usize = 3;
/// How many power-ups someone can use in a turn.
pub const MAX_USES: usize = 3;

/// Turns the numbers that JavaScript uses into an enum and back.
macro_rules! numbered {
    ($name:ident { $($item:ident),* $(,)? }) => {
        #[derive(Clone, Copy, PartialEq, Eq, Debug)]
        #[repr(u8)]
        pub enum $name { $($item),* }

        impl $name {
            pub const ALL: &[$name] = &[$($name::$item),*];

            pub fn from_number(number: i32) -> Option<$name> {
                Self::ALL.get(usize::try_from(number).ok()?).copied()
            }
        }
    };
}

numbered!(Shape { Square, L, Ring, Cross, Diamond, Bridge, Fold, Corner });
numbered!(PowerUp { Double, Fuse, Steal, Shield, Grounded, Scatter, Skip });
numbered!(Skipped { No, Due, Done });
numbered!(Level { VeryEasy, Easy, Medium, Hard, VeryHard, Grandmaster });
numbered!(ZoneChoice { Mixed, Closed, Clear, Freeze, None });

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Special {
    Normal,
    Unstable,
    Sturdy,
    Block,
}

/// Cells are numbers: y × size + x. Players are numbers from 0.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Action {
    Place(usize),
    Skip,
    HandOver,
    Hint,
    Pick(PowerUp),
    /// The cell or player it is aimed at, if it needs one.
    Use(PowerUp, usize),
}

impl Action {
    pub fn from_numbers(kind: i32, target: i32) -> Option<Action> {
        let at = usize::try_from(target).ok();
        Some(match kind {
            0 => Action::Place(at?),
            1 => Action::Skip,
            2 => Action::HandOver,
            3 => Action::Hint,
            4 => Action::Pick(PowerUp::from_number(target)?),
            _ => Action::Use(PowerUp::from_number(kind - 5)?, at?),
        })
    }

    pub fn to_numbers(self) -> (i32, i32) {
        match self {
            Action::Place(cell) => (0, cell as i32),
            Action::Skip => (1, 0),
            Action::HandOver => (2, 0),
            Action::Hint => (3, 0),
            Action::Pick(power_up) => (4, power_up as i32),
            Action::Use(power_up, target) => (5 + power_up as i32, target as i32),
        }
    }
}

/// A list that never holds more than `N` items.
#[derive(Clone, Copy)]
pub struct List<T, const N: usize> {
    items: [T; N],
    count: usize,
}

impl<T: Copy, const N: usize> List<T, N> {
    pub const fn new(filler: T) -> Self {
        List { items: [filler; N], count: 0 }
    }

    pub fn push(&mut self, item: T) {
        self.items[self.count] = item;
        self.count += 1;
    }

    pub fn clear(&mut self) {
        self.count = 0;
    }

    /// Keeps the order of those that stay.
    pub fn retain(&mut self, mut is_kept: impl FnMut(&T) -> bool) {
        let mut kept = 0;
        for i in 0..self.count {
            let item = self.items[i];
            if is_kept(&item) {
                self.items[kept] = item;
                kept += 1;
            }
        }
        self.count = kept;
    }
}

impl<T, const N: usize> std::ops::Deref for List<T, N> {
    type Target = [T];
    fn deref(&self) -> &[T] {
        &self.items[..self.count]
    }
}

impl<T, const N: usize> std::ops::DerefMut for List<T, N> {
    fn deref_mut(&mut self) -> &mut [T] {
        &mut self.items[..self.count]
    }
}

pub type CellList = List<u8, MAX_CELLS>;

#[derive(Clone, Copy, Default)]
pub struct Area {
    pub x: u8,
    pub y: u8,
    pub width: u8,
    pub height: u8,
}

#[derive(Clone, Copy)]
pub struct Cell {
    pub count: u16,
    pub owner: Option<u8>,
    pub special: Special,
    /// How many explosions, or destroyed balls for a block, until the cell is normal again.
    pub left: u8,
}

impl Cell {
    pub const EMPTY: Cell = Cell { count: 0, owner: None, special: Special::Normal, left: 0 };
}

#[derive(Clone, Copy)]
pub struct Crate {
    pub cell: u8,
    pub is_locked: bool,
}

#[derive(Clone, Copy)]
pub struct Shield {
    pub cell: u8,
    pub player: u8,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum ZoneKind {
    Closed,
    Clear,
    Freeze,
}

#[derive(Clone, Copy)]
pub struct Zone {
    pub kind: ZoneKind,
    pub area: Area,
    pub closes_at: u32,
    pub opens_at: u32,
}

#[derive(Clone, Copy)]
pub struct PartyOptions {
    pub seed: u32,
    pub has_crates: bool,
    pub zones: ZoneChoice,
    pub has_special_cells: bool,
    /// How many power-ups someone can save. With 0, they use each on their next turn or lose it.
    pub stack_size: usize,
    pub uses_per_turn: usize,
    /// Whether those far behind on the board get better power-ups, and more of them.
    pub has_catch_up: bool,
    /// Who is last in the score of a series, with a bit for each. If there is anyone, only they get
    /// help: their reactions fill the bar faster all game.
    pub trailing: u32,
}

impl PartyOptions {
    /// How many power-ups someone can have at once. With a stack of 0, that is the one to use next.
    pub fn room(&self) -> usize {
        self.stack_size.max(1)
    }
}

/// What Party mode adds for each player.
#[derive(Clone, Copy)]
pub struct Bar {
    pub points: u32,
    pub quiet_turns: u32,
    /// Whether someone made them skip a turn: it is still to come, or it was their last one.
    pub skipped: Skipped,
    pub offer: Option<(PowerUp, PowerUp)>,
    pub saved: List<PowerUp, MAX_SAVED>,
}

#[derive(Clone, Copy)]
pub struct Party {
    pub options: PartyOptions,
    pub random: crate::random::Random,
    pub round: u32,
    pub turns_left: u32,
    pub bars: [Bar; MAX_PLAYERS],
    /// How many power-ups the current player has used this turn.
    pub used: usize,
    pub crates: List<Crate, MAX_CELLS>,
    /// They last for a turn.
    pub shields: List<Shield, { MAX_USES * MAX_PLAYERS }>,
    pub grounded: List<u8, MAX_PLAYERS>,
    pub clears_left: u32,
    pub zone: Option<Zone>,
    /// Someone can miss several turns in a row, but no zone lasts longer than three rounds.
    pub missed: List<u8, 64>,
}

/// The waves of the last action, for the animation. Each is three numbers, for how many cells
/// exploded, how many were captured and how many balls were destroyed. Then come the cells that
/// exploded, and those where a ball was destroyed.
#[derive(Default)]
pub struct Waves {
    pub log: Vec<u16>,
    pub exploded: u32,
    pub captured: u32,
    /// Where a power-up made balls appear, once for each.
    pub landed: Vec<u8>,
}

impl Waves {
    pub fn clear(&mut self) {
        self.log.clear();
        self.exploded = 0;
        self.captured = 0;
        self.landed.clear();
    }
}
