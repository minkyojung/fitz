#!/bin/bash
# Make the tests' own copy of the book: dev-data/test/book.db, taken once from the development copy
# (dev-data/out/book.db, scripts/dev-data.sh) and then left as it is.
#
# The development copy is the one the app opens in development, and translating in it changes what the tests would
# find (2026-12-04: a preface paragraph translated there broke a glossary test with no change to the code). The tests
# copy this one instead, so only taking it again changes what they see — on purpose, with every test run after.
#
# The development copy is only ever read: opened read-only and copied with SQLite's .backup (never a file copy), so a
# write-ahead log the running app holds is copied as one with it.
#
#   scripts/test-book.sh             make the tests' copy if there is none
#   scripts/test-book.sh --refresh   take it again from the development copy as it is now
#
# FITZ_DEV_DATA  where dev-data/ is (default: dev-data/ in this repository)
set -euo pipefail

DEST="${FITZ_DEV_DATA:-$(cd "$(dirname "$0")/.." && pwd)/dev-data}"
SRC="$DEST/out/book.db"
TEST="$DEST/test"
REFRESH=0
case "${1:-}" in
  "") ;;
  --refresh) REFRESH=1 ;;
  *) echo "usage: scripts/test-book.sh [--refresh]" >&2; exit 2 ;;
esac

ro() { sqlite3 "file:$1?mode=ro" "$2"; }
summary() {
  echo "  segments $(ro "$1" "SELECT count(*) FROM segment;"), translated $(ro "$1" "SELECT count(*) FROM segment WHERE target_doc IS NOT NULL;")," \
    "glossary $(ro "$1" "SELECT count(*) FROM glossary;")"
}

if [ -f "$TEST/book.db" ] && [ "$REFRESH" = 0 ]; then
  echo "the tests' book is already at $TEST/book.db (scripts/test-book.sh --refresh takes it again)"
  summary "$TEST/book.db"
  exit 0
fi

[ -f "$SRC" ] || { echo "no development copy at $SRC — make it with: scripts/dev-data.sh" >&2; exit 1; }

# Built beside the place it will take, and moved in only once it has been checked.
mkdir -p "$TEST"
NEW="$TEST/book.db.new"
rm -f "$NEW" "$NEW-wal" "$NEW-shm"
trap 'rm -f "$NEW" "$NEW-wal" "$NEW-shm"' EXIT
ro "$SRC" ".backup '$NEW'"
# the copy keeps the development copy's write-ahead logging, which a read-only open cannot read without its shared
# memory file: one file of its own instead, as the tests' copies are (server/testing.ts)
[ "$(sqlite3 "$NEW" "PRAGMA journal_mode = DELETE;")" = "delete" ] || { echo "the copy could not be made one file" >&2; exit 1; }
check="$(ro "$NEW" "PRAGMA integrity_check;")"
[ "$check" = "ok" ] || { echo "the copy failed its integrity check: $check" >&2; exit 1; }
mv "$NEW" "$TEST/book.db"
# (the trap stays: what opening the copy left beside it goes too)
echo "the tests' book made at $TEST/book.db from $SRC"
summary "$TEST/book.db"
