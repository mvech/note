#!/bin/sh
set -eu

./scripts/dev-check.sh
npm run build

echo "ci-check passed"
