#!/bin/sh
set -eu

npm run typecheck
npm run lint
npm run test
npm run test:integration

echo "dev-check passed"
