//! The rules of the game, from docs/design/1-rules.md and 2-party.md. Nothing in here knows that
//! it runs in a browser. ../cpp has the same rules, built the same way.

use crate::board::Grid;
use crate::random::Random;
use crate::types::*;

/// One bit for each player.
type Players = u32;

const BAR_SIZE: u32 = 6;
/// What a full bar offers those who are catching up.
const BEST_POWER_UPS: [PowerUp; 3] = [PowerUp::Double, PowerUp::Fuse, PowerUp::Steal];

/// What decides how someone's bar fills, as it was before their ball.
#[derive(Clone, Copy)]
struct Standing {
    is_early: bool,
    is_helped: bool,
}

#[derive(Clone, Copy)]
pub struct Game {
    pub grid: &'static Grid,
    pub player_count: usize,
    pub cells: [Cell; MAX_CELLS],
    pub current: u8,
    pub mover: u8,
    pub winner: Option<u8>,
    pub has_moved: [bool; MAX_PLAYERS],
    /// None in Classic games.
    pub party: Option<Party>,
}

impl Game {
    pub fn new(size: usize, shape: Shape, player_count: usize, first: u8) -> Game {
        Game {
            grid: Grid::find(size, shape),
            player_count,
            cells: [Cell::EMPTY; MAX_CELLS],
            current: first,
            mover: first,
            winner: None,
            has_moved: [false; MAX_PLAYERS],
            party: None,
        }
    }

    pub fn start_party(&mut self, options: PartyOptions) {
        let bar = Bar {
            points: 0,
            quiet_turns: 0,
            skipped: Skipped::No,
            offer: None,
            saved: List::new(PowerUp::Double),
        };
        self.party = Some(Party {
            options,
            random: Random { state: options.seed },
            round: 0,
            turns_left: self.player_count as u32,
            bars: [bar; MAX_PLAYERS],
            used: 0,
            crates: List::new(Crate { cell: 0, is_locked: false }),
            shields: List::new(Shield { cell: 0, player: 0 }),
            grounded: List::new(0),
            clears_left: 2,
            zone: None,
            missed: List::new(0),
        });
    }

    // --- What is on the board

    pub fn all_cells(&self) -> impl Iterator<Item = usize> + use<> {
        let grid = self.grid;
        grid.cells.iter().map(|&cell| usize::from(cell))
    }

    fn contains(&self, cell: usize) -> bool {
        cell < self.grid.size * self.grid.size && self.grid.exists[cell]
    }

    pub fn critical_mass(&self, cell: usize) -> usize {
        let mass = self.grid.neighbors(cell).len();
        match self.cells[cell].special {
            Special::Unstable => mass - 1,
            Special::Sturdy => mass + 1,
            _ => mass,
        }
    }

    pub fn is_full(&self, cell: usize) -> bool {
        usize::from(self.cells[cell].count) >= self.critical_mass(cell)
    }

    pub fn count_balls(&self, player: u8) -> u32 {
        self.all_cells()
            .filter(|&cell| self.cells[cell].owner == Some(player))
            .map(|cell| u32::from(self.cells[cell].count))
            .sum()
    }

    /// Out of the game: they have had a turn, and have no balls left.
    pub fn is_out(&self, player: u8) -> bool {
        self.has_moved[usize::from(player)]
            && self.all_cells().all(|cell| self.cells[cell].owner != Some(player))
    }

    fn next_alive(&self, player: u8) -> u8 {
        let mut next = player;
        loop {
            next = (next + 1) % self.player_count as u8;
            if !self.is_out(next) {
                return next;
            }
        }
    }

    /// The zone, if nobody can place a ball in it right now.
    fn closed_zone(&self) -> Option<&Zone> {
        let party = self.party.as_ref()?;
        let zone = party.zone.as_ref()?;
        (zone.closes_at..zone.opens_at).contains(&party.round).then_some(zone)
    }

    fn is_closed(&self, cell: usize) -> bool {
        self.closed_zone().is_some_and(|zone| self.is_in(&zone.area, cell))
    }

    /// In a zone that destroys every ball that reaches it.
    pub fn is_wall(&self, cell: usize) -> bool {
        self.closed_zone()
            .is_some_and(|zone| zone.kind != ZoneKind::Closed && self.is_in(&zone.area, cell))
    }

    pub fn is_in(&self, area: &Area, cell: usize) -> bool {
        let (x, y) = ((cell % self.grid.size) as u8, (cell / self.grid.size) as u8);
        (area.x..area.x + area.width).contains(&x) && (area.y..area.y + area.height).contains(&y)
    }

