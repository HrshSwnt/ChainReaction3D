//! Looks ahead for the current player, from docs/design/3-ai.md.

use crate::board::Grid;
use crate::random::Random;
use crate::rules::Game;
use crate::scoring::{ALL_DOOMED, SAVED_VALUE_AHEAD, WIN, rate_party};
use crate::types::*;

const MOST_TURNS: usize = 6;
const NOBODY: i8 = -1;

/// How far to look, and how many balls and explosions to try before settling for the best so far.
#[derive(Clone, Copy)]
pub struct Limits {
    pub turns: usize,
    pub effort: i32,
}

#[derive(Clone, Copy)]
pub struct RatedMove {
    pub cell: usize,
    bonus: f64,
    pub score: f64,
}

/// The board boiled down to what the search needs, because it goes through many thousands.
#[derive(Clone, Copy)]
struct Node {
    balls: [i32; MAX_PLAYERS],
    has_moved: [bool; MAX_PLAYERS],
    owners: [i8; MAX_CELLS],
    counts: [u8; MAX_CELLS],
    /// How many balls make it explode.
    masses: [u8; MAX_CELLS],
    /// What the number over a special cell is at. 0 for normal cells.
    specials_left: [u8; MAX_CELLS],
}

/// Whose turn it is at some point ahead.
#[derive(Clone, Copy)]
struct Turn {
    player: i8,
    round: u32,
    turns_left: i32,
    /// Whether everyone who moved so far did so for the first time since the start.
    is_first_round: bool,
}

/// Whose eyes to see a board with, and whose turn is next.
#[derive(Clone, Copy)]
struct View {
    player: i8,
    next: i8,
    round: u32,
}

/// What stays the same during the whole search.
struct Facts {
    grid: &'static Grid,
    me: i8,
    player_count: i8,
    is_party: bool,
    zone: Option<Zone>,
    grounded: List<u8, MAX_PLAYERS>,
    is_skipped: [bool; MAX_PLAYERS],
    shielded_by: [i8; MAX_CELLS],
    in_zone: [bool; MAX_CELLS],
    is_block: [bool; MAX_CELLS],
}

struct Search<'a> {
    game: &'a Game,
    facts: Facts,
    effort_left: i32,
    /// One board for each turn ahead, used over and over.
    nodes: [Node; MOST_TURNS + 1],
    /// In which wave of all those so far a ball last reached a cell.
    touched_in: [u32; MAX_CELLS],
    wave_number: u32,
}

/// None if they cannot move.
pub fn search_move(game: &Game, limits: Limits, random: &mut Random) -> Option<RatedMove> {
    Search::new(game, limits.effort).run(limits.turns, random)
}

