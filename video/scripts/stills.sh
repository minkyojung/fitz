#!/bin/sh
# Each composition's still — the scenes, and the contact sheet of them all — into a folder (/tmp/fitz-video-stills
# unless one is given): the video bundled once, then each composition drawn at its first frame, named as it is
# (Scene6a → scene-6a.png, Contact → contact.png). Only some: their ids after the folder.
#
#   pnpm --dir video stills [folder] [id …]
set -eu
out="${1:-/tmp/fitz-video-stills}"
[ $# -gt 0 ] && shift
bundle="$(mktemp -d)"
trap 'rm -rf "$bundle"' EXIT
mkdir -p "$out"
remotion bundle src/index.ts --out-dir "$bundle" --log=warn
ids="${*:-$(remotion compositions "$bundle" --quiet)}"
for id in $ids; do
  name="$(printf '%s' "$id" | sed -E 's/^Scene/scene-/; s/^Contact$/contact/')"
  remotion still "$bundle" "$id" "$out/$name.png" --log=warn
done
