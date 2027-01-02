//! What a game is worth to an AI player, from docs/design/3-ai.md.

use crate::rules::Game;
use crate::types::{MAX_SAVED, ZoneKind};

/// Beyond anything that a board can be worth.
pub const WIN: f64 = 1e6;
/// Having nothing outside a zone that is about to clear.
pub const ALL_DOOMED: i32 = 500;
/// What a saved power-up is worth, and to players who look ahead.
pub const SAVED_VALUE: f64 = 6.0;
pub const SAVED_VALUE_AHEAD: f64 = 25.0;

/// Whether one more ball would make a cell explode.
pub fn is_primed(game: &Game, cell: usize) -> bool {
    usize::from(game.cells[cell].count) + 1 >= game.critical_mass(cell)
}

/// From how many neighbours an opponent could take this cell on their next turn.
pub fn count_threats(game: &Game, cell: usize, player: u8) -> i32 {
    if game.is_wall(cell) {
        return 0;
    }
    let is_threat = |&next: &usize| {
        let owner = game.cells[next].owner;
        owner.is_some_and(|owner| owner != player) && is_primed(game, next) && !game.is_wall(next)
    };
    game.grid.neighbors(cell).iter().map(|&next| usize::from(next)).filter(is_threat).count() as i32
}

/// Assumes that an opponent moves next.
pub fn rate_board(game: &Game, player: u8) -> i32 {
    let clearing = game.party.as_ref().and_then(|party| {
        party.zone.as_ref().filter(|zone| zone.kind == ZoneKind::Clear && party.round < zone.closes_at)
    });
    let mut is_all_doomed = clearing.is_some();
    let mut score = 0;
    for cell in game.all_cells() {
        let Some(owner) = game.cells[cell].owner else { continue };
        if clearing.is_some_and(|zone| game.is_in(&zone.area, cell)) {
            continue;
        }
        let count = i32::from(game.cells[cell].count);
        if owner != player {
            score -= count;
            continue;
        }
        is_all_doomed = false;
        let mass = game.critical_mass(cell) as i32;
        let threats = count_threats(game, cell, player);
        score += if threats > 0 {
            count - threats * (5 - mass)
        } else {
            count + 4 - mass + if is_primed(game, cell) { 2 } else { 0 }
        };
    }
    if is_all_doomed { score - ALL_DOOMED } else { score }
}

pub fn rate_party(game: &Game, player: u8, saved_value: f64) -> f64 {
    let Some(party) = &game.party else { return 0.0 };
    let bar = &party.bars[usize::from(player)];
    // A full bar is as good as a saved power-up if there is room for it.
    let is_full = bar.offer.is_some();
    let power_ups = (bar.saved.len() + usize::from(is_full)).min(MAX_SAVED);
    let is_own = |cell: u8| game.cells[usize::from(cell)].owner == Some(player);
    let crates = party.crates.iter().filter(|item| item.is_locked && is_own(item.cell)).count();
    let points = if is_full { 0 } else { bar.points };
    power_ups as f64 * saved_value + crates as f64 * 5.0 + f64::from(points) * 0.25
}

pub fn rate_game(game: &Game, player: u8) -> f64 {
    if game.winner == Some(player) {
        WIN
    } else if game.is_out(player) {
        -WIN
    } else {
        f64::from(rate_board(game, player)) + rate_party(game, player, SAVED_VALUE)
    }
}
