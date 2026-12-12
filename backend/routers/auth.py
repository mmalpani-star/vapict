from typing import Optional

from fastapi import APIRouter, Depends, Response

from domain.auth_service import AuthService
from routers.deps import bearer_token, get_auth
from schemas import AuthOut, ChangePasswordRequest, LoginRequest, RegisterRequest

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=AuthOut)
def register(req: RegisterRequest, auth: AuthService = Depends(get_auth), token: Optional[str] = Depends(bearer_token)) -> AuthOut:
    """Save this device's profile under a username + password (keeps all its data)."""
    return auth.register(req.user_id, req.username, req.password, token)


@router.post("/login", response_model=AuthOut)
def login(req: LoginRequest, auth: AuthService = Depends(get_auth)) -> AuthOut:
    """Sign in on any device: returns the profile id and a bearer token."""
    return auth.login(req.username, req.password)


@router.get("/me", response_model=AuthOut)
def me(auth: AuthService = Depends(get_auth), token: Optional[str] = Depends(bearer_token)) -> AuthOut:
    return auth.me(token)


@router.post("/logout", status_code=204)
def logout(auth: AuthService = Depends(get_auth), token: Optional[str] = Depends(bearer_token)) -> Response:
    auth.logout(token)
    return Response(status_code=204)


@router.post("/password", status_code=204)
def change_password(
    req: ChangePasswordRequest, auth: AuthService = Depends(get_auth), token: Optional[str] = Depends(bearer_token)
) -> Response:
    """Change the password of the account this token is signed in to."""
    auth.change_password(token, req.current_password, req.new_password)
    return Response(status_code=204)
