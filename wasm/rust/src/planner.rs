//! How the strongest AI players decide, from docs/design/3-ai.md.

use crate::random::Random;
use crate::rules::Game;
use crate::scoring::{SAVED_VALUE, WIN, is_primed, rate_party};
use crate::types::*;

/// How much better a board has to be to make winning more likely.
const STRENGTH_WEIGHT: f64 = 0.05;
/// How much to go by what an action does right away when choosing which to look at. Higher is less.
const PRIOR_SPREAD: f64 = 0.4;
/// Nobody looks this far ahead.
const MAX_STEPS: usize = 200;
/// A ball, Double, Fuse, Steal and Shield for every cell, and the rest.
const MAX_ACTIONS: usize = 5 * MAX_CELLS + 2 * MAX_PLAYERS + 1;

/// e to the power of `x`, for numbers up to 0. Close enough, and the same in every language.
fn exponential(x: f64) -> f64 {
    let mut power = 1.0 + x.max(-700.0) / 1024.0;
    for _ in 0..10 {
        power *= power;
    }
    power
}

/// How likely everyone is to win.
type Chances = [f64; MAX_PLAYERS];

fn estimate(game: &Game) -> Chances {
    let mut chances = [0.0; MAX_PLAYERS];
    if let Some(winner) = game.winner {
        chances[usize::from(winner)] = 1.0;
        return chances;
    }

    let zone = game.party.as_ref().and_then(|party| party.zone.as_ref().map(|zone| (zone, party.round)));
    let clearing = zone.filter(|(zone, round)| zone.kind == ZoneKind::Clear && *round < zone.closes_at);
    let is_wall = |cell: usize| zone.is_some() && game.is_wall(cell);
    let mut is_alive = game.has_moved.map(|has_moved| !has_moved);
    let mut strengths = [0; MAX_PLAYERS];
    for cell in game.all_cells() {
        let Some(owner) = game.cells[cell].owner else { continue };
        is_alive[usize::from(owner)] = true;
        if clearing.is_some_and(|(zone, _)| game.is_in(&zone.area, cell)) {
            continue;
        }
        let count = i32::from(game.cells[cell].count);
        let mass = game.critical_mass(cell) as i32;
        let mut threats = 0;
        // Whoever moves next can still do something about it.
        if owner != game.current && !is_wall(cell) {
            for next in game.grid.neighbors(cell).iter().map(|&next| usize::from(next)) {
                let is_enemy = game.cells[next].owner.is_some_and(|other| other != owner);
                threats += i32::from(is_enemy && is_primed(game, next) && !is_wall(next));
            }
        }
        strengths[usize::from(owner)] += if threats > 0 {
            count - threats * (5 - mass)
        } else {
            count + 4 - mass + if count >= mass - 1 { 2 } else { 0 }
        };
    }

    let alive = (0..game.player_count).filter(|&player| is_alive[player]);
    let mut best = -WIN;
    for player in alive.clone() {
        chances[player] = f64::from(strengths[player]) + rate_party(game, player as u8, SAVED_VALUE);
        best = best.max(chances[player]);
    }
    let mut total = 0.0;
    for player in alive {
        chances[player] = exponential((chances[player] - best) * STRENGTH_WEIGHT);
        total += chances[player];
    }
    chances.map(|chance| chance / total)
}

/// Something to do at some point ahead, and what trying it out has shown.
#[derive(Clone, Copy)]
struct Node {
    /// Where the actions after it start, or 0 while those are not known.
    first: u32,
    visits: u32,
    /// The chances of `player` after it, added up over all visits.
    total: f32,
    /// How promising it looked at first. Those of all actions to choose from add up to 1.
    prior: f32,
    count: u16,
    kind: u8,
    target: u8,
    player: u8,
}

impl Node {
    fn new(action: Action, player: u8) -> Node {
        let (kind, target) = action.to_numbers();
        Node { first: 0, visits: 0, total: 0.0, prior: 0.0, count: 0, kind: kind as u8, target: target as u8, player }
    }

    fn action(&self) -> Action {
        Action::from_numbers(self.kind.into(), self.target.into()).expect("made from an action")
    }

    fn children(&self) -> std::ops::Range<usize> {
        self.first as usize..self.first as usize + usize::from(self.count)
    }
}

/// Plays the game on from here many times, and remembers what came of each action. The next time, it
/// tries those more often that turned out well for whoever chose them. So it looks far ahead where
/// it matters, and everyone is out for themselves.
struct Planner<'a> {
    game: &'a Game,
    random: &'a mut Random,
    effort_left: i32,
    nodes: Vec<Node>,
    waves: Waves,
}

/// `effort` is how many actions and explosions to try out.
pub fn plan_action(game: &Game, effort: i32, random: &mut Random) -> Action {
    // Every node costs at least 1 effort, except for what goes over it at the end.
    let nodes = Vec::with_capacity(effort as usize + 2 * MAX_ACTIONS);
    Planner { game, random, effort_left: effort, nodes, waves: Waves::default() }.run()
}

