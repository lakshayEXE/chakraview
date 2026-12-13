#!/bin/bash
set -e
cd "$(dirname "$0")"

git pull

cd backend && npm install && cd ..
cd frontend && npm install && npm run build && cd ..

if [ ! -d ml/.venv ]; then uv venv --python 3.13 ml/.venv; fi
uv pip install --python ml/.venv/bin/python -r ml/requirements.txt

pm2 restart chakraview-ml chakraview
pm2 save
echo "Deployed $(git log -1 --format='%h %s')"
