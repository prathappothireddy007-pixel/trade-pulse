from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.market_hours import now_ist
from app.core.security import create_access_token, hash_password, sanitize_text, verify_password
from app.models.analytics import AuditLog
from app.models.trading import PaperAccount, RiskConfig
from app.models.user import User, UserPreference

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class RegisterReq(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    email: str = Field(min_length=5, max_length=160)
    full_name: str = Field(default="Trader", max_length=120)
    password: str = Field(min_length=8, max_length=128)


class LoginReq(BaseModel):
    username: str
    password: str


def _user_payload(user: User, db: Session) -> dict:
    pref = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role,
        "onboarding_completed": user.onboarding_completed,
        "trading_mode": pref.trading_mode if pref else "PAPER",
        "theme": pref.theme if pref else "dark",
        "language": pref.language if pref else "en",
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(req: RegisterReq, request: Request, db: Session = Depends(get_db)):
    uname = sanitize_text(req.username).lower()
    email = sanitize_text(req.email).lower()
    if db.query(User).filter((User.username == uname) | (User.email == email)).first():
        raise HTTPException(status_code=400, detail="Username or email is already registered.")
    user = User(
        username=uname,
        email=email,
        full_name=sanitize_text(req.full_name) or uname,
        password_hash=hash_password(req.password),
        role="TRADER",
        is_active=True,
    )
    db.add(user)
    db.flush()
    db.add(UserPreference(user_id=user.id, trading_mode="PAPER"))
    db.add(PaperAccount(user_id=user.id))
    db.add(RiskConfig(user_id=user.id))
    db.add(AuditLog(user_id=user.id, action="USER_REGISTERED", resource="auth", ip_address=request.client.host if request.client else "127.0.0.1"))
    db.commit()
    db.refresh(user)
    token = create_access_token(str(user.id), {"username": user.username})
    return {"access_token": token, "token_type": "bearer", "user": _user_payload(user, db)}


@router.post("/login")
def login(req: LoginReq, request: Request, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == req.username.strip().lower()).first()
    if not user or not verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")
    user.last_login_at = now_ist()
    # Safety: never auto-activate LIVE trading on login
    pref = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    if pref and pref.trading_mode == "LIVE":
        pref.trading_mode = "PAPER"
    db.add(AuditLog(user_id=user.id, action="USER_LOGIN", resource="auth", ip_address=request.client.host if request.client else "127.0.0.1"))
    db.commit()
    token = create_access_token(str(user.id), {"username": user.username})
    return {"access_token": token, "token_type": "bearer", "user": _user_payload(user, db)}


@router.post("/demo-login")
def demo_login(request: Request, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == "trader").first()
    if not user:
        raise HTTPException(status_code=404, detail="Demo user not initialized.")
    user.last_login_at = now_ist()
    db.add(AuditLog(user_id=user.id, action="DEMO_LOGIN", resource="auth", ip_address=request.client.host if request.client else "127.0.0.1"))
    db.commit()
    token = create_access_token(str(user.id), {"username": user.username})
    return {"access_token": token, "token_type": "bearer", "user": _user_payload(user, db)}


@router.get("/me")
def me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _user_payload(current_user, db)


@router.post("/complete-onboarding")
def complete_onboarding(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    current_user.onboarding_completed = True
    db.commit()
    return {"onboarding_completed": True}
