//! What JavaScript can call. The README next to this folder describes it.

mod ai;
mod board;
mod planner;
mod random;
mod rules;
mod scoring;
mod search;
mod session;
mod types;

use std::cell::RefCell;

use board::Grid;
use random::Random;
use rules::Game;
use search::{Limits, search_move};
use session::Session;
use types::*;

const BUFFER_SIZE: usize = 4096;

/// The reaction that goes on behind the results.
struct Chain {
    game: Game,
    wave: CellList,
}

struct State {
    session: Session,
    chain: Chain,
    /// Where AI players get their random numbers.
    luck: Random,
    /// What both sides read and write.
    buffer: Box<[i32; BUFFER_SIZE]>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::new());
}

fn with_state<T>(run: impl FnOnce(&mut State) -> T) -> T {
    STATE.with_borrow_mut(run)
}

/// Writes numbers to the buffer, one after the other.
struct Writer<'a> {
    buffer: &'a mut [i32; BUFFER_SIZE],
    count: usize,
}

impl Writer<'_> {
    fn new(buffer: &mut [i32; BUFFER_SIZE]) -> Writer<'_> {
        Writer { buffer, count: 0 }
    }

    fn add<const N: usize>(&mut self, values: [i32; N]) {
        self.buffer[self.count..self.count + N].copy_from_slice(&values);
        self.count += N;
    }
}

impl State {
    fn new() -> State {
        let game = Game::new(5, Shape::Square, 2, 0);
        State {
            session: Session::new(game),
            chain: Chain { game, wave: List::new(0) },
            luck: Random { state: 0 },
            buffer: Box::new([0; BUFFER_SIZE]),
        }
    }

    fn write_state(&mut self) -> usize {
        let game = &self.session.game;
        let mut out = Writer::new(&mut self.buffer);
        let winner = game.winner.map_or(-1, i32::from);
        let has_moved = (0..).zip(&game.has_moved).map(|(player, &has_moved)| i32::from(has_moved) << player);
        out.add([game.current.into(), game.mover.into(), winner, has_moved.sum()]);
        for cell in 0..game.grid.size * game.grid.size {
            out.add([pack_cell(game.grid.exists[cell], &game.cells[cell])]);
        }
        out.add([game.party.is_some().into()]);
        if let Some(party) = &game.party {
            write_party(&mut out, party, game.player_count);
        }
        out.count
    }
}

fn pack_cell(exists: bool, cell: &Cell) -> i32 {
    if !exists {
        return 7;
    }
    let special = match cell.special {
        Special::Normal => 0,
        special => (special as i32) << 3 | i32::from(cell.left) << 5,
    };
    cell.owner.map_or(6, i32::from) | special | i32::from(cell.count) << 8
}

fn write_party(out: &mut Writer, party: &Party, player_count: usize) {
    let to_number = |power_up: Option<PowerUp>| power_up.map_or(-1, |power_up| power_up as i32);
    let options = &party.options;
    out.add([options.has_crates.into(), options.zones as i32, options.has_special_cells.into()]);
    out.add([options.stack_size as i32, options.uses_per_turn as i32]);
    out.add([options.has_catch_up.into(), options.trailing as i32]);
    out.add([party.random.state, party.round, party.turns_left].map(|value| value as i32));
    out.add([party.used as i32, party.clears_left as i32]);
    match party.zone {
        None => out.add([ZoneChoice::None as i32, 0, 0, 0, 0, 0, 0]),
        Some(Zone { kind, area, closes_at, opens_at }) => {
            out.add([kind as i32 + ZoneChoice::Closed as i32]);
            out.add([area.x, area.y, area.width, area.height].map(i32::from));
            out.add([closes_at as i32, opens_at as i32]);
        }
    }
    for bar in &party.bars[..player_count] {
        out.add([bar.points as i32, bar.quiet_turns as i32, bar.skipped as i32]);
        out.add([bar.offer.map(|(first, _)| first), bar.offer.map(|(_, second)| second)].map(to_number));
        out.add([0, 1, 2].map(|i| to_number(bar.saved.get(i).copied())));
    }
    out.add([party.crates.len() as i32]);
    party.crates.iter().for_each(|item| out.add([item.cell.into(), item.is_locked.into()]));
    out.add([party.shields.len() as i32]);
    party.shields.iter().for_each(|shield| out.add([shield.cell.into(), shield.player.into()]));
    for players in [&*party.grounded, &*party.missed] {
        out.add([players.len() as i32]);
        players.iter().for_each(|&player| out.add([player.into()]));
    }
}