impl Search<'_> {
    fn new(game: &Game, effort: i32) -> Search<'_> {
        let mut start = Node {
            balls: [0; MAX_PLAYERS],
            has_moved: game.has_moved,
            owners: [NOBODY; MAX_CELLS],
            counts: [0; MAX_CELLS],
            masses: [0; MAX_CELLS],
            specials_left: [0; MAX_CELLS],
        };
        let party = game.party.as_ref();
        let mut facts = Facts {
            grid: game.grid,
            me: game.current as i8,
            player_count: game.player_count as i8,
            is_party: party.is_some(),
            zone: party.and_then(|party| party.zone),
            grounded: party.map_or(List::new(0), |party| party.grounded),
            is_skipped: party.map_or([false; MAX_PLAYERS], |party| party.bars.map(|bar| bar.skipped == Skipped::Due)),
            shielded_by: [NOBODY; MAX_CELLS],
            in_zone: [false; MAX_CELLS],
            is_block: [false; MAX_CELLS],
        };
        for cell in game.all_cells() {
            let Cell { count, owner, special, left } = game.cells[cell];
            start.owners[cell] = owner.map_or(NOBODY, |owner| owner as i8);
            start.counts[cell] = count as u8;
            start.masses[cell] = game.critical_mass(cell) as u8;
            start.specials_left[cell] = if special == Special::Normal { 0 } else { left };
            if let Some(owner) = owner {
                start.balls[usize::from(owner)] += i32::from(count);
            }
            facts.is_block[cell] = special == Special::Block;
            facts.in_zone[cell] = facts.zone.is_some_and(|zone| game.is_in(&zone.area, cell));
        }
        for shield in party.iter().flat_map(|party| party.shields.iter()) {
            facts.shielded_by[usize::from(shield.cell)] = shield.player as i8;
        }
        Search {
            game,
            facts,
            effort_left: effort,
            nodes: [start; MOST_TURNS + 1],
            touched_in: [0; MAX_CELLS],
            wave_number: 0,
        }
    }

    fn run(&mut self, turns: usize, random: &mut Random) -> Option<RatedMove> {
        let game = self.game;
        let me = self.facts.me;
        let start = Turn {
            player: me,
            round: game.party.as_ref().map_or(0, |party| party.round),
            turns_left: game.party.as_ref().map_or(game.player_count as i32, |party| party.turns_left as i32),
            is_first_round: true,
        };
        let mut waves = Waves::default();
        let mut moves = Vec::with_capacity(MAX_CELLS);
        for cell in game.all_cells().filter(|&cell| game.can_place(cell)) {
            self.play(0, cell, start);
            let mut bonus = 0.0;
            if self.facts.is_party {
                let mut after = *game;
                after.play(Action::Place(cell), &mut waves);
                bonus = rate_party(&after, game.current, SAVED_VALUE_AHEAD);
            }
            bonus += random.next() * 0.5;
            let view = View { player: me, next: NOBODY, round: start.round };
            moves.push(RatedMove { cell, bonus, score: self.facts.rate(&self.nodes[1], view) + bonus });
        }
        sort_moves(&mut moves);
        let mut best = *moves.first()?;
        if moves.len() == 1 {
            return Some(best);
        }

        let alive = (0..self.facts.player_count).filter(|&player| self.nodes[0].is_alive(player)).count();
        // One-on-one, it is misleading to stop before the other player has answered.
        let step = if alive == 2 { 2 } else { 1 };
        let mut depth = 2;
        while depth <= turns && best.score.abs() < WIN / 2.0 {
            let mut highest = f64::NEG_INFINITY;
            for rated in &mut moves {
                self.play(0, rated.cell, start);
                let next = self.facts.pass_turn(&mut self.nodes[1], start);
                let value = self.judge(1, next, depth - 1, highest - rated.bonus, f64::INFINITY);
                // What was not finished says nothing. The best so far is still the best.
                if self.effort_left <= 0 {
                    return Some(best);
                }
                rated.score = value + rated.bonus;
                if rated.score > highest {
                    highest = rated.score;
                    best = *rated;
                }
            }
            sort_moves(&mut moves);
            depth += step;
        }
        Some(best)
    }

    /// What the board after `turn` turns is worth, with `depth` turns left to try.
    fn judge(&mut self, turn: usize, next: Turn, depth: usize, low: f64, high: f64) -> f64 {
        let Facts { me, .. } = self.facts;
        let node = &self.nodes[turn];
        // Sooner is better for a win, and later for a loss.
        if !node.is_alive(me) {
            return turn as f64 - WIN;
        }
        if self.facts.next_alive(node, me) == me {
            return WIN - turn as f64;
        }
        if depth == 0 {
            return self.facts.rate(node, View { player: me, next: next.player, round: next.round });
        }
        self.look_ahead(turn, next, depth, low, high)
    }

    /// The same while the game goes on. Stops once `low` or `high` is clearly out of reach.
    fn look_ahead(&mut self, turn: usize, now: Turn, depth: usize, mut low: f64, mut high: f64) -> f64 {
        let is_me = now.player == self.facts.me;
        let can_rate_quiet = depth == 1 && !self.facts.is_clearing_in(now.round);
        let mut quiet = QuietRater::new(self, turn, now);
        let mut value = if is_me { f64::NEG_INFINITY } else { f64::INFINITY };
        for &cell in self.list_moves(turn, now, depth).iter() {
            let cell = usize::from(cell);
            if self.effort_left <= 0 {
                break;
            }
            let result = if can_rate_quiet && self.nodes[turn].is_quiet(cell) {
                f64::from(quiet.rate(self, cell))
            } else {
                self.play(turn, cell, now);
                let next = self.facts.pass_turn(&mut self.nodes[turn + 1], now);
                self.judge(turn + 1, next, depth - 1, low, high)
            };
            if is_me {
                value = value.max(result);
                low = low.max(value);
            } else {
                value = value.min(result);
                high = high.min(value);
            }
            if low >= high {
                break;
            }
        }
        // Without any effort left, nothing was tried.
        if value.is_finite() {
            return value;
        }
        self.facts.rate(&self.nodes[turn], View { player: self.facts.me, next: now.player, round: now.round })
    }

    /// A player's moves, the most promising first so that the rest can often be left out.
    fn list_moves(&mut self, turn: usize, now: Turn, depth: usize) -> CellList {
        let node = &self.nodes[turn];
        let mut options: CellList = List::new(0);
        let mut quiet: CellList = List::new(0);
        for &cell in self.facts.grid.cells.iter() {
            if self.facts.can_place(node, now, usize::from(cell)) {
                let list = if node.is_quiet(usize::from(cell)) { &mut quiet } else { &mut options };
                list.push(cell);
            }
        }
        quiet.iter().for_each(|&cell| options.push(cell));
        // At the end, trying a move out costs no more than sorting it.
        if depth == 1 {
            return options;
        }

        let is_simple = !self.facts.is_clearing_in(now.round);
        let view = View { player: now.player, next: NOBODY, round: now.round };
        let base = if is_simple { self.facts.rate_cells(node, view) } else { 0 };
        let mut ranked = [(0, 0); MAX_CELLS];
        for (&cell, rank) in options.iter().zip(&mut ranked) {
            let at = usize::from(cell);
            let score = if is_simple && self.nodes[turn].is_quiet(at) {
                self.effort_left -= 1;
                base + self.facts.rate_ball(&mut self.nodes[turn], at, now.player, view)
            } else {
                self.play(turn, at, now);
                self.facts.rate(&self.nodes[turn + 1], view) as i32
            };
            *rank = (score, cell);
        }
        let ranked = &mut ranked[..options.len()];
        ranked.sort_by_key(|&(score, _)| -score);
        for (option, &(_, cell)) in options.iter_mut().zip(ranked.iter()) {
            *option = cell;
        }
        options
    }

    /// Places a ball on the board after `turn` turns, and writes the result to the next one.
    fn play(&mut self, turn: usize, cell: usize, now: Turn) {
        self.nodes[turn + 1] = self.nodes[turn];
        let node = &mut self.nodes[turn + 1];
        let facts = &self.facts;
        let player = now.player;
        let own = player as usize;
        node.has_moved[own] = true;
        node.owners[cell] = player;
        node.counts[cell] += 1;
        node.balls[own] += 1;
        self.effort_left -= 1;
        if node.counts[cell] < node.masses[cell] {
            return;
        }

        let is_wall = facts.is_wall_in(now.round);
        let outside = if is_wall { facts.count_outside(node) } else { [0; MAX_PLAYERS] };
        // What is left to capture. Anyone with nothing outside a wall cannot be knocked out.
        let mut others: i32 = (0..facts.player_count as usize)
            .filter(|&other| other != own)
            .map(|other| if outside[other] > 0 { outside[other] } else { node.balls[other] })
            .sum();

        let mut full: CellList = List::new(0);
        let mut touched: CellList = List::new(0);
        full.push(cell as u8);
        while !full.is_empty() && others > 0 {
            touched.clear();
            self.wave_number += 1;
            let mut touch = |cell: u8| {
                let last = &mut self.touched_in[usize::from(cell)];
                if *last != self.wave_number {
                    *last = self.wave_number;
                    touched.push(cell);
                }
            };
            self.effort_left -= full.len() as i32;
            for &from in full.iter() {
                let at = usize::from(from);
                let sent = facts.grid.neighbors(at).len() as u8;
                let count = node.counts[at];
                // An unstable cell makes up for the ball it is short of.
                let left = count.saturating_sub(sent);
                node.balls[own] += i32::from(left) + i32::from(sent) - i32::from(count);
                node.counts[at] = left;
                if left == 0 {
                    node.owners[at] = NOBODY;
                }
                facts.wear_down(node, at);
                touch(from);
            }
            for &from in full.iter() {
                for &next in facts.grid.neighbors(usize::from(from)) {
                    let to = usize::from(next);
                    let owner = node.owners[to];
                    let is_stopped = is_wall && facts.in_zone[to];
                    let is_blocked = facts.is_block[to] && node.specials_left[to] > 0;
                    let is_taken = owner != player && owner != NOBODY;
                    if is_stopped
                        || is_blocked
                        || (now.is_first_round && is_taken && facts.is_shielded(to, owner, player))
                    {
                        node.balls[own] -= 1;
                        if is_blocked && !is_stopped {
                            facts.wear_down(node, to);
                        }
                        continue;
                    }
                    if is_taken {
                        let count = i32::from(node.counts[to]);
                        node.balls[owner as usize] -= count;
                        node.balls[own] += count;
                        others -= count;
                    }
                    node.owners[to] = player;
                    node.counts[to] += 1;
                    touch(next);
                }
            }
            full.clear();
            for &cell in touched.iter() {
                if node.counts[usize::from(cell)] >= node.masses[usize::from(cell)] {
                    full.push(cell);
                }
            }
        }
        if is_wall && facts.zone.is_some_and(|zone| zone.kind == ZoneKind::Freeze) {
            facts.take_frozen_balls(node, player, &outside);
        }
    }
}

