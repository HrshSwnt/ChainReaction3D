//! A game and everything that was done in it, for undoing and for the score.

use crate::rules::Game;
use crate::types::{Action, MAX_PLAYERS, PowerUp, Waves};

struct PlayedAction {
    action: Action,
    mover: u8,
}

/// What someone gets for a finished game, and what they did in it that can earn an award.
#[derive(Clone, Copy, Default)]
pub struct Score {
    pub points: u32,
    pub wins: u32,
    pub chain: u32,
    pub captures: u32,
    /// The smallest percentage of the balls that the winner ever fell back to.
    pub comeback: Option<u32>,
}

pub struct Session {
    first: Game,
    pub game: Game,
    log: Vec<PlayedAction>,
    pub waves: Waves,
}

impl Session {
    pub fn new(game: Game) -> Session {
        Session { first: game, game, log: Vec::new(), waves: Waves::default() }
    }

    /// Starts over, without giving back any memory.
    pub fn begin(&mut self, game: Game) {
        self.first = game;
        self.game = game;
        self.log.clear();
        self.waves.clear();
    }

    pub fn action_count(&self) -> usize {
        self.log.len()
    }

    pub fn play(&mut self, action: Action) -> bool {
        if action == Action::Hint && self.has_hint() {
            return false;
        }
        let mover = self.game.mover;
        let is_allowed = self.game.play(action, &mut self.waves);
        if is_allowed {
            self.log.push(PlayedAction { action, mover });
        }
        is_allowed
    }

    /// A hint lasts until whoever asked for it has placed their ball.
    fn has_hint(&self) -> bool {
        self.log
            .iter()
            .rev()
            .take_while(|played| {
                let is_before_ball = matches!(played.action, Action::Hint | Action::Pick(_) | Action::Use(..));
                played.mover == self.game.mover && is_before_ball
            })
            .any(|played| played.action == Action::Hint)
    }

    fn count_hints(&self, player: u8) -> usize {
        self.log.iter().filter(|played| played.action == Action::Hint && played.mover == player).count()
    }

    /// Goes back to before the last thing that a person did. `people` has a bit for each of them.
    pub fn undo(&mut self, people: u32) -> bool {
        let is_by_person =
            |played: &PlayedAction| played.action != Action::Hint && people >> played.mover & 1 == 1;
        let Some(last) = self.log.iter().rposition(is_by_person) else { return false };

        let mover = self.log[last].mover;
        let hints = self.count_hints(mover);
        self.log.truncate(last);
        self.game = self.first;
        for played in &self.log {
            self.game.play(played.action, &mut self.waves);
        }
        self.waves.clear();
        // Otherwise undoing would give them endless hints.
        if hints > self.count_hints(mover) {
            self.play(Action::Hint);
        }
        true
    }

    /// Plays the whole game again. Only for games that are over.
    pub fn find_scores(&self) -> [Score; MAX_PLAYERS] {
        let mut scores = [Score::default(); MAX_PLAYERS];
        let mut lowest = [1.0_f64; MAX_PLAYERS];
        let mut was_out = [false; MAX_PLAYERS];
        let mut game = self.first;
        let mut waves = Waves::default();
        let count = game.player_count;

        for played in &self.log {
            // The balls are the current player's, even if the next one decides where they go.
            let score = &mut scores[usize::from(game.current)];
            game.play(played.action, &mut waves);
            score.chain = score.chain.max(waves.exploded);
            score.captures += waves.captured;
            score.captures += u32::from(matches!(played.action, Action::Use(PowerUp::Steal, _)));

            let out_before = was_out.iter().filter(|&&is_out| is_out).count() as u32;
            for player in 0..count {
                let is_out = game.is_out(player as u8);
                if is_out && !was_out[player] {
                    scores[player].points = out_before;
                }
                was_out[player] = is_out;
            }
            // Before everyone has had a turn, the first few balls say nothing about who is ahead.
            if !game.has_moved[..count].iter().all(|&has_moved| has_moved) {
                continue;
            }
            let balls: [u32; MAX_PLAYERS] = std::array::from_fn(|player| game.count_balls(player as u8));
            let total = f64::from(balls.iter().sum::<u32>());
            let alive = was_out[..count].iter().filter(|&&is_out| !is_out).count() as f64;
            for player in 0..count {
                let share = f64::from(balls[player]) / total;
                if !was_out[player] && share * alive < 0.5 {
                    lowest[player] = lowest[player].min(share);
                }
            }
        }

        if let Some(winner) = game.winner.map(usize::from) {
            let best = &mut scores[winner];
            best.points = count as u32 - 1;
            best.wins = 1;
            let part = lowest[winner];
            best.comeback = (part < 1.0).then(|| ((part * 100.0 + 0.5) as u32).max(1));
        }
        scores
    }
}
