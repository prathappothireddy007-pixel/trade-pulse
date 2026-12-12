from urllib.parse import parse_qs, urlparse
import httpx
from fastapi.testclient import TestClient

from app.api.auth import complete_google_oauth_callback
from app.core.config import get_settings
from app.main import app
from app.models.analytics import BrokerConnection
from app.models.user import EmailVerificationToken, User


def test_consumer_email_registration_verification_onboarding_and_profile(db_session):
    client = TestClient(app)

    # 1. Consumer signup with Email + Full Name + Password only (no username, no API keys)
    reg = client.post(
        "/api/auth/register",
        json={
            "email": "ordinary.trader@example.com",
            "full_name": "Kiran Rao",
            "password": "SafePassword99!",
        },
    )
    assert reg.status_code == 201, reg.text
    r_data = reg.json()
    assert r_data["user"]["email_verified"] is False
    assert r_data["user"]["onboarding_completed"] is False
    assert r_data["user"]["auth_provider"] == "password"
    headers = {"Authorization": f"Bearer {r_data['access_token']}"}

    # 2. Sign in with EMAIL (not just username) works seamlessly
    login_res = client.post(
        "/api/auth/login",
        json={"username": "ordinary.trader@example.com", "password": "SafePassword99!"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["user"]["email"] == "ordinary.trader@example.com"

    # 3. Email verification token validation
    import hashlib
    import secrets
    from datetime import timedelta
    from app.core.market_hours import now_ist

    raw_ver = secrets.token_urlsafe(32)
    db_session.add(EmailVerificationToken(
        user_id=r_data["user"]["id"],
        token_hash=hashlib.sha256(raw_ver.encode("utf-8")).hexdigest(),
        expires_at=now_ist() + timedelta(hours=24),
        used=False,
    ))
    db_session.commit()

    ver_ok = client.post("/api/auth/verify-email", json={"token": raw_ver})
    assert ver_ok.status_code == 200 and ver_ok.json()["email_verified"] is True
    # Replaying verification token rejected
    ver_replay = client.post("/api/auth/verify-email", json={"token": raw_ver})
    assert ver_replay.status_code == 400

    # 4. First-time onboarding persists selected preferred_broker & leaves broker connections isolated
    onb = client.post(
        "/api/auth/complete-onboarding",
        headers=headers,
        json={"preferred_broker": "ZERODHA_KITE", "chosen_path": "paper"},
    )
    assert onb.status_code == 200
    me_after = client.get("/api/auth/me", headers=headers).json()
    assert me_after["onboarding_completed"] is True
    assert me_after["preferred_broker"] == "ZERODHA_KITE"
    assert me_after["email_verified"] is True

    # 5. Profile update & logout-all invalidates existing JWT cleanly
    prof = client.patch("/api/auth/profile", headers=headers, json={"full_name": "Kiran K Rao", "preferred_broker": "DHAN"})
    assert prof.status_code == 200
    assert prof.json()["full_name"] == "Kiran K Rao"
    assert prof.json()["preferred_broker"] == "DHAN"

    out_all = client.post("/api/auth/logout-all", headers=headers)
    assert out_all.status_code == 200
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_google_oauth_flow_with_pkce_and_broker_separation(db_session):
    client = TestClient(app)
    cfg = get_settings()

    # Providers reports disabled when env missing
    prev_id, prev_sec = cfg.GOOGLE_CLIENT_ID, cfg.GOOGLE_CLIENT_SECRET
    cfg.GOOGLE_CLIENT_ID = ""
    cfg.GOOGLE_CLIENT_SECRET = ""
    assert client.get("/api/auth/providers").json()["google_enabled"] is False
    assert client.post("/api/auth/google/start", json={}).status_code == 400

    cfg.GOOGLE_CLIENT_ID = "google-client-123.apps.googleusercontent.com"
    cfg.GOOGLE_CLIENT_SECRET = "google-client-secret-xyz"
    try:
        assert client.get("/api/auth/providers").json()["google_enabled"] is True

        start = client.post("/api/auth/google/start", json={"return_origin": "http://localhost:5173"})
        assert start.status_code == 200
        g_url = start.json()["oauth_url"]
        assert "accounts.google.com/o/oauth2/v2/auth" in g_url
        assert "code_challenge_method=S256" in g_url
        cookie_state = start.cookies.get("tp_google_state")
        state_val = parse_qs(urlparse(g_url).query)["state"][0]

        def google_mock(request: httpx.Request) -> httpx.Response:
            if "oauth2.googleapis.com/token" in str(request.url):
                return httpx.Response(200, json={"access_token": "goog-access-tok-1"})
            if "openidconnect.googleapis.com/v1/userinfo" in str(request.url):
                return httpx.Response(
                    200,
                    json={
                        "sub": "google-sub-999111",
                        "email": "priya.nair@gmail.com",
                        "email_verified": True,
                        "name": "Priya Nair",
                    },
                )
            return httpx.Response(404)

        cb = complete_google_oauth_callback(
            params={"code": "goog-auth-code-1", "state": state_val},
            cookie_state=cookie_state,
            default_frontend_origin="http://localhost:5173",
            db=db_session,
            http_client=httpx.Client(transport=httpx.MockTransport(google_mock)),
        )
        assert cb["ok"] is True
        handoff_code = parse_qs(urlparse(cb["redirect_url"]).query)["auth_handoff"][0]

        sess = client.post("/api/auth/broker-handoff", json={"code": handoff_code})
        assert sess.status_code == 200, sess.text
        s_data = sess.json()
        assert s_data["user"]["email"] == "priya.nair@gmail.com"
        assert s_data["user"]["email_verified"] is True
        assert s_data["user"]["auth_provider"] == "google"
        assert s_data["user"]["onboarding_completed"] is False

        # Google authentication NEVER grants live brokerage authorization
        conns = client.get("/api/brokers/connections", headers={"Authorization": f"Bearer {s_data['access_token']}"}).json()
        assert [c["broker_name"] for c in conns] == ["SIMULATED"]
    finally:
        cfg.GOOGLE_CLIENT_ID = prev_id
        cfg.GOOGLE_CLIENT_SECRET = prev_sec