/// Highest first. Those with the same score stay in order.
fn sort_moves(moves: &mut [RatedMove]) {
    moves.sort_by(|a, b| b.score.total_cmp(&a.score));
}

/// For the last turn to try: rates moves that set nothing off by what their ball changes.
struct QuietRater {
    turn: usize,
    now: Turn,
    always: Option<Turn>,
    base: i32,
    /// Who was next, and the round, when `base` was worked out.
    rated: Option<(i8, u32)>,
}

impl QuietRater {
    fn new(search: &mut Search, turn: usize, now: Turn) -> QuietRater {
        // Without zones, skipped turns and blocks, who is next does not depend on the move.
        let is_party = search.facts.is_party;
        let always = (!is_party).then(|| search.facts.pass_turn(&mut search.nodes[turn], now));
        QuietRater { turn, now, always, base: 0, rated: None }
    }

    fn rate(&mut self, search: &mut Search, cell: usize) -> i32 {
        let Search { facts, nodes, .. } = search;
        let node = &mut nodes[self.turn];
        let player = self.now.player;
        let own = player as usize;
        let next = self.always.unwrap_or_else(|| {
            let (owner, had_moved) = (node.owners[cell], node.has_moved[own]);
            node.owners[cell] = player;
            node.counts[cell] += 1;
            node.balls[own] += 1;
            node.has_moved[own] = true;
            let next = facts.pass_turn(node, self.now);
            node.owners[cell] = owner;
            node.counts[cell] -= 1;
            node.balls[own] -= 1;
            node.has_moved[own] = had_moved;
            next
        });
        search.effort_left -= 1;
        let view = View { player: facts.me, next: next.player, round: next.round };
        if self.rated != Some((next.player, next.round)) {
            self.base = facts.rate_cells(node, view);
            self.rated = Some((next.player, next.round));
        }
        self.base + facts.rate_ball(node, cell, player, view)
    }
}