    fn is_own(&self, cell: usize) -> bool {
        self.cells[cell].owner == Some(self.current)
    }

    /// Where a scattered ball can land.
    fn is_free(&self, cell: usize) -> bool {
        let Cell { owner, special, .. } = self.cells[cell];
        owner.is_none() && special != Special::Block && !self.is_wall(cell)
    }

    fn is_grounded(&self, player: u8) -> bool {
        self.party.as_ref().is_some_and(|party| party.grounded.contains(&player))
    }

    fn skipped(&self, player: u8) -> Skipped {
        self.party.as_ref().map_or(Skipped::No, |party| party.bars[usize::from(player)].skipped)
    }

    fn has_crate(&self, cell: usize) -> bool {
        self.party
            .as_ref()
            .is_some_and(|party| party.crates.iter().any(|other| usize::from(other.cell) == cell))
    }

    fn owners_outside(&self) -> Players {
        self.all_cells()
            .filter(|&cell| !self.is_wall(cell))
            .filter_map(|cell| self.cells[cell].owner)
            .fold(0, |owners, owner| owners | 1 << owner)
    }

    fn list_cells(&self, is_fit: impl Fn(usize) -> bool) -> CellList {
        let mut list = List::new(0);
        for cell in self.all_cells().filter(|&cell| is_fit(cell)) {
            list.push(cell as u8);
        }
        list
    }

    // --- Actions

    /// Changes nothing and returns false if it is not allowed. Hints change nothing either way.
    pub fn play(&mut self, action: Action, waves: &mut Waves) -> bool {
        waves.clear();
        if self.winner.is_some() {
            return false;
        }
        let is_own_turn = self.mover == self.current;
        match action {
            Action::Place(cell) => {
                let is_allowed = self.contains(cell) && self.can_place(cell);
                if is_allowed {
                    self.place(cell, waves);
                }
                is_allowed
            }
            Action::Hint => true,
            _ if !is_own_turn => false,
            Action::Skip => {
                let is_allowed = self.has_moved[usize::from(self.current)];
                if is_allowed {
                    self.end_turn_of(self.current, self.find_standing(self.current), false);
                    self.end_turn(None);
                }
                is_allowed
            }
            Action::HandOver => {
                self.mover = self.next_alive(self.current);
                true
            }
            Action::Pick(power_up) => self.pick(power_up),
            Action::Use(power_up, target) => {
                let is_allowed = self.can_use(power_up) && self.can_aim(power_up, target);
                if is_allowed {
                    self.use_power_up(power_up, target, waves);
                }
                is_allowed
            }
        }
    }

    pub fn can_place(&self, cell: usize) -> bool {
        let Cell { owner, count, special, .. } = self.cells[cell];
        if special == Special::Block || self.is_closed(cell) {
            return false;
        }
        if self.is_grounded(self.current) {
            return self.is_own(cell) && usize::from(count) + 1 < self.critical_mass(cell);
        }
        owner.is_none_or(|owner| owner == self.current)
    }

    fn can_move(&self) -> bool {
        self.all_cells().any(|cell| self.can_place(cell))
    }

    fn place(&mut self, cell: usize, waves: &mut Waves) {
        let before = self.find_standing(self.current);
        self.has_moved[usize::from(self.current)] = true;
        self.react(cell, 1, waves);
        self.end_turn_of(self.current, before, waves.exploded > 0);
        self.settle();
        if !self.end_if_won() {
            self.end_turn(None);
        }
    }

    // --- Reactions

    /// Adds balls for the current player and plays out the reaction, until it ends or they won.
    fn react(&mut self, start: usize, balls: u16, waves: &mut Waves) {
        // Losing every ball outside the walls knocks a player out. Those who had none are safe.
        let outside_before = self.owners_outside();
        self.cells[start].owner = Some(self.current);
        self.cells[start].count += balls;

        let mut wave = List::new(0);
        if self.is_full(start) {
            wave.push(start as u8);
        }
        while !wave.is_empty() {
            self.explode(&mut wave, self.current, waves);
            let is_won = self.all_cells().all(|cell| match self.cells[cell].owner {
                Some(owner) if owner != self.current => {
                    self.is_wall(cell) && outside_before >> owner & 1 == 1
                }
                _ => true,
            });
            if is_won {
                break;
            }
        }
        self.take_frozen_balls(outside_before);
    }

