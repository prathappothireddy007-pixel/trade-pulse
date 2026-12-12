from datetime import timedelta
import hashlib
import hmac
import logging
import re
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.market_hours import now_ist, to_ist
from app.core.rate_limit import auth_rate_limit, limiter
from app.core.security import create_access_token, hash_password, sanitize_text, verify_password
from app.engines.strategy_engine import EDUCATIONAL_TEMPLATES
from app.models.analytics import Alert, AuditLog, BrokerOAuthHandoff, BrokerConnection
from app.models.market import Watchlist, WatchlistItem
from app.models.strategy import Strategy, StrategyCondition, StrategyVersion
from app.models.trading import PaperAccount, RiskConfig
from app.models.user import PasswordResetToken, User, UserPreference

logger = logging.getLogger("tradepulse.auth")
router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class RegisterReq(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    email: str = Field(min_length=5, max_length=160)
    full_name: str = Field(default="Trader", max_length=120)
    password: str = Field(min_length=8, max_length=128)


class LoginReq(BaseModel):
    username: str
    password: str


class ChangePasswordReq(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


class ForgotPasswordReq(BaseModel):
    email: str = Field(min_length=5, max_length=160)


class ResetPasswordReq(BaseModel):
    token: str = Field(min_length=16)
    new_password: str = Field(min_length=8, max_length=128)


def _validate_password_strength(pw: str) -> None:
    if len(pw) < 8 or not re.search(r"[A-Za-z]", pw) or not re.search(r"\d", pw):
        raise HTTPException(
            status_code=400,
            detail="Password must be at least 8 characters long and contain at least one letter and one number.",
        )


def _provision_user_workspace(db: Session, user: User, is_demo: bool = False) -> None:
    db.add(UserPreference(user_id=user.id, trading_mode="PAPER"))
    db.add(PaperAccount(user_id=user.id))
    db.add(RiskConfig(user_id=user.id))
    db.add(BrokerConnection(
        user_id=user.id,
        broker_name="SIMULATED",
        display_name="Simulated Paper Broker",
        client_id=f"PAPER-{user.id:03d}",
        status="CONNECTED",
        is_enabled=True,
        sebi_compliance_verified=True,
        notes="Built-in virtual broker for paper trading. Never routes real orders.",
    ))
    wl = Watchlist(user_id=user.id, name="Indian Indices & Leaders", is_default=True)
    db.add(wl)
    db.flush()
    from app.seed import DEFAULT_WATCHLIST_SYMBOLS
    for idx_ord, sym in enumerate(DEFAULT_WATCHLIST_SYMBOLS):
        db.add(WatchlistItem(watchlist_id=wl.id, trading_symbol=sym, sort_order=idx_ord, is_favorite=(idx_ord < 4)))

    for tpl in EDUCATIONAL_TEMPLATES:
        s = Strategy(
            user_id=user.id,
            name=tpl["name"],
            description=tpl["description"],
            template_key=tpl["template_key"],
            is_template=True,
            is_enabled=False,
            exchange="NSE",
            underlying_symbol="NIFTY 50",
            timeframe="5m",
            trade_direction=tpl["trade_direction"],
            active_version=1,
        )
        db.add(s)
        db.flush()
        all_conds = tpl["conditions"] + tpl.get("exit_conditions", [])
        for order_i, cond in enumerate(all_conds):
            db.add(StrategyCondition(
                strategy_id=s.id,
                group_type=cond["group_type"],
                logic_operator=cond["logic_operator"],
                left_operand_json=cond["left_operand_json"],
                operator=cond["operator"],
                right_operand_json=cond["right_operand_json"],
                sort_order=order_i,
            ))
        db.add(StrategyVersion(
            strategy_id=s.id,
            version_number=1,
            config_json={"name": s.name, "conditions": all_conds},
            change_note="Initial educational template",
        ))

    if is_demo:
        db.add(Alert(
            user_id=user.id,
            category="SYSTEM",
            severity="INFO",
            title="Isolated Demo Paper Session Started",
            message="Your temporary demo account starts with ₹10,00,000 virtual capital. Trades and alerts are private to this session.",
            execution_mode="PAPER",
        ))


def cleanup_expired_demo_users(db: Session, max_age_days: int = 7) -> int:
    cutoff = now_ist() - timedelta(days=max_age_days)
    old_demos = db.query(User).filter(User.is_demo == True, User.created_at < cutoff).all()
    count = len(old_demos)
    for u in old_demos:
        db.delete(u)
    if count:
        db.commit()
    return count


def _user_payload(user: User, db: Session) -> dict:
    pref = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role,
        "is_demo": user.is_demo,
        "onboarding_completed": user.onboarding_completed,
        "trading_mode": pref.trading_mode if pref else "PAPER",
        "theme": pref.theme if pref else "dark",
        "language": pref.language if pref else "en",
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
@limiter.limit(auth_rate_limit)
def register(request: Request, req: RegisterReq, db: Session = Depends(get_db)):
    uname = sanitize_text(req.username).lower()
    email = sanitize_text(req.email).lower()
    _validate_password_strength(req.password)
    if db.query(User).filter((User.username == uname) | (User.email == email)).first():
        raise HTTPException(status_code=400, detail="Username or email is already registered.")
    user = User(
        username=uname,
        email=email,
        full_name=sanitize_text(req.full_name) or uname,
        password_hash=hash_password(req.password),
        role="TRADER",
        is_active=True,
        is_demo=False,
    )
    db.add(user)
    db.flush()
    _provision_user_workspace(db, user, is_demo=False)
    db.add(AuditLog(user_id=user.id, action="USER_REGISTERED", resource="auth", ip_address=request.client.host if request.client else "127.0.0.1"))
    db.commit()
    db.refresh(user)
    token = create_access_token(str(user.id), {"username": user.username, "tv": user.token_version})
    return {"access_token": token, "token_type": "bearer", "user": _user_payload(user, db)}


@router.post("/login")
@limiter.limit(auth_rate_limit)
def login(request: Request, req: LoginReq, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == req.username.strip().lower()).first()
    if not user or not verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")
    user.last_login_at = now_ist()
    pref = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    if pref and pref.trading_mode == "LIVE":
        pref.trading_mode = "PAPER"
    db.add(AuditLog(user_id=user.id, action="USER_LOGIN", resource="auth", ip_address=request.client.host if request.client else "127.0.0.1"))
    db.commit()
    token = create_access_token(str(user.id), {"username": user.username, "tv": user.token_version})
    return {"access_token": token, "token_type": "bearer", "user": _user_payload(user, db)}


@router.post("/demo-login")
@limiter.limit(auth_rate_limit)
def demo_login(request: Request, db: Session = Depends(get_db)):
    """Creates a fresh, isolated throwaway demo user per session."""
    cleanup_expired_demo_users(db)
    rand_id = secrets.token_hex(4)
    uname = f"demo_{rand_id}"
    unusable_pw = secrets.token_urlsafe(32)
    user = User(
        username=uname,
        email=f"demo+{rand_id}@tradepulse.local",
        full_name="Demo Trader",
        password_hash=hash_password(unusable_pw),
        role="TRADER",
        is_active=True,
        is_demo=True,
        last_login_at=now_ist(),
    )
    db.add(user)
    db.flush()
    _provision_user_workspace(db, user, is_demo=True)
    db.add(AuditLog(user_id=user.id, action="DEMO_LOGIN", resource="auth", ip_address=request.client.host if request.client else "127.0.0.1"))
    db.commit()
    db.refresh(user)
    token = create_access_token(str(user.id), {"username": user.username, "tv": user.token_version})
    return {"access_token": token, "token_type": "bearer", "user": _user_payload(user, db)}


@router.post("/change-password")
def change_password(
    req: ChangePasswordReq,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.is_demo:
        raise HTTPException(status_code=400, detail="Demo sessions do not support password changes. Register a personal account.")
    if not verify_password(req.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    if req.new_password == req.current_password:
        raise HTTPException(status_code=400, detail="New password must be different from the current password.")
    _validate_password_strength(req.new_password)

    current_user.password_hash = hash_password(req.new_password)
    current_user.token_version += 1
    db.add(AuditLog(user_id=current_user.id, action="PASSWORD_CHANGED", resource="auth"))
    db.commit()
    new_token = create_access_token(str(current_user.id), {"username": current_user.username, "tv": current_user.token_version})
    return {"message": "Password updated successfully.", "access_token": new_token}


@router.post("/forgot-password")
def forgot_password(req: ForgotPasswordReq, db: Session = Depends(get_db)):
    email = sanitize_text(req.email).lower()
    user = db.query(User).filter(User.email == email, User.is_demo == False).first()
    if user:
        raw_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        db.add(PasswordResetToken(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=now_ist() + timedelta(minutes=30),
            used=False,
        ))
        db.commit()
        logger.info("Password reset link generated for %s: /reset-password?token=%s", email, raw_token)
    return {"message": "If an account matches that email, a password reset link has been generated."}


@router.post("/reset-password")
def reset_password(req: ResetPasswordReq, db: Session = Depends(get_db)):
    _validate_password_strength(req.new_password)
    token_hash = hashlib.sha256(req.token.encode("utf-8")).hexdigest()
    row = db.query(PasswordResetToken).filter(PasswordResetToken.token_hash == token_hash).first()
    if not row or row.used:
        raise HTTPException(status_code=400, detail="Invalid or already used password reset token.")
    if to_ist(row.expires_at) < now_ist():
        raise HTTPException(status_code=400, detail="Password reset token has expired.")

    user = db.query(User).filter(User.id == row.user_id).first()
    if not user:
        raise HTTPException(status_code=400, detail="User not found.")

    user.password_hash = hash_password(req.new_password)
    user.token_version += 1
    row.used = True
    db.add(AuditLog(user_id=user.id, action="PASSWORD_RESET", resource="auth"))
    db.commit()
    return {"message": "Password has been reset. Please log in with your new password."}


@router.get("/me")
def me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _user_payload(current_user, db)


@router.post("/complete-onboarding")
def complete_onboarding(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    current_user.onboarding_completed = True
    db.commit()
    return {"onboarding_completed": True}


@router.get("/setup-status")
def setup_status(db: Session = Depends(get_db)):
    has_admin = db.query(User).filter(User.role == "ADMIN").first() is not None
    return {"has_admin": has_admin}


class BrokerHandoffReq(BaseModel):
    code: str = Field(min_length=16)


@router.post("/broker-handoff")
def complete_broker_oauth_handoff(req: BrokerHandoffReq, request: Request, db: Session = Depends(get_db)):
    """Exchanges a single-use OAuth handoff code from official broker login for a TradePulse session."""
    code_hash = hashlib.sha256(req.code.strip().encode("utf-8")).hexdigest()
    handoff = db.query(BrokerOAuthHandoff).filter(BrokerOAuthHandoff.code_hash == code_hash).first()
    if not handoff or handoff.used:
        raise HTTPException(status_code=400, detail="Invalid or already used broker login handoff code.")
    if to_ist(handoff.expires_at) < now_ist():
        raise HTTPException(status_code=400, detail="Broker login session timed out. Please try signing in again.")

    user = db.query(User).filter(User.id == handoff.user_id, User.is_active == True).first()
    if not user:
        raise HTTPException(status_code=401, detail="User account inactive or unavailable.")

    handoff.used = True
    user.last_login_at = now_ist()
    pref = db.query(UserPreference).filter(UserPreference.user_id == user.id).first()
    if pref and pref.trading_mode == "LIVE":
        pref.trading_mode = "PAPER"
    db.add(AuditLog(
        user_id=user.id,
        action="BROKER_OAUTH_SESSION_LOGIN",
        resource=handoff.broker_name,
        ip_address=request.client.host if request.client else "127.0.0.1",
    ))
    db.commit()
    token = create_access_token(str(user.id), {"username": user.username, "tv": user.token_version})
    return {
        "access_token": token,
        "token_type": "bearer",
        "broker_name": handoff.broker_name,
        "user": _user_payload(user, db),
    }


class AdminBootstrapReq(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    email: str = Field(min_length=5, max_length=160)
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(default="Platform Administrator", max_length=120)
    bootstrap_secret: str = Field(min_length=8)


@router.post("/admin-bootstrap", status_code=status.HTTP_201_CREATED)
def bootstrap_first_admin(req: AdminBootstrapReq, request: Request, db: Session = Depends(get_db)):
    """Creates the first Administrator user strictly when no ADMIN exists and server bootstrap secret matches."""
    cfg = get_settings()
    expected = (cfg.ADMIN_BOOTSTRAP_SECRET or cfg.CRON_SECRET or "").strip()
    if not expected or not hmac.compare_digest(req.bootstrap_secret.strip(), expected):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid or unconfigured administrator bootstrap key.")

    existing_admin = db.query(User).filter(User.role == "ADMIN").first()
    if existing_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="An administrator account already exists.")

    _validate_password_strength(req.password)
    uname = sanitize_text(req.username).lower()
    email = sanitize_text(req.email).lower()
    if db.query(User).filter((User.username == uname) | (User.email == email)).first():
        raise HTTPException(status_code=400, detail="Username or email already in use.")

    user = User(
        username=uname,
        email=email,
        full_name=sanitize_text(req.full_name) or "Platform Administrator",
        password_hash=hash_password(req.password),
        role="ADMIN",
        is_active=True,
        is_demo=False,
        onboarding_completed=True,
    )
    db.add(user)
    db.flush()
    _provision_user_workspace(db, user, is_demo=False)
    db.add(AuditLog(
        user_id=user.id,
        action="ADMIN_BOOTSTRAPPED",
        resource="admin",
        ip_address=request.client.host if request.client else "127.0.0.1",
    ))
    db.commit()
    db.refresh(user)
    token = create_access_token(str(user.id), {"username": user.username, "tv": user.token_version})
    return {"access_token": token, "token_type": "bearer", "user": _user_payload(user, db)}
