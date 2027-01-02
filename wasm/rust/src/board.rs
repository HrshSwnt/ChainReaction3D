//! Where a board has cells, and which of them touch.

use std::cell::OnceCell;

use crate::types::{Area, CellList, List, MAX_CELLS, MAX_SIZE, Shape};

pub struct Grid {
    pub size: usize,
    pub cells: CellList,
    pub exists: [bool; MAX_CELLS],
    neighbors: [List<u8, 4>; MAX_CELLS],
    /// Every rectangle that a zone can take.
    pub areas: Vec<Area>,
}

impl Grid {
    pub fn neighbors(&self, cell: usize) -> &[u8] {
        &self.neighbors[cell]
    }

    /// Worked out once for each board, and kept from then on.
    pub fn find(size: usize, shape: Shape) -> &'static Grid {
        thread_local! {
            static KNOWN: [[OnceCell<&'static Grid>; MAX_SIZE + 1]; 8] = const {
                [const { [const { OnceCell::new() }; MAX_SIZE + 1] }; 8]
            };
        }
        KNOWN.with(|known| {
            *known[shape as usize][size].get_or_init(|| Box::leak(Box::new(Grid::build(size, shape))))
        })
    }

    fn build(size: usize, shape: Shape) -> Grid {
        let mut grid = Grid {
            size,
            cells: List::new(0),
            exists: [false; MAX_CELLS],
            neighbors: [List::new(0); MAX_CELLS],
            areas: Vec::new(),
        };
        for cell in 0..size * size {
            if is_part_of(shape, size, cell % size, cell / size) {
                grid.exists[cell] = true;
                grid.cells.push(cell as u8);
            }
        }
        for cell in grid.cells.iter().map(|&cell| usize::from(cell)) {
            for next in touching(shape, size, cell % size, cell / size) {
                if grid.exists[next] {
                    grid.neighbors[cell].push(next as u8);
                }
            }
        }
        grid.areas = find_areas(&grid);
        grid
    }
}

fn is_part_of(shape: Shape, size: usize, x: usize, y: usize) -> bool {
    let last = size - 1;
    let middle = last / 2;
    match shape {
        Shape::Square | Shape::Fold => true,
        Shape::L => x <= middle || y >= middle,
        Shape::Ring => x.min(y).min(last - x).min(last - y) < 2,
        Shape::Cross => {
            let arm = size / 3;
            (arm..=last - arm).contains(&x) || (arm..=last - arm).contains(&y)
        }
        Shape::Diamond => x.abs_diff(middle) + y.abs_diff(middle) <= middle + 1,
        Shape::Bridge => {
            let width = (middle - 1).max(2);
            x < width || x > last - width || y == middle
        }
        Shape::Corner => y <= middle || x < middle,
    }
}

/// The places next to a cell, which can be gaps.
fn touching(shape: Shape, size: usize, x: usize, y: usize) -> impl Iterator<Item = usize> {
    let middle = (size - 1) / 2;
    let is_corner = shape == Shape::Corner;
    let at = move |x: usize, y: usize| y * size + x;
    [
        (x > 0).then(|| at(x - 1, y)),
        (x + 1 < size).then(|| at(x + 1, y)),
        (y > 0).then(|| at(x, y - 1)),
        (y + 1 < size).then(|| at(x, y + 1)),
        // Two sides of the cube that only touch once it is folded.
        (is_corner && x + 1 == middle && y > middle).then(|| at(y, middle)),
        (is_corner && y == middle && x > middle).then(|| at(middle - 1, x)),
    ]
    .into_iter()
    .flatten()
}

fn find_areas(grid: &Grid) -> Vec<Area> {
    let size = grid.size;
    let mut areas = Vec::new();
    for x in 0..size {
        for y in 0..size {
            for width in 2..=size - x {
                for height in 2..=size - y {
                    let inside = (y..y + height)
                        .flat_map(|row| (x..x + width).map(move |column| row * size + column))
                        .filter(|&cell| grid.exists[cell])
                        .count();
                    let share = inside as f64 / grid.cells.len() as f64;
                    if (0.25..=0.4).contains(&share) {
                        let [x, y, width, height] = [x, y, width, height].map(|side| side as u8);
                        areas.push(Area { x, y, width, height });
                    }
                }
            }
        }
    }
    areas
}
