from datetime import timedelta
import hashlib
import hmac
import logging
import re
import secrets
from typing import Optional
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.mailer import send_transactional_email
from app.core.market_hours import now_ist, to_ist
from app.core.rate_limit import auth_rate_limit, limiter
from app.core.security import create_access_token, decode_access_token, hash_password, sanitize_text, verify_password
from app.engines.broker_adapter import generate_pkce_pair
from app.engines.strategy_engine import EDUCATIONAL_TEMPLATES
from app.models.analytics import Alert, AuditLog, BrokerOAuthHandoff, BrokerConnection
from app.models.market import Watchlist, WatchlistItem
from app.models.strategy import Strategy, StrategyCondition, StrategyVersion
from app.models.trading import PaperAccount, RiskConfig
from app.models.user import EmailVerificationToken, PasswordResetToken, User, UserPreference

logger = logging.getLogger("tradepulse.auth")
router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _backend_base_url(request: Request) -> str:
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "https"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}".rstrip("/")


def _safe_frontend_origin(request: Request, candidate: Optional[str] = None) -> str:
    cfg = get_settings()
    origin = (candidate or request.headers.get("origin") or "").strip().rstrip("/")
    allowed = set(cfg.cors_origin_list)
    base = _backend_base_url(request)
    if origin and (origin in allowed or origin == base):
        return origin
    return base


class RegisterReq(BaseModel):
    username: Optional[str] = Field(default=None, max_length=64)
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
        "email_verified": bool(user.email_verified),
        "auth_provider": user.auth_provider or "password",
        "onboarding_completed": user.onboarding_completed,
        "trading_mode": pref.trading_mode if pref else "PAPER",
        "preferred_broker": pref.preferred_broker if pref else None,
        "theme": pref.theme if pref else "dark",
        "language": pref.language if pref else "en",
    }


def _issue_email_verification(db: Session, user: User, base_url: str = "") -> str:
    raw_token = secrets.token_urlsafe(32)
    db.add(EmailVerificationToken(
        user_id=user.id,
        token_hash=hashlib.sha256(raw_token.encode("utf-8")).hexdigest(),
        expires_at=now_ist() + timedelta(hours=24),
        used=False,
    ))
    verify_link = f"{base_url}/?verify_email={raw_token}" if base_url else f"/?verify_email={raw_token}"
    delivery = send_transactional_email(
        to_email=user.email,
        subject="Verify your TradePulse Pro email address",
        body_text=f"Hello {user.full_name},\n\nClick the link below to verify your email address on TradePulse Pro:\n{verify_link}\n\nThis link expires in 24 hours.",
    )
    if delivery == "not_configured":
        logger.info("Email verification link generated for %s: %s", user.email, verify_link)
    return delivery


