"""CLI utility to create or promote a TradePulse Pro Administrator account."""

import argparse
from app.api.auth import _provision_user_workspace, _validate_password_strength
from app.core.database import SessionLocal, init_db
from app.core.security import hash_password, sanitize_text
from app.models.analytics import AuditLog
from app.models.user import User


def main() -> None:
    parser = argparse.ArgumentParser(description="Create or promote a TradePulse Pro Administrator user.")
    parser.add_argument("--username", required=True, help="Admin username")
    parser.add_argument("--email", required=True, help="Admin email")
    parser.add_argument("--password", required=True, help="Strong password (8+ chars, letter & number)")
    parser.add_argument("--full-name", default="Platform Administrator", help="Display name")
    args = parser.parse_args()

    _validate_password_strength(args.password)
    init_db()
    db = SessionLocal()
    try:
        uname = sanitize_text(args.username).lower()
        email = sanitize_text(args.email).lower()
        user = db.query(User).filter((User.username == uname) | (User.email == email)).first()
        if user:
            user.role = "ADMIN"
            user.password_hash = hash_password(args.password)
            user.is_active = True
            action = "ADMIN_PROMOTED_CLI"
        else:
            user = User(
                username=uname,
                email=email,
                full_name=sanitize_text(args.full_name) or "Platform Administrator",
                password_hash=hash_password(args.password),
                role="ADMIN",
                is_active=True,
                is_demo=False,
                onboarding_completed=True,
            )
            db.add(user)
            db.flush()
            _provision_user_workspace(db, user, is_demo=False)
            action = "ADMIN_CREATED_CLI"

        db.add(AuditLog(user_id=user.id, action=action, resource="admin"))
        db.commit()
        print(f"Administrator account ready: username={user.username}, role={user.role}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
