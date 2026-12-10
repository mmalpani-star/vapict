from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import User, get_session
from app.ml.inference import build_dashboard
from app.schemas import Dashboard

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("/{user_id}", response_model=Dashboard)
def get_dashboard(user_id: int, session: Session = Depends(get_session)):
    user = session.get(User, user_id)
    if user is None:
        raise HTTPException(404, f"user {user_id} not found")
    return build_dashboard(session, user)
