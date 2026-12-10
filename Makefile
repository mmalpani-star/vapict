setup:
	cd backend && python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt
	cd frontend && npm install

backend:
	cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000

frontend:
	cd frontend && npm run dev

train:
	cd backend && .venv/bin/python -m app.ml.train

test:
	cd backend && .venv/bin/python -m pytest -q -p no:warnings

.PHONY: setup backend frontend train test
