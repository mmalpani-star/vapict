setup:
	cd backend && python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt
	cd frontend && npm install

backend:
	cd backend && .venv/bin/uvicorn main:app --reload --port 8000

frontend:
	cd frontend && npm run dev

test:
	cd backend && .venv/bin/python -m pytest -q -p no:warnings

web:
	cd frontend && npm run build

ios: web
	cd frontend && npx cap sync ios && npx cap open ios

.PHONY: setup backend frontend test web ios