impl Planner<'_> {
    fn run(mut self) -> Action {
        self.nodes.push(Node::new(Action::Hint, self.game.current));
        let chances = self.expand(0, self.game);
        let choices = self.nodes[0].children();
        if choices.len() > 1 && chances[usize::from(self.game.current)] < 1.0 {
            while self.effort_left > 0 {
                self.try_out();
            }
        }

        // Before anything was tried out, or with a win at hand, what looks best right away.
        let mut best = choices.start;
        for i in choices {
            let (node, other) = (&self.nodes[i], &self.nodes[best]);
            if node.visits > other.visits || (node.visits == other.visits && node.prior > other.prior) {
                best = i;
            }
        }
        self.nodes[best].action()
    }

    fn play(&mut self, game: &mut Game, action: Action) {
        game.play(action, &mut self.waves);
        self.effort_left -= 1 + self.waves.exploded as i32;
    }

    fn try_out(&mut self) {
        let mut state = self.imagine();
        let mut path: List<u32, MAX_STEPS> = List::new(0);
        let mut at = 0;
        let chances = loop {
            if state.winner.is_some() || path.len() == MAX_STEPS {
                break estimate(&state);
            }
            if self.nodes[at].first == 0 {
                break self.expand(at, &state);
            }
            let Some(next) = self.select(&self.nodes[at], &state) else { break estimate(&state) };
            self.play(&mut state, self.nodes[next].action());
            path.push(next as u32);
            at = next;
        };
        self.nodes[0].visits += 1;
        for &i in path.iter() {
            let node = &mut self.nodes[i as usize];
            node.visits += 1;
            node.total += chances[usize::from(node.player)] as f32;
        }
    }

    /// The game with other luck each time, and guessing what others have. Nobody can know either.
    fn imagine(&mut self) -> Game {
        let mut state = *self.game;
        let Some(party) = &mut state.party else { return state };
        let last = PowerUp::ALL.len() - 1;
        party.random.state = (self.random.next() * 4_294_967_296.0) as u32;
        for player in (0..self.game.player_count).filter(|&player| player != usize::from(self.game.current)) {
            let bar = &mut party.bars[player];
            for saved in bar.saved.iter_mut() {
                *saved = PowerUp::ALL[self.random.draw(0, last)];
            }
            if bar.offer.is_some() {
                let (first, second) = (self.random.draw(0, last), self.random.draw(0, last - 1));
                let second = second + usize::from(second >= first);
                bar.offer = Some((PowerUp::ALL[first], PowerUp::ALL[second]));
            }
        }
        state
    }

    /// What to try next: what went well so far, or looked promising and was not tried much.
    fn select(&self, from: &Node, state: &Game) -> Option<usize> {
        let choices = &self.nodes[from.children()];
        let total: f64 = choices.iter().fold(0.0, |total, node| total + f64::from(node.total));
        let average = if from.visits > 0 { total / f64::from(from.visits) } else { 0.5 };
        let curiosity = f64::from(from.visits + 1).sqrt();
        let mut highest = -1.0;
        let mut best = None;
        for (i, node) in from.children().zip(choices) {
            // In a Party game, luck can have gone another way than when these were listed.
            if state.party.is_some() && !is_allowed(state, node) {
                continue;
            }
            let value = if node.visits > 0 { f64::from(node.total) / f64::from(node.visits) } else { average };
            let value = value + curiosity * f64::from(node.prior) / f64::from(1 + node.visits);
            if value > highest {
                highest = value;
                best = Some(i);
            }
        }
        best
    }

    /// Lists what to do next and tries each once. Returns the chances after the best of them.
    fn expand(&mut self, at: usize, state: &Game) -> Chances {
        let first = self.nodes.len();
        self.list_actions(state);
        let me = usize::from(state.current);
        let mut best = [0.0; MAX_PLAYERS];
        let mut highest = -1.0;
        let mut own: List<f64, MAX_ACTIONS> = List::new(0.0);
        for i in first..self.nodes.len() {
            let mut after = *state;
            self.play(&mut after, self.nodes[i].action());
            let result = estimate(&after);
            own.push(result[me]);
            if result[me] > highest {
                highest = result[me];
                best = result;
            }
        }
        let mut total = 0.0;
        for chance in own.iter_mut() {
            *chance = exponential((*chance - highest) / PRIOR_SPREAD);
            total += *chance;
        }
        for (node, chance) in self.nodes[first..].iter_mut().zip(own.iter()) {
            node.prior = (chance / total) as f32;
        }
        self.nodes[at].count = (self.nodes.len() - first) as u16;
        self.nodes[at].first = first as u32;
        best
    }

    fn list_actions(&mut self, state: &Game) {
        let player = state.current;
        let nodes = &mut self.nodes;
        if state.party.is_some() {
            if let Some((first, second)) = state.open_offer() {
                nodes.extend([first, second].map(|power_up| Node::new(Action::Pick(power_up), player)));
                return;
            }
            for &power_up in PowerUp::ALL.iter().filter(|&&power_up| state.can_use(power_up)) {
                let targets = match power_up {
                    PowerUp::Scatter => 1,
                    PowerUp::Grounded | PowerUp::Skip => state.player_count,
                    _ => state.grid.size * state.grid.size,
                };
                let targets = (0..targets).filter(|&target| state.can_aim(power_up, target));
                nodes.extend(targets.map(|target| Node::new(Action::Use(power_up, target), player)));
            }
        }
        let cells = state.all_cells().filter(|&cell| state.can_place(cell));
        nodes.extend(cells.map(|cell| Node::new(Action::Place(cell), player)));
    }
}

fn is_allowed(state: &Game, node: &Node) -> bool {
    if node.player != state.current {
        return false;
    }
    let offer = state.open_offer();
    match node.action() {
        Action::Place(cell) => state.can_place(cell),
        Action::Pick(power_up) => offer.is_some_and(|(first, second)| first == power_up || second == power_up),
        Action::Use(power_up, target) => {
            offer.is_none() && state.can_use(power_up) && state.can_aim(power_up, target)
        }
        _ => false,
    }
}