/// Reads numbers from the buffer, one after the other.
struct Reader<'a> {
    numbers: std::slice::Iter<'a, i32>,
}

impl Reader<'_> {
    fn next(&mut self) -> i32 {
        *self.numbers.next().expect("a longer state")
    }

    fn next_player(&mut self) -> Option<u8> {
        u8::try_from(self.next()).ok()
    }

    fn next_power_up(&mut self) -> Option<PowerUp> {
        PowerUp::from_number(self.next())
    }

    fn next_bool(&mut self) -> bool {
        self.next() != 0
    }
}

fn read_cell(packed: i32) -> Cell {
    Cell {
        owner: Some(packed & 7).filter(|&owner| owner < 6).map(|owner| owner as u8),
        special: [Special::Normal, Special::Unstable, Special::Sturdy, Special::Block][(packed >> 3 & 3) as usize],
        left: (packed >> 5 & 7) as u8,
        count: (packed >> 8) as u16,
    }
}

/// All but the seed, which is 0 until it is known.
fn read_options(input: &mut Reader) -> PartyOptions {
    PartyOptions {
        seed: 0,
        has_crates: input.next_bool(),
        zones: ZoneChoice::from_number(input.next()).expect("unknown zones"),
        has_special_cells: input.next_bool(),
        stack_size: input.next() as usize,
        uses_per_turn: input.next() as usize,
        has_catch_up: input.next_bool(),
        trailing: input.next() as u32,
    }
}

fn read_party(input: &mut Reader, game: &mut Game) {
    let options = read_options(input);
    game.start_party(PartyOptions { seed: input.next() as u32, ..options });
    let Some(party) = &mut game.party else { return };
    party.round = input.next() as u32;
    party.turns_left = input.next() as u32;
    party.used = input.next() as usize;
    party.clears_left = input.next() as u32;

    let kind = match ZoneChoice::from_number(input.next()) {
        Some(ZoneChoice::Closed) => Some(ZoneKind::Closed),
        Some(ZoneChoice::Clear) => Some(ZoneKind::Clear),
        Some(ZoneChoice::Freeze) => Some(ZoneKind::Freeze),
        _ => None,
    };
    let [x, y, width, height] = [0; 4].map(|_| input.next() as u8);
    let [closes_at, opens_at] = [0; 2].map(|_| input.next() as u32);
    party.zone = kind.map(|kind| Zone { kind, area: Area { x, y, width, height }, closes_at, opens_at });
    for bar in &mut party.bars[..game.player_count] {
        bar.points = input.next() as u32;
        bar.quiet_turns = input.next() as u32;
        bar.skipped = Skipped::from_number(input.next()).expect("unknown skip");
        let [first, second] = [0; 2].map(|_| input.next_power_up());
        bar.offer = first.zip(second);
        for power_up in [0; MAX_SAVED].map(|_| input.next_power_up()).into_iter().flatten() {
            bar.saved.push(power_up);
        }
    }
    for _ in 0..input.next() {
        party.crates.push(Crate { cell: input.next() as u8, is_locked: input.next_bool() });
    }
    for _ in 0..input.next() {
        party.shields.push(Shield { cell: input.next() as u8, player: input.next() as u8 });
    }
    for _ in 0..input.next() {
        party.grounded.push(input.next() as u8);
    }
    for _ in 0..input.next() {
        party.missed.push(input.next() as u8);
    }
}