impl Node {
    fn is_alive(&self, player: i8) -> bool {
        !self.has_moved[player as usize] || self.balls[player as usize] > 0
    }

    /// Whether a ball there would set nothing off.
    fn is_quiet(&self, cell: usize) -> bool {
        self.counts[cell] + 1 < self.masses[cell]
    }
}

impl Facts {
    fn all_cells(&self) -> impl Iterator<Item = usize> + use<> {
        let grid = self.grid;
        grid.cells.iter().map(|&cell| usize::from(cell))
    }

    // --- Playing

    fn wear_down(&self, node: &mut Node, cell: usize) {
        if node.specials_left[cell] > 0 {
            node.specials_left[cell] -= 1;
            if node.specials_left[cell] == 0 {
                node.masses[cell] = self.grid.neighbors(cell).len() as u8;
            }
        }
    }

    /// Balls that each player has outside the zone.
    fn count_outside(&self, node: &Node) -> [i32; MAX_PLAYERS] {
        let mut outside = [0; MAX_PLAYERS];
        for cell in self.all_cells() {
            if node.owners[cell] != NOBODY && !self.in_zone[cell] {
                outside[node.owners[cell] as usize] += i32::from(node.counts[cell]);
            }
        }
        outside
    }

    /// `before` is what everyone had outside before the move.
    fn take_frozen_balls(&self, node: &mut Node, player: i8, before: &[i32; MAX_PLAYERS]) {
        let outside = self.count_outside(node);
        for cell in self.all_cells() {
            let owner = node.owners[cell];
            if owner == NOBODY || owner == player || !self.in_zone[cell] {
                continue;
            }
            let other = owner as usize;
            if before[other] == 0 || outside[other] > 0 {
                continue;
            }
            node.balls[other] -= i32::from(node.counts[cell]);
            node.balls[player as usize] += i32::from(node.counts[cell]);
            node.owners[cell] = player;
        }
    }

