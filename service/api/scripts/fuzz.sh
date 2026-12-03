#!/bin/sh
# Runs every Go fuzz test of the module, one after the other, each for FUZZ_TIME (make fuzz, IR964). go test -fuzz takes one
# fuzz test of one package at a time. A failing input is written to the package's testdata/fuzz: commit it with the fix.
set -eu
cd "$(dirname "$0")/.."
grep -rho '^func Fuzz[A-Za-z0-9]*' internal | sort | cut -d' ' -f2 | while read -r name; do
  package=$(dirname "$(grep -rl "^func $name(" internal)")
  GOTOOLCHAIN=auto go test "./$package" -run '^$' -fuzz "^$name\$" -fuzztime "${FUZZ_TIME:-1m}" </dev/null
done
