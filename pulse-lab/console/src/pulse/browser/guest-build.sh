#!/bin/sh
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

set -eu
case "$1" in ''|*[!a-f0-9]*) exit 2 ;; esac
root=/tmp/pulse-rust
id=$1
work=$root/work/$id
out=/mnt/recorder-$id.wasm
manifest=/mnt/sources-$id.txt
target=/mnt/target-$id.json
trap 'rm -rf "$work"' EXIT
mkdir -p "$work"
source=
index=0
{
    IFS= read -r edition
    IFS= read -r crate
    IFS= read -r package
    IFS= read -r version
    while IFS= read -r path; do
        case "$path" in ""|/*|./*|../*|*/.*|*//*) exit 2 ;; esac
        file=$work/$path
        mkdir -p "${file%/*}"
        cp "/mnt/source-$id-$index.rs" "$file"
        if [ "$index" -eq 0 ]; then
            source=$file
        fi
        index=$((index + 1))
    done
} < "$manifest"
[ -n "$source" ]
cp "$target" "$work/target.json"
set -- "$out" "$root/deps/wasm"/libcudaq_pulse-*.rlib "$root/deps/wasm"/libserde_json-*.rlib
if [ "$#" -ne 3 ] || [ ! -f "$2" ] || [ ! -f "$3" ]; then
    printf '%s\n' 'The pinned Rust SDK libraries are unavailable.'
    exit 2
fi
if [ -n "$package" ]; then
    release=${version%%+*}
    base=${release%%-*}
    minor_and_patch=${base#*.}
    pre=
    case "$release" in *-*) pre=${release#*-} ;; esac
    export CARGO_MANIFEST_DIR="$work" CARGO_MANIFEST_PATH="$work/Cargo.toml"
    export CARGO_PKG_NAME="$package" CARGO_PKG_VERSION="$version"
    export CARGO_PKG_VERSION_MAJOR="${base%%.*}" CARGO_PKG_VERSION_MINOR="${minor_and_patch%%.*}"
    export CARGO_PKG_VERSION_PATCH="${minor_and_patch#*.}" CARGO_PKG_VERSION_PRE="$pre"
    cd "$work"
fi
LD_LIBRARY_PATH="$root/runtime/lib/i386-linux-gnu:$root/runtime/usr/lib/i386-linux-gnu:$root/rust/lib" \
    "$root/rust/bin/rustc" --sysroot "$root/rust" --target wasm32-unknown-unknown \
    --edition="$edition" --crate-name "$crate" --crate-type cdylib \
    -C opt-level=s -C panic=abort -C strip=symbols -C lto=off -C link-arg=--lto-O0 -C link-arg=--max-memory=67108864 \
    --extern "cudaq_pulse=$2" --extern "serde_json=$3" \
    -L "dependency=$root/deps/wasm" -L "dependency=$root/deps/host" \
    --remap-path-prefix="$work=/pulse-lab/rust-recorder" \
    -o "$work/recorder.wasm" "$source"
cp "$work/recorder.wasm" "$1"