    /// In the first round, whether a shield is still up. It ends when its owner's turn starts.
    fn is_shielded(&self, cell: usize, owner: i8, player: i8) -> bool {
        let turns_until = |other: i8| (other - self.me + self.player_count) % self.player_count;
        self.shielded_by[cell] == owner
            && (owner == self.me || turns_until(owner) > turns_until(player))
    }

    // --- Turns

    /// Finds who is next, and brings `node` up to date with any new round.
    fn pass_turn(&self, node: &mut Node, mut now: Turn) -> Turn {
        loop {
            let next = self.next_alive(node, now.player);
            let passed = if next > now.player { next - now.player } else { next - now.player + self.player_count };
            now.turns_left -= i32::from(passed);
            if now.turns_left <= 0 {
                now.round += 1;
                now.turns_left += i32::from(self.player_count) + i32::from(now.round % 5 == 4);
                if self.zone.is_some_and(|zone| zone.kind == ZoneKind::Clear && now.round == zone.closes_at) {
                    self.clear_zone(node);
                }
            }
            now.is_first_round &= next != self.me;
            now.player = next;
            if !self.is_party || self.next_alive(node, next) == next {
                return now;
            }
            if now.is_first_round && self.is_skipped[next as usize] {
                continue;
            }
            if node.is_alive(next) && self.all_cells().any(|cell| self.can_place(node, now, cell)) {
                return now;
            }
        }
    }

    fn clear_zone(&self, node: &mut Node) {
        if self.all_cells().all(|cell| node.owners[cell] == NOBODY || self.in_zone[cell]) {
            return;
        }
        for cell in self.all_cells().filter(|&cell| self.in_zone[cell]) {
            node.specials_left[cell] = 0;
            node.masses[cell] = self.grid.neighbors(cell).len() as u8;
            if node.owners[cell] != NOBODY {
                node.balls[node.owners[cell] as usize] -= i32::from(node.counts[cell]);
                node.owners[cell] = NOBODY;
                node.counts[cell] = 0;
            }
        }
    }

