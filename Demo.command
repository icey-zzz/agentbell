#!/bin/sh
# Standalone preview, with the built-in synthetic sessions only.
set -eu
cd -P "$(dirname "$0")"
exec ./AgentBell.command --demo