    /// Explodes every cell of `wave`, and replaces them with those that are full after that.
    pub fn explode(&mut self, wave: &mut CellList, player: u8, waves: &mut Waves) {
        let mut touched: CellList = List::new(0);
        let mut is_touched = [false; MAX_CELLS];
        let mut touch = |cell: usize| {
            if !is_touched[cell] {
                is_touched[cell] = true;
                touched.push(cell as u8);
            }
        };

        let grid = self.grid;
        let start = waves.log.len();
        let (mut captured, mut destroyed) = (0, 0);
        waves.log.extend([wave.len() as u16, 0, 0]);
        waves.log.extend(wave.iter().map(|&cell| u16::from(cell)));

        // Every ball leaves before any of them lands, so the order of the cells makes no difference.
        for from in wave.iter().map(|&cell| usize::from(cell)) {
            let cell = &mut self.cells[from];
            cell.count = cell.count.saturating_sub(grid.neighbors(from).len() as u16);
            if cell.count == 0 {
                cell.owner = None;
            }
            wear_down(cell);
            touch(from);
        }
        for &from in wave.iter() {
            for to in grid.neighbors(usize::from(from)).iter().map(|&cell| usize::from(cell)) {
                let is_wall = self.is_wall(to);
                let is_block = self.cells[to].special == Special::Block;
                if is_wall || is_block || self.is_shielded(to, player) {
                    if is_block && !is_wall {
                        wear_down(&mut self.cells[to]);
                    }
                    waves.log.push(to as u16);
                    destroyed += 1;
                    continue;
                }
                let cell = &mut self.cells[to];
                captured += u16::from(cell.owner.is_some_and(|owner| owner != player));
                cell.owner = Some(player);
                cell.count += 1;
                touch(to);
            }
        }
        waves.log[start + 1] = captured;
        waves.log[start + 2] = destroyed;
        waves.exploded += wave.len() as u32;
        waves.captured += u32::from(captured);

        wave.clear();
        for &cell in touched.iter() {
            if self.is_full(usize::from(cell)) {
                wave.push(cell);
            }
        }
    }

    fn has_shield(&self, cell: usize) -> bool {
        self.party
            .as_ref()
            .is_some_and(|party| party.shields.iter().any(|shield| usize::from(shield.cell) == cell))
    }

    fn is_shielded(&self, cell: usize, player: u8) -> bool {
        self.party.as_ref().is_some_and(|party| {
            party.shields.iter().any(|shield| usize::from(shield.cell) == cell && shield.player != player)
        })
    }

    /// Whoever just lost their last balls outside a freezing zone loses those inside as well.
    fn take_frozen_balls(&mut self, outside_before: Players) {
        let Some(&Zone { kind: ZoneKind::Freeze, area, .. }) = self.closed_zone() else { return };
        let beaten = outside_before & !self.owners_outside();
        for cell in self.all_cells() {
            let Some(owner) = self.cells[cell].owner else { continue };
            if owner != self.current && beaten >> owner & 1 == 1 && self.is_in(&area, cell) {
                self.cells[cell].owner = Some(self.current);
            }
        }
    }

    // --- Power-ups

    /// What a full bar offers the current player, if they can pick from it now.
    pub fn open_offer(&self) -> Option<(PowerUp, PowerUp)> {
        let party = self.party.as_ref()?;
        let bar = &party.bars[usize::from(self.current)];
        // With a stack of 0, what someone picks after using another would be gone at the end of the turn.
        let is_in_time = party.options.stack_size > 0 || party.used == 0;
        bar.offer.filter(|_| bar.saved.len() < party.options.room() && is_in_time)
    }

    fn pick(&mut self, power_up: PowerUp) -> bool {
        let is_offered = self.open_offer().is_some_and(|(first, second)| power_up == first || power_up == second);
        let Some(party) = self.party.as_mut().filter(|_| is_offered) else { return false };
        let bar = &mut party.bars[usize::from(self.current)];
        bar.saved.push(power_up);
        bar.offer = None;
        bar.points -= BAR_SIZE;
        true
    }

    /// Whether the current player has a power-up, and can still use one this turn.
    pub fn can_use(&self, power_up: PowerUp) -> bool {
        self.party.as_ref().is_some_and(|party| {
            party.used < party.options.uses_per_turn && party.bars[usize::from(self.current)].saved.contains(&power_up)
        })
    }