fn to_shape(number: i32) -> Shape {
    Shape::from_number(number).expect("an unknown shape")
}

// --- Playing

#[unsafe(export_name = "getBuffer")]
extern "C" fn get_buffer() -> *const i32 {
    with_state(|state| state.buffer.as_ptr())
}

#[unsafe(export_name = "start")]
extern "C" fn start(size: i32, shape: i32, players: i32, first: i32) {
    let game = Game::new(size as usize, to_shape(shape), players as usize, first as u8);
    with_state(|state| state.session.begin(game));
}

/// The options are in the buffer, in the same order as `writeState` has them.
#[unsafe(export_name = "startParty")]
extern "C" fn start_party(seed: u32) {
    with_state(|State { session, buffer, .. }| {
        let options = read_options(&mut Reader { numbers: buffer.iter() });
        let mut game = session.game;
        game.start_party(PartyOptions { seed, ..options });
        session.begin(game);
    });
}

#[unsafe(export_name = "play")]
extern "C" fn play(kind: i32, target: i32) -> i32 {
    let Some(action) = Action::from_numbers(kind, target) else { return 0 };
    with_state(|state| state.session.play(action).into())
}

#[unsafe(export_name = "playAll")]
extern "C" fn play_all(count: i32) -> i32 {
    with_state(|State { session, buffer, .. }| {
        let actions = buffer.chunks_exact(2).take(count as usize);
        let is_allowed = |numbers: &&[i32]| {
            Action::from_numbers(numbers[0], numbers[1]).is_some_and(|action| session.play(action))
        };
        actions.take_while(is_allowed).count() as i32
    })
}

#[unsafe(export_name = "undo")]
extern "C" fn undo(people: u32) -> i32 {
    with_state(|state| state.session.undo(people).into())
}

// --- AI players

/// For repeatable choices.
#[unsafe(export_name = "setLuck")]
extern "C" fn set_luck(seed: u32) {
    with_state(|state| state.luck.state = seed);
}

/// The kind of action, plus 16 times its target.
#[unsafe(export_name = "chooseAction")]
extern "C" fn choose_action(level: i32) -> i32 {
    let level = Level::from_number(level).expect("an unknown level");
    with_state(|State { session, luck, .. }| {
        let (kind, target) = ai::choose_action(&session.game, level, luck).to_numbers();
        kind | target << 4
    })
}

/// The same for a grandmaster who thinks for shorter or longer.
#[unsafe(export_name = "planAction")]
extern "C" fn plan_action(effort: i32) -> i32 {
    with_state(|State { session, luck, .. }| {
        let (kind, target) = planner::plan_action(&session.game, effort, luck).to_numbers();
        kind | target << 4
    })
}

/// The best cell for right now, without power-ups or looking ahead.
#[unsafe(export_name = "chooseMove")]
extern "C" fn choose_move() -> i32 {
    with_state(|State { session, luck, .. }| ai::choose_move(&session.game, luck) as i32)
}

/// What the best move is worth when looking ahead. Shows differences that choices would hide.
#[unsafe(export_name = "rateBestMove")]
extern "C" fn rate_best_move(turns: i32, effort: i32) -> f64 {
    let limits = Limits { turns: turns as usize, effort };
    with_state(|State { session, luck, .. }| {
        search_move(&session.game, limits, luck).map_or(0.0, |best| best.score)
    })
}

// --- Reading

#[unsafe(export_name = "writeState")]
extern "C" fn write_state() -> i32 {
    with_state(|state| state.write_state() as i32)
}

/// Goes on from a state that `writeState` could have written. What led to it is not known.
#[unsafe(export_name = "readState")]
extern "C" fn read_state(size: i32, shape: i32, players: i32) {
    with_state(|State { session, buffer, .. }| {
        let mut input = Reader { numbers: buffer.iter() };
        let mut game = Game::new(size as usize, to_shape(shape), players as usize, input.next() as u8);
        game.mover = input.next() as u8;
        game.winner = input.next_player();
        let has_moved = input.next();
        for (player, moved) in game.has_moved.iter_mut().enumerate() {
            *moved = has_moved >> player & 1 == 1;
        }
        for cell in &mut game.cells[..(size * size) as usize] {
            *cell = read_cell(input.next());
        }
        if input.next_bool() {
            read_party(&mut input, &mut game);
        }
        session.begin(game);
    });
}