@router.get("/providers")
def auth_providers():
    cfg = get_settings()
    return {
        "google_enabled": bool(cfg.GOOGLE_CLIENT_ID and cfg.GOOGLE_CLIENT_SECRET),
        "email_password_enabled": True,
        "smtp_configured": bool(cfg.SMTP_HOST and cfg.SMTP_FROM),
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
@limiter.limit(auth_rate_limit)
def register(request: Request, req: RegisterReq, db: Session = Depends(get_db)):
    email = sanitize_text(req.email).lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if req.username and req.username.strip():
        uname = sanitize_text(req.username).lower()
        if len(uname) < 3:
            raise HTTPException(status_code=400, detail="Username must be at least 3 characters.")
    else:
        base_local = re.sub(r"[^a-z0-9_]", "", email.split("@")[0].lower()) or "trader"
        uname = base_local[:48]
        if db.query(User).filter(User.username == uname).first():
            uname = f"{uname[:40]}_{secrets.token_hex(3)}"

    _validate_password_strength(req.password)
    if db.query(User).filter((User.username == uname) | (User.email == email)).first():
        raise HTTPException(status_code=400, detail="An account with this email or username already exists.")
    user = User(
        username=uname,
        email=email,
        full_name=sanitize_text(req.full_name) or uname,
        password_hash=hash_password(req.password),
        role="TRADER",
        is_active=True,
        is_demo=False,
        email_verified=False,
        auth_provider="password",
    )
    db.add(user)
    db.flush()
    _provision_user_workspace(db, user, is_demo=False)
    delivery = _issue_email_verification(db, user, base_url=_backend_base_url(request))
    db.add(AuditLog(user_id=user.id, action="USER_REGISTERED", resource="auth", ip_address=request.client.host if request.client else "127.0.0.1"))
    db.commit()
    db.refresh(user)
    token = create_access_token(str(user.id), {"username": user.username, "tv": user.token_version})
    return {"access_token": token, "token_type": "bearer", "verification_delivery": delivery, "user": _user_payload(user, db)}


@router.post("/login")
@limiter.limit(auth_rate_limit)
def login(request: Request, req: LoginReq, db: Session = Depends(get_db)):
    ident = req.username.strip().lower()
    user = db.query(User).filter((User.username == ident) | (User.email == ident)).first()
    if not user or not verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email/username or password.")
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
def forgot_password(req: ForgotPasswordReq, request: Request, db: Session = Depends(get_db)):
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
        reset_link = f"{_backend_base_url(request)}/?reset_token={raw_token}"
        delivery = send_transactional_email(
            to_email=email,
            subject="TradePulse Pro Password Reset",
            body_text=f"Hello {user.full_name},\n\nReset your TradePulse Pro password using the link below (valid for 30 minutes):\n{reset_link}\n\nReset code: {raw_token}",
        )
        if delivery == "not_configured":
            logger.info("Password reset link generated for %s: %s", email, reset_link)
    return {"message": "If an account matches that email, password reset instructions have been sent."}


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


class VerifyEmailReq(BaseModel):
    token: str = Field(min_length=16)


@router.post("/send-verification")
def send_verification(request: Request, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if current_user.is_demo:
        raise HTTPException(status_code=400, detail="Demo sessions do not require email verification.")
    if current_user.email_verified:
        return {"message": "Your email address is already verified.", "email_verified": True}
    delivery = _issue_email_verification(db, current_user, base_url=_backend_base_url(request))
    db.commit()
    return {
        "message": "Verification email sent." if delivery == "smtp" else "Verification request recorded (email service awaits SMTP setup in Admin Console).",
        "delivery": delivery,
    }


@router.post("/verify-email")
def verify_email(req: VerifyEmailReq, db: Session = Depends(get_db)):
    token_hash = hashlib.sha256(req.token.strip().encode("utf-8")).hexdigest()
    row = db.query(EmailVerificationToken).filter(EmailVerificationToken.token_hash == token_hash).first()
    if not row or row.used:
        raise HTTPException(status_code=400, detail="Invalid or already used verification link.")
    if to_ist(row.expires_at) < now_ist():
        raise HTTPException(status_code=400, detail="Verification link has expired. Please request a new one.")
    user = db.query(User).filter(User.id == row.user_id).first()
    if not user:
        raise HTTPException(status_code=400, detail="Account not found.")
    user.email_verified = True
    row.used = True
    db.add(AuditLog(user_id=user.id, action="EMAIL_VERIFIED", resource="auth"))
    db.commit()
    return {"message": "Email verified cleanly.", "email_verified": True}


class ProfileUpdateReq(BaseModel):
    full_name: Optional[str] = Field(default=None, max_length=120)
    preferred_broker: Optional[str] = Field(default=None, max_length=48)


@router.patch("/profile")
def update_profile(req: ProfileUpdateReq, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if req.full_name is not None and req.full_name.strip():
        current_user.full_name = sanitize_text(req.full_name)
    pref = db.query(UserPreference).filter(UserPreference.user_id == current_user.id).first()
    if not pref:
        pref = UserPreference(user_id=current_user.id)
        db.add(pref)
    if req.preferred_broker is not None:
        pref.preferred_broker = sanitize_text(req.preferred_broker).upper() or None
    db.commit()
    return _user_payload(current_user, db)


@router.post("/logout-all")
def logout_all_sessions(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    current_user.token_version += 1
    db.add(AuditLog(user_id=current_user.id, action="LOGOUT_ALL_SESSIONS", resource="auth"))
    db.commit()
    return {"message": "Signed out from all active devices."}


class GoogleStartReq(BaseModel):
    return_origin: Optional[str] = None


@router.post("/google/start")
def google_oauth_start(req: GoogleStartReq, request: Request, response: Response):
    cfg = get_settings()
    if not cfg.GOOGLE_CLIENT_ID or not cfg.GOOGLE_CLIENT_SECRET:
        raise HTTPException(
            status_code=400,
            detail="Continue with Google requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET configured on the server.",
        )
    verifier, challenge = generate_pkce_pair()
    nonce = secrets.token_hex(12)
    frontend_origin = _safe_frontend_origin(request, req.return_origin)
    redirect_uri = f"{_backend_base_url(request)}/api/auth/google/callback"
    state_token = create_access_token(
        subject="google_login",
        extra={
            "purpose": "google_oauth_state",
            "frontend_origin": frontend_origin,
            "redirect_uri": redirect_uri,
            "pkce_verifier": verifier,
            "nonce": nonce,
        },
        expires_minutes=15,
    )
    auth_url = (
        "https://accounts.google.com/o/oauth2/v2/auth"
        f"?client_id={quote(cfg.GOOGLE_CLIENT_ID)}"
        f"&redirect_uri={quote(redirect_uri, safe='')}"
        f"&response_type=code"
        f"&scope={quote('openid email profile')}"
        f"&access_type=online"
        f"&prompt=select_account"
        f"&state={quote(state_token)}"
        f"&code_challenge={quote(challenge)}"
        f"&code_challenge_method=S256"
    )
    response.set_cookie(
        key="tp_google_state",
        value=state_token,
        max_age=900,
        httponly=True,
        samesite="lax",
        path="/",
    )
    return {"oauth_url": auth_url}


def complete_google_oauth_callback(
    params: dict[str, str],
    cookie_state: Optional[str],
    default_frontend_origin: str,
    db: Session,
    http_client: Optional[httpx.Client] = None,
) -> dict:
    cfg = get_settings()
    if params.get("error"):
        msg = sanitize_text(params.get("error_description") or params.get("error") or "Google sign-in cancelled.")
        return {"ok": False, "redirect_url": f"{default_frontend_origin}/?auth_error={quote(msg)}"}

    raw_state = (params.get("state") or "").strip()
    state_payload = decode_access_token(raw_state) if raw_state else None
    if not state_payload or state_payload.get("purpose") != "google_oauth_state":
        return {"ok": False, "redirect_url": f"{default_frontend_origin}/?auth_error={quote('Invalid or expired Google sign-in session.')}"}

    if cookie_state:
        cookie_payload = decode_access_token(cookie_state)
        if not cookie_payload or cookie_payload.get("nonce") != state_payload.get("nonce"):
            return {"ok": False, "redirect_url": f"{default_frontend_origin}/?auth_error={quote('CSRF check failed for Google sign-in.')}"}

    frontend_origin = state_payload.get("frontend_origin") or default_frontend_origin
    code = (params.get("code") or "").strip()
    if not code:
        return {"ok": False, "redirect_url": f"{frontend_origin}/?auth_error={quote('Google authorization code missing.')}"}

    if not cfg.GOOGLE_CLIENT_ID or not cfg.GOOGLE_CLIENT_SECRET:
        return {"ok": False, "redirect_url": f"{frontend_origin}/?auth_error={quote('Google OAuth credentials missing on server.')}"}

    token_form = {
        "code": code,
        "client_id": cfg.GOOGLE_CLIENT_ID,
        "client_secret": cfg.GOOGLE_CLIENT_SECRET,
        "redirect_uri": state_payload.get("redirect_uri") or f"{default_frontend_origin}/api/auth/google/callback",
        "grant_type": "authorization_code",
        "code_verifier": state_payload.get("pkce_verifier") or "",
    }
    if http_client is not None:
        tok_resp = http_client.post("https://oauth2.googleapis.com/token", data=token_form, timeout=10.0)
    else:
        with httpx.Client(timeout=10.0) as client:
            tok_resp = client.post("https://oauth2.googleapis.com/token", data=token_form)
    tok_data = tok_resp.json() if tok_resp.content else {}
    google_access = tok_data.get("access_token")
    if tok_resp.status_code != 200 or not google_access:
        msg = tok_data.get("error_description") or "Could not verify Google authorization."
        return {"ok": False, "redirect_url": f"{frontend_origin}/?auth_error={quote(msg)}"}

    if http_client is not None:
        info_resp = http_client.get(
            "https://openidconnect.googleapis.com/v1/userinfo",
            headers={"Authorization": f"Bearer {google_access}"},
            timeout=10.0,
        )
    else:
        with httpx.Client(timeout=10.0) as client:
            info_resp = client.get(
                "https://openidconnect.googleapis.com/v1/userinfo",
                headers={"Authorization": f"Bearer {google_access}"},
            )
    info = info_resp.json() if info_resp.content else {}
    sub = str(info.get("sub") or "").strip()
    email = str(info.get("email") or "").strip().lower()
    if info_resp.status_code != 200 or not sub or not email:
        return {"ok": False, "redirect_url": f"{frontend_origin}/?auth_error={quote('Could not load verified Google profile.')}"}

    user = db.query(User).filter((User.google_sub == sub) | (User.email == email)).first()
    if not user:
        base_local = re.sub(r"[^a-z0-9_]", "", email.split("@")[0]) or "trader"
        uname = base_local[:48]
        if db.query(User).filter(User.username == uname).first():
            uname = f"{uname[:40]}_{secrets.token_hex(3)}"
        user = User(
            username=uname,
            email=email,
            full_name=sanitize_text(info.get("name") or uname),
            password_hash=hash_password(secrets.token_urlsafe(32)),
            role="TRADER",
            is_active=True,
            is_demo=False,
            email_verified=bool(info.get("email_verified", True)),
            auth_provider="google",
            google_sub=sub,
            onboarding_completed=False,
        )
        db.add(user)
        db.flush()
        _provision_user_workspace(db, user, is_demo=False)
    else:
        if not user.google_sub:
            user.google_sub = sub
        if info.get("email_verified"):
            user.email_verified = True
        if info.get("name") and user.full_name in ("Trader", user.username):
            user.full_name = sanitize_text(info["name"])
        user.last_login_at = now_ist()

    raw_code = secrets.token_urlsafe(32)
    db.add(BrokerOAuthHandoff(
        code_hash=hashlib.sha256(raw_code.encode("utf-8")).hexdigest(),
        user_id=user.id,
        broker_name="GOOGLE_AUTH",
        expires_at=now_ist() + timedelta(minutes=5),
        used=False,
    ))
    db.add(AuditLog(user_id=user.id, action="GOOGLE_OAUTH_LOGIN", resource="auth"))
    db.commit()
    return {"ok": True, "user_id": user.id, "redirect_url": f"{frontend_origin}/?auth_handoff={quote(raw_code)}"}


@router.get("/google/callback")
def google_oauth_callback(request: Request, db: Session = Depends(get_db)):
    params = {k: str(v) for k, v in request.query_params.items()}
    cookie_state = request.cookies.get("tp_google_state")
    base = _backend_base_url(request)
    res = complete_google_oauth_callback(params, cookie_state, base, db)
    resp = RedirectResponse(url=res["redirect_url"], status_code=302)
    resp.delete_cookie("tp_google_state", path="/")
    return resp


@router.get("/me")
def me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _user_payload(current_user, db)


class CompleteOnboardingReq(BaseModel):
    preferred_broker: Optional[str] = None
    chosen_path: str = "paper"


@router.post("/complete-onboarding")
def complete_onboarding(
    req: Optional[CompleteOnboardingReq] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.onboarding_completed = True
    if req and req.preferred_broker:
        pref = db.query(UserPreference).filter(UserPreference.user_id == current_user.id).first()
        if pref:
            pref.preferred_broker = sanitize_text(req.preferred_broker).upper() or None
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