    /// Whether a power-up can be aimed like this, no matter if they have it.
    pub fn can_aim(&self, power_up: PowerUp, target: usize) -> bool {
        match power_up {
            PowerUp::Scatter => return self.all_cells().any(|cell| self.is_free(cell)),
            PowerUp::Grounded | PowerUp::Skip => {
                if target >= self.player_count || target == usize::from(self.current) {
                    return false;
                }
                let player = target as u8;
                if self.count_balls(player) == 0 {
                    return false;
                }
                let skipped = self.skipped(player);
                return match power_up {
                    PowerUp::Skip => skipped == Skipped::No,
                    _ => !self.is_grounded(player) && skipped != Skipped::Due,
                };
            }
            _ => {}
        }

        if !self.contains(target) || self.is_wall(target) {
            return false;
        }
        match power_up {
            PowerUp::Double => self.can_place(target),
            PowerUp::Steal => {
                self.cells[target].owner.is_some_and(|owner| owner != self.current)
                    && !self.has_shield(target)
                    && self.grid.neighbors(target).iter().any(|&next| {
                        self.is_own(usize::from(next)) && !self.is_wall(usize::from(next))
                    })
            }
            PowerUp::Shield => self.is_own(target) && !self.has_shield(target),
            _ => self.is_own(target) && !self.is_grounded(self.current),
        }
    }

    /// Only for what `can_use` and `can_aim` allow.
    fn use_power_up(&mut self, power_up: PowerUp, target: usize, waves: &mut Waves) {
        let current = self.current;
        let Some(party) = &mut self.party else { return };
        party.used += 1;
        let saved = &mut party.bars[usize::from(current)].saved;
        let mut is_spent = false;
        // Someone can have the same one twice.
        saved.retain(|&other| {
            let is_spent_now = !is_spent && other == power_up;
            is_spent |= is_spent_now;
            !is_spent_now
        });

        match power_up {
            PowerUp::Double => {
                waves.landed.push(target as u8);
                self.react(target, 1, waves);
            }
            PowerUp::Fuse => {
                let missing = self.critical_mass(target).saturating_sub(usize::from(self.cells[target].count));
                waves.landed.extend(std::iter::repeat_n(target as u8, missing));
                self.react(target, missing as u16, waves);
            }
            PowerUp::Steal => {
                let outside_before = self.owners_outside();
                self.cells[target].owner = Some(current);
                self.take_frozen_balls(outside_before);
            }
            PowerUp::Shield => party.shields.push(Shield { cell: target as u8, player: current }),
            PowerUp::Grounded => party.grounded.push(target as u8),
            PowerUp::Scatter => self.scatter(waves),
            PowerUp::Skip => party.bars[target].skipped = Skipped::Due,
        }

        if waves.exploded > 0
            && let Some(party) = &mut self.party
        {
            party.bars[usize::from(current)].quiet_turns = 0;
        }
        self.settle();
        if !self.end_if_won() && !self.can_move() {
            self.end_turn_of(current, self.find_standing(current), false);
            self.end_turn(Some(current));
        }
    }

    fn scatter(&mut self, waves: &mut Waves) {
        for _ in 0..3 {
            let free = self.list_cells(|cell| self.is_free(cell));
            let Some(party) = &mut self.party else { return };
            if free.is_empty() {
                return;
            }
            let at = party.random.draw_from(&free);
            let cell = &mut self.cells[usize::from(at)];
            cell.owner = Some(self.current);
            cell.count = 1;
            waves.landed.push(at);
        }
    }

    // --- Turns and rounds

    fn end_if_won(&mut self) -> bool {
        let mut alive = (0..self.player_count as u8).filter(|&player| !self.is_out(player));
        let winner = alive.next();
        if alive.next().is_some() {
            return false;
        }
        self.winner = winner;
        if let Some(party) = &mut self.party {
            party.zone = None;
        }
        for cell in &mut self.cells {
            cell.special = Special::Normal;
        }
        true
    }

    /// Passes the turn to the next player who can do something with it. `missed` is the current
    /// player, if they had no move either.
    fn end_turn(&mut self, missed: Option<u8>) {
        if let Some(party) = &mut self.party {
            party.missed.clear();
            missed.into_iter().for_each(|player| party.missed.push(player));
        }
        loop {
            let from = self.current;
            self.current = self.next_alive(from);
            self.mover = self.current;
            if self.party.is_none() {
                return;
            }
            self.pass_turn(from);
            if self.end_if_won() {
                return;
            }
            if self.is_out(self.current) {
                continue;
            }
            let is_skipped = self.skipped(self.current) == Skipped::Due;
            if !is_skipped && self.can_move() {
                return;
            }
            self.end_turn_of(self.current, self.find_standing(self.current), false);
            if let Some(party) = &mut self.party {
                party.missed.push(self.current);
                if is_skipped {
                    party.bars[usize::from(self.current)].skipped = Skipped::Done;
                }
            }
        }
    }