    fn can_place(&self, node: &Node, now: Turn, cell: usize) -> bool {
        let owner = node.owners[cell];
        if owner != now.player && owner != NOBODY {
            return false;
        }
        let is_grounded = || now.is_first_round && self.grounded.contains(&(now.player as u8));
        if (owner == NOBODY || !node.is_quiet(cell)) && is_grounded() {
            return false;
        }
        !(self.is_block[cell] && node.specials_left[cell] > 0)
            && !(self.in_zone[cell] && self.is_closed_in(now.round))
    }

    /// Whoever is next, which is the same player again once nobody else is left.
    fn next_alive(&self, node: &Node, player: i8) -> i8 {
        let mut next = player;
        loop {
            next = if next + 1 == self.player_count { 0 } else { next + 1 };
            if next == player || node.is_alive(next) {
                return next;
            }
        }
    }

    fn is_closed_in(&self, round: u32) -> bool {
        self.zone.is_some_and(|zone| (zone.closes_at..zone.opens_at).contains(&round))
    }

    fn is_wall_in(&self, round: u32) -> bool {
        self.zone.is_some_and(|zone| zone.kind != ZoneKind::Closed) && self.is_closed_in(round)
    }

    /// Whether the zone is still to clear what is in it.
    fn is_clearing_in(&self, round: u32) -> bool {
        self.zone.is_some_and(|zone| zone.kind == ZoneKind::Clear && round < zone.closes_at)
    }

    // --- What a board is worth

    /// Like `rate_board`, except that cells are not in danger if it is their owner's turn next.
    fn rate(&self, node: &Node, view: View) -> f64 {
        if !node.is_alive(view.player) {
            -WIN
        } else if self.next_alive(node, view.player) == view.player {
            WIN
        } else {
            f64::from(self.rate_cells(node, view))
        }
    }

    /// The same while the game goes on.
    fn rate_cells(&self, node: &Node, view: View) -> i32 {
        let is_clearing = self.is_clearing_in(view.round);
        let mut is_all_doomed = is_clearing;
        let mut score = 0;
        for cell in self.all_cells() {
            let owner = node.owners[cell];
            if owner == NOBODY || (is_clearing && self.in_zone[cell]) {
                continue;
            }
            is_all_doomed &= owner != view.player;
            score += self.rate_cell(node, cell, view);
        }
        if is_all_doomed { score - ALL_DOOMED } else { score }
    }

    fn rate_cell(&self, node: &Node, cell: usize, view: View) -> i32 {
        let owner = node.owners[cell];
        let count = i32::from(node.counts[cell]);
        if owner != view.player {
            return if owner == NOBODY { 0 } else { -count };
        }
        let mass = i32::from(node.masses[cell]);
        let mut threats = 0;
        let is_wall = self.is_wall_in(view.round);
        if view.next != view.player && !(is_wall && self.in_zone[cell]) {
            for from in self.grid.neighbors(cell).iter().map(|&from| usize::from(from)) {
                let other = node.owners[from];
                if other != view.player && other != NOBODY && !node.is_quiet(from) {
                    threats += i32::from(!(is_wall && self.in_zone[from]));
                }
            }
        }
        if threats > 0 {
            return count - threats * (5 - mass);
        }
        count + 4 - mass + if count >= mass - 1 { 2 } else { 0 }
    }

    /// What a ball of `mover` that sets nothing off adds to `rate_cells`.
    fn rate_ball(&self, node: &mut Node, cell: usize, mover: i8, view: View) -> i32 {
        let is_own = mover == view.player;
        // An opponent's ball only matters to the cells around it once its cell is about to explode.
        if !is_own && node.counts[cell] + 2 < node.masses[cell] {
            return -1;
        }
        let rate_around = |node: &Node| {
            let mut score = self.rate_cell(node, cell, view);
            if !is_own {
                for &next in self.grid.neighbors(cell) {
                    score += self.rate_cell(node, usize::from(next), view);
                }
            }
            score
        };
        let owner = node.owners[cell];
        let before = rate_around(node);
        node.owners[cell] = mover;
        node.counts[cell] += 1;
        let after = rate_around(node);
        node.owners[cell] = owner;
        node.counts[cell] -= 1;
        after - before
    }
}
