//! What an AI player does, from docs/design/3-ai.md.

use crate::planner::plan_action;
use crate::random::Random;
use crate::rules::Game;
use crate::scoring::{WIN, count_threats, is_primed, rate_board, rate_game};
use crate::search::{Limits, search_move};
use crate::types::*;

struct Skill {
    /// The chance of noticing each possible move.
    attention: f64,
    /// None to only compare what each move does right away.
    search: Option<Limits>,
}

const EFFORT: i32 = 150_000;
/// For grandmasters.
const PLAN_EFFORT: i32 = 3_000_000;
/// How closely players who look ahead check what each way of using a power-up leads to.
const USE_SEARCH: Limits = Limits { turns: 3, effort: 40_000 };
/// What knocking out the player being moved for is worth: a lot, but less than winning.
const KNOCK_OUT: f64 = 1e5;

impl Level {
    fn skill(self) -> Skill {
        let (attention, turns) = match self {
            Level::VeryEasy => (0.04, None),
            Level::Easy => (0.25, None),
            Level::Medium => (1.0, None),
            Level::Hard => (1.0, Some(3)),
            Level::VeryHard => (1.0, Some(6)),
            // They decide in another way, except when moving for someone else.
            Level::Grandmaster => (1.0, None),
        };
        Skill { attention, search: turns.map(|turns| Limits { turns, effort: EFFORT }) }
    }
}

/// A cell or player, and how good it is to choose it.
#[derive(Clone, Copy)]
struct Choice {
    target: usize,
    score: f64,
}

/// What an AI player does next with its turn. In a Party game that can be picking or using a
/// power-up, after which it is still its turn. Only for games that are not over.
pub fn choose_action(game: &Game, level: Level, random: &mut Random) -> Action {
    // Planning is about winning. Moving for someone else is about making them lose.
    if level == Level::Grandmaster && game.mover == game.current {
        return plan_action(game, PLAN_EFFORT, random);
    }
    Player { skill: level.skill(), me: game.current, random, waves: Waves::default() }.choose(game)
}

/// The best cell for right now, without using power-ups or looking ahead.
pub fn choose_move(game: &Game, random: &mut Random) -> usize {
    let skill = Level::Medium.skill();
    let mut player = Player { skill, me: game.current, random, waves: Waves::default() };
    player.choose_move(game, &list_moves(game))
}

struct Player<'a> {
    skill: Skill,
    me: u8,
    random: &'a mut Random,
    /// What happens in games that are only tried out.
    waves: Waves,
}

