#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
HUSKY=0 npm ci --no-audit --no-fund
./node_modules/.bin/tsc --ignoreConfig --noEmit --strict --jsx react-jsx --target es2022 --module esnext --moduleResolution bundler --skipLibCheck --allowSyntheticDefaultImports --types vite/client src/main/webapp/app/app.tsx src/main/webapp/app/index.tsx
npm run webapp:test
npm run webapp:prod
./mvnw -B -ntp -Pprod -Dskip.installnodenpm -Dskip.npm package