    fn pass_turn(&mut self, from: u8) {
        let Some(party) = &mut self.party else { return };
        let to = self.current;
        party.used = 0;
        party.grounded.retain(|&player| player != from);
        party.shields.retain(|shield| shield.player != to);
        let skipped = &mut party.bars[usize::from(to)].skipped;
        if *skipped == Skipped::Done {
            *skipped = Skipped::No;
        }

        let count = self.player_count as u32;
        let passed = if to > from { u32::from(to - from) } else { count - u32::from(from - to) };
        if passed < party.turns_left {
            party.turns_left -= passed;
            return;
        }
        party.round += 1;
        // One turn longer before new crates, so that it is not always the same player who goes first.
        party.turns_left += count + u32::from(party.round % 5 == 4) - passed;
        self.start_round();
    }

    fn start_round(&mut self) {
        let Some(party) = &mut self.party else { return };
        party.crates.iter_mut().for_each(|item| item.is_locked = false);
        self.settle();

        let Some(party) = &mut self.party else { return };
        let (round, options) = (party.round, party.options);
        party.zone = party.zone.filter(|zone| round < zone.opens_at);
        if let Some(zone) = party.zone
            && zone.kind == ZoneKind::Clear
            && round == zone.closes_at
        {
            self.clear_zone(zone.area);
        }
        match round % 5 {
            0 if options.has_crates => self.drop_crates(),
            1 if round > 1 => self.announce_zone(),
            3 if options.has_special_cells => self.change_cells(),
            _ => {}
        }
    }

    /// Brings shields and crates up to date after balls have moved.
    fn settle(&mut self) {
        let Some(party) = &mut self.party else { return };
        let owner_of = |cell: u8| self.cells[usize::from(cell)].owner;
        party.shields.retain(|shield| owner_of(shield.cell) == Some(shield.player));
        party.crates.retain(|item| {
            let Some(owner) = owner_of(item.cell).filter(|_| !item.is_locked) else { return true };
            let saved = &mut party.bars[usize::from(owner)].saved;
            if saved.len() < party.options.room() {
                saved.push(party.random.draw_from(PowerUp::ALL));
            }
            false
        });
    }

    /// Whether someone is so far behind on the board that they get help.
    fn is_catching_up(&self, player: u8) -> bool {
        let is_possible = |party: &Party| {
            party.options.has_catch_up && party.options.trailing == 0 && party.round >= 3
        };
        if !self.party.as_ref().is_some_and(is_possible) {
            return false;
        }
        let most = (0..self.player_count as u8).map(|other| self.count_balls(other)).max();
        self.count_balls(player) * 2 <= most.unwrap_or(0)
    }

    fn find_standing(&self, player: u8) -> Standing {
        let taken = self.all_cells().filter(|&cell| self.cells[cell].owner.is_some()).count();
        Standing { is_early: taken * 2 < self.grid.cells.len(), is_helped: self.is_catching_up(player) }
    }

    /// Brings someone's power bar and power-ups up to date at the end of their turn.
    fn end_turn_of(&mut self, player: u8, before: Standing, has_reaction: bool) {
        self.drop_unused(player);
        let Some(party) = &mut self.party else { return };
        let bar = &mut party.bars[usize::from(player)];
        bar.quiet_turns = if has_reaction || before.is_helped { 0 } else { bar.quiet_turns + 1 };
        if bar.offer.is_some() {
            return;
        }
        if has_reaction {
            let is_doubled = before.is_helped || party.options.trailing >> player & 1 == 1;
            let points = if before.is_early { 3 } else { 1 };
            bar.points += if is_doubled { 2 * points } else { points };
        }
        if before.is_helped && bar.points < BAR_SIZE {
            bar.points += 1;
        }
        bar.points = bar.points.saturating_sub(bar.quiet_turns.saturating_sub(2));
        if bar.points < BAR_SIZE {
            return;
        }
        let pool = if before.is_helped { &BEST_POWER_UPS } else { PowerUp::ALL };
        let first = party.random.draw(0, pool.len() - 1);
        let second = party.random.draw(0, pool.len() - 2);
        // Never the same one twice
        let second = if second >= first { second + 1 } else { second };
        bar.offer = Some((pool[first], pool[second]));
    }