#[unsafe(export_name = "getActionCount")]
extern "C" fn get_action_count() -> i32 {
    with_state(|state| state.session.action_count() as i32)
}

/// Where the last action made balls appear, if it was a power-up.
#[unsafe(export_name = "writeLanded")]
extern "C" fn write_landed() -> i32 {
    with_state(|State { session, buffer, .. }| {
        let mut out = Writer::new(buffer);
        session.waves.landed.iter().for_each(|&cell| out.add([cell.into()]));
        out.count as i32
    })
}

#[unsafe(export_name = "writeBoard")]
extern "C" fn write_board(size: i32, shape: i32) -> i32 {
    with_state(|state| {
        let grid = Grid::find(size as usize, to_shape(shape));
        let mut out = Writer::new(&mut state.buffer);
        for cell in 0..grid.size * grid.size {
            let neighbors = grid.neighbors(cell);
            out.add([neighbors.len() as i32]);
            out.add([0, 1, 2, 3].map(|i| neighbors.get(i).map_or(-1, |&next| next.into())));
        }
        for area in &grid.areas {
            out.add([area.x, area.y, area.width, area.height].map(i32::from));
        }
        out.count as i32
    })
}

#[unsafe(export_name = "writeScores")]
extern "C" fn write_scores() -> i32 {
    with_state(|State { session, buffer, .. }| {
        let mut out = Writer::new(buffer);
        for score in &session.find_scores()[..session.game.player_count] {
            out.add([score.points, score.wins, score.chain, score.captures].map(|value| value as i32));
            out.add([score.comeback.map_or(-1, |percent| percent as i32)]);
        }
        out.count as i32
    })
}

#[unsafe(export_name = "getWaves")]
extern "C" fn get_waves() -> *const u16 {
    with_state(|state| state.session.waves.log.as_ptr())
}

#[unsafe(export_name = "getWavesLength")]
extern "C" fn get_waves_length() -> i32 {
    with_state(|state| state.session.waves.log.len() as i32)
}

// --- The reaction that goes on behind the results

impl Chain {
    fn new(game: Game) -> Chain {
        let mut wave = List::new(0);
        for &cell in game.grid.cells.iter().filter(|&&cell| game.is_full(usize::from(cell))) {
            wave.push(cell);
        }
        Chain { game, wave }
    }
}

#[unsafe(export_name = "startChain")]
extern "C" fn start_chain() {
    with_state(|state| state.chain = Chain::new(state.session.game));
}

/// A board full of player 0's balls, with this many more or less than make a cell explode.
#[unsafe(export_name = "startFullChain")]
extern "C" fn start_full_chain(size: i32, shape: i32, extra: i32) {
    let mut game = Game::new(size as usize, to_shape(shape), 2, 0);
    for cell in game.grid.cells.iter().map(|&cell| usize::from(cell)) {
        game.cells[cell].owner = Some(0);
        game.cells[cell].count = (game.critical_mass(cell) as i32 + extra) as u16;
    }
    with_state(|state| state.chain = Chain::new(game));
}

/// Plays some waves, and returns how many cells exploded. They replace those of the last action.
#[unsafe(export_name = "playChain")]
extern "C" fn play_chain(count: i32) -> i32 {
    with_state(|State { session, chain, .. }| {
        session.waves.clear();
        for _ in 0..count {
            let Some(&first) = chain.wave.first() else { break };
            let player = chain.game.cells[usize::from(first)].owner.unwrap_or(0);
            chain.game.explode(&mut chain.wave, player, &mut session.waves);
        }
        session.waves.exploded as i32
    })
}
