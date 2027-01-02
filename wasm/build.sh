#!/bin/sh
# Builds the rules from C++ and from Rust into build/. The results are kept in git, so this is only
# needed after changing them. It takes clang with wasm-ld, and Rust with wasm32-unknown-unknown.
set -e
cd "$(dirname "$0")"
mkdir -p build

clang++ --target=wasm32 -std=c++20 -O3 -flto -Wall -Wextra -Werror \
  -fno-exceptions -fno-rtti -fno-threadsafe-statics -nostdlib \
  -Wl,--no-entry -Wl,--lto-O3 -Wl,-z,stack-size=131072 -Wl,--strip-all \
  -o build/cpp.wasm cpp/*.cpp

cargo build --quiet --release --locked --target wasm32-unknown-unknown --manifest-path rust/Cargo.toml
cp rust/target/wasm32-unknown-unknown/release/rules.wasm build/rust.wasm

chmod 644 build/*.wasm
ls -l build/*.wasm