    /// With a stack of 0, only what someone found by using something is kept for their next turn.
    fn drop_unused(&mut self, player: u8) {
        let Some(party) = self.party.as_mut().filter(|party| party.options.stack_size == 0) else { return };
        let bar = &mut party.bars[usize::from(player)];
        if party.used == 0 {
            bar.saved.clear();
        }
        if bar.offer.take().is_some() {
            bar.points -= BAR_SIZE;
        }
    }

    // --- What luck brings

    fn drop_crates(&mut self) {
        for _ in 0..self.grid.cells.len().div_ceil(60) {
            let free = self.list_cells(|cell| {
                let Cell { owner, special, .. } = self.cells[cell];
                owner.is_none() && special == Special::Normal && !self.has_crate(cell)
            });
            let Some(party) = &mut self.party else { return };
            if !free.is_empty() {
                party.crates.push(Crate { cell: party.random.draw_from(&free), is_locked: true });
            }
        }
    }

    fn announce_zone(&mut self) {
        const KINDS: [ZoneKind; 3] = [ZoneKind::Closed, ZoneKind::Clear, ZoneKind::Freeze];
        let Some(party) = &mut self.party else { return };
        let mut kind = match party.options.zones {
            ZoneChoice::None => return,
            ZoneChoice::Mixed => party.random.draw_from(&KINDS),
            ZoneChoice::Closed => ZoneKind::Closed,
            ZoneChoice::Clear => ZoneKind::Clear,
            ZoneChoice::Freeze => ZoneKind::Freeze,
        };
        if kind == ZoneKind::Clear {
            if party.clears_left > 0 {
                party.clears_left -= 1;
            } else {
                kind = party.random.draw_from(&[ZoneKind::Closed, ZoneKind::Freeze]);
            }
        }
        let area = party.random.draw_from(&self.grid.areas);
        let round = party.round;
        party.zone = Some(Zone { kind, area, closes_at: round + 1, opens_at: round + 4 });
    }

    fn clear_zone(&mut self, area: Area) {
        let is_anyone_left =
            self.all_cells().any(|cell| self.cells[cell].owner.is_some() && !self.is_in(&area, cell));
        let inside = self.list_cells(|cell| self.is_in(&area, cell));
        let Some(party) = &mut self.party else { return };
        if !is_anyone_left {
            party.zone = None;
            return;
        }
        for &cell in inside.iter() {
            self.cells[usize::from(cell)] = Cell::EMPTY;
        }
        party.crates.retain(|item| !inside.contains(&item.cell));
        self.settle();
    }

    fn change_cells(&mut self) {
        let total = self.grid.cells.len() as f64;
        for cell in self.all_cells() {
            if self.cells[cell].special != Special::Block {
                self.cells[cell].special = Special::Normal;
            }
        }

        let Some(party) = &mut self.party else { return };
        let count = party.random.draw((total * 0.1 + 0.5) as usize, (total * 0.2 + 0.5) as usize);
        for _ in 0..count {
            let free = self.list_cells(|cell| {
                self.cells[cell].special == Special::Normal && !self.is_closed(cell) && !self.has_crate(cell)
            });
            let Some(party) = &mut self.party else { return };
            if free.is_empty() {
                return;
            }
            let cell = usize::from(party.random.draw_from(&free));
            self.cells[cell].special = self.draw_special(cell);
            self.cells[cell].left = 3;
        }
    }

    fn draw_special(&mut self, cell: usize) -> Special {
        let blocks = self.all_cells().filter(|&cell| self.cells[cell].special == Special::Block).count();
        let most_blocks = self.grid.cells.len() as f64 * 0.1;
        let can_be_block = self.cells[cell].owner.is_none() && (blocks + 1) as f64 <= most_blocks;
        let Some(party) = &mut self.party else { return Special::Normal };
        if can_be_block && party.random.draw(1, 5) == 1 {
            return Special::Block;
        }
        // In a corner, a single ball would already set it off.
        if self.grid.neighbors(cell).len() <= 2 {
            return Special::Sturdy;
        }
        party.random.draw_from(&[Special::Sturdy, Special::Unstable])
    }
}

fn wear_down(cell: &mut Cell) {
    if cell.special != Special::Normal {
        cell.left -= 1;
        if cell.left == 0 {
            cell.special = Special::Normal;
        }
    }
}