impl Player<'_> {
    fn choose(&mut self, game: &Game) -> Action {
        if game.party.is_none() || game.mover != game.current {
            return self.choose_ball(game);
        }
        match game.open_offer() {
            Some(offer) => Action::Pick(self.choose_pick(game, offer)),
            None => self.choose_use(game).unwrap_or_else(|| self.choose_ball(game)),
        }
    }

    /// The options that a player with this much attention sees.
    fn notice<T>(&mut self, mut options: Vec<T>) -> Vec<T> {
        if self.skill.attention < 1.0 {
            options.retain(|_| self.random.next() < self.skill.attention);
        }
        options
    }

    // --- Placing a ball

    fn choose_ball(&mut self, game: &Game) -> Action {
        // The search is about winning. Moving for someone else is about making them lose.
        if let Some(limits) = self.skill.search
            && game.mover == game.current
        {
            let best = search_move(game, limits, self.random).expect("a move");
            return Action::Place(best.cell);
        }
        let moves = list_moves(game);
        if self.skill.attention >= 1.0 {
            return Action::Place(self.choose_move(game, &moves));
        }
        let mut noticed = self.notice(moves.clone());
        let any = moves[(self.random.next() * moves.len() as f64) as usize];
        if noticed.is_empty() {
            noticed.push(any);
        }
        Action::Place(self.choose_move(game, &noticed))
    }

    /// The best move for right now, for whoever decides it.
    fn choose_move(&mut self, game: &Game, moves: &[usize]) -> usize {
        let (mover, victim) = (game.mover, game.current);
        let is_harmful = mover != victim;
        let rate = |after: &Game| {
            let own = rate_game(after, mover);
            if !is_harmful || own.abs() == WIN {
                return own;
            }
            own - if after.is_out(victim) { -KNOCK_OUT } else { f64::from(rate_board(after, victim)) }
        };

        let imagined = without_surprises(game);
        let mut options: Vec<Choice> = moves
            .iter()
            .map(|&target| {
                let score = rate(&self.try_ball(&imagined, target));
                Choice { target, score: score + self.random.next() * 0.5 }
            })
            .collect();
        sort_choices(&mut options);
        if !is_harmful {
            return options[0].target;
        }

        // Whoever moves for someone else has their own turn next, so set that up.
        let mut best = Choice { target: options[0].target, score: f64::NEG_INFINITY };
        for &Choice { target, mut score } in options.iter().take(10) {
            let after = self.try_ball(&imagined, target);
            if after.winner.is_none() && after.current == mover {
                for cell in list_moves(&after) {
                    if is_primed(&after, cell) {
                        score = score.max(rate(&self.try_ball(&after, cell)));
                    }
                }
            }
            if score > best.score {
                best = Choice { target, score };
            }
        }
        best.target
    }

    fn try_ball(&mut self, game: &Game, cell: usize) -> Game {
        let mut after = *game;
        after.play(Action::Place(cell), &mut self.waves);
        after
    }

    // --- Power-ups

    /// Whichever power-up would help more now, even if it is too late to use it this turn.
    fn choose_pick(&mut self, game: &Game, (first, second): (PowerUp, PowerUp)) -> PowerUp {
        match self.notice(vec![first, second])[..] {
            [] => first,
            [noticed] => noticed,
            _ => {
                let value = self.rate_pick(game, first);
                if self.rate_pick(game, second) > value { second } else { first }
            }
        }
    }

    fn rate_pick(&mut self, game: &Game, power_up: PowerUp) -> f64 {
        let mut picked = *game;
        picked.play(Action::Pick(power_up), &mut self.waves);
        if let Some(party) = &mut picked.party {
            party.used = 0;
        }
        let uses = self.shortlist(&picked, power_up);
        uses.iter().fold(f64::NEG_INFINITY, |best, &target| {
            let after = self.try_use(&picked, power_up, target);
            best.max(self.foresee(&after))
        })
    }

    /// The best power-up to use now, or None if it is better to save them.
    fn choose_use(&mut self, game: &Game) -> Option<Action> {
        let mut best = None;
        let mut best_value = None;
        for &power_up in PowerUp::ALL.iter().filter(|&&power_up| game.can_use(power_up)) {
            let uses = self.shortlist(game, power_up);
            for target in self.notice(uses) {
                let highest = match best_value {
                    Some(value) => value,
                    None => self.foresee(game),
                };
                let after = self.try_use(game, power_up, target);
                let value = self.foresee(&after);
                best_value = Some(highest.max(value));
                if value > highest {
                    best = Some(Action::Use(power_up, target));
                }
            }
        }
        best
    }

    /// The most promising ways to aim a power-up, judged without looking ahead.
    fn shortlist(&mut self, game: &Game, power_up: PowerUp) -> Vec<usize> {
        let can_aim = |&target: &usize| game.can_aim(power_up, target);
        match power_up {
            PowerUp::Scatter => return Some(0).filter(can_aim).into_iter().collect(),
            PowerUp::Grounded | PowerUp::Skip => {
                // Whoever is next is the biggest danger.
                let count = game.player_count;
                let in_order = (1..=count).map(|i| (usize::from(self.me) + i) % count);
                return in_order.filter(can_aim).take(1).collect();
            }
            _ => {}
        }
        let mut options: Vec<Choice> = game
            .all_cells()
            .filter(can_aim)
            .map(|target| {
                let score = if power_up == PowerUp::Shield {
                    let is_in_danger = count_threats(game, target, self.me) > 0;
                    f64::from(game.cells[target].count) + if is_in_danger { 10.0 } else { 0.0 }
                } else {
                    rate_game(&self.try_use(game, power_up, target), self.me)
                };
                Choice { target, score: score + self.random.next() * 0.5 }
            })
            .collect();
        sort_choices(&mut options);
        options.iter().take(3).map(|option| option.target).collect()
    }

    /// Tries out a power-up with made-up luck.
    fn try_use(&mut self, game: &Game, power_up: PowerUp, target: usize) -> Game {
        let mut after = without_surprises(game);
        if let Some(party) = &mut after.party {
            party.random.state = (self.random.next() * 4_294_967_296.0) as u32;
        }
        after.play(Action::Use(power_up, target), &mut self.waves);
        after
    }

    /// How good things look after the best ball and the reply to it.
    fn foresee(&mut self, game: &Game) -> f64 {
        // A power-up can leave them without a move, which ends the turn.
        if game.current != self.me || game.winner.is_some() {
            return rate_game(game, self.me);
        }
        if self.skill.search.is_some() {
            return search_move(game, USE_SEARCH, self.random).expect("a move").score;
        }
        let mut after = without_surprises(game);
        for _ in 0..2 {
            if after.winner.is_none() {
                let cell = self.choose_move(&after, &list_moves(&after));
                after.play(Action::Place(cell), &mut self.waves);
            }
        }
        rate_game(&after, self.me)
    }
}

/// So that the AI player does not find out what luck brings next.
fn without_surprises(game: &Game) -> Game {
    let mut imagined = *game;
    if let Some(party) = &mut imagined.party {
        party.options.zones = ZoneChoice::None;
        party.options.has_special_cells = false;
    }
    imagined
}

fn list_moves(game: &Game) -> Vec<usize> {
    game.all_cells().filter(|&cell| game.can_place(cell)).collect()
}

/// Highest first. Those with the same score stay in order.
fn sort_choices(options: &mut [Choice]) {
    options.sort_by(|a, b| b.score.total_cmp(&a.score));
}
