from abc import ABC, abstractmethod
import base64
from datetime import datetime, timedelta
import hashlib
import secrets
from typing import Any, Optional
import uuid

import httpx

from app.core.config import get_settings
from app.core.market_hours import now_ist
from app.engines.market_data import market_data_engine


def create_broker_http_client(timeout_seconds: float = 10.0) -> httpx.Client:
    """Create an httpx.Client routed exclusively through the configured static-IP proxy when set."""
    proxy_url = (get_settings().BROKER_OUTBOUND_PROXY_URL or "").strip()
    if proxy_url:
        return httpx.Client(timeout=timeout_seconds, proxy=proxy_url)
    return httpx.Client(timeout=timeout_seconds)


def generate_pkce_pair() -> tuple[str, str]:
    """Generate RFC 7636 PKCE (code_verifier, code_challenge_S256)."""
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


SUPPORTED_BROKERS: dict[str, dict[str, Any]] = {
    "SIMULATED": {
        "name": "Virtual Paper Account",
        "technical_name": "Simulated Paper Broker",
        "supports_live": False,
        "supports_sandbox": True,
        "oauth_supported": False,
        "multi_user_supported": True,
        "multi_user_mode": "BUILT_IN_VIRTUAL",
        "developer_demat_required": False,
        "individual_setup_supported": False,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "capabilities": ["Paper Stocks", "Paper Options (CE/PE)", "Virtual ₹10,00,000"],
        "max_orders_per_sec": 10,
        "auth_method": "Internal Simulation Engine",
        "trader_auth_label": "Built-in Paper Trading",
        "trader_auth_description": "Instant virtual ₹10,00,000 paper trading workspace. Real orders are never placed.",
        "docs_url": "",
        "developer_portal_url": "",
        "api_cost_summary": "Free built-in simulation.",
        "required_permissions_summary": ["Virtual Market Replay", "Simulated Paper Execution"],
        "required_fields": [],
        "individual_fields": [],
        "partner_approval_notes": "Built-in virtual broker.",
        "individual_setup_steps": [],
        "sebi_notes": "Virtual execution only. Orders never leave TradePulse Pro.",
    },
    "ANGEL_ONE": {
        "name": "Angel One",
        "technical_name": "SmartAPI",
        "supports_live": True,
        "supports_sandbox": False,
        "oauth_supported": True,
        "multi_user_supported": True,
        "multi_user_mode": "DEVELOPER_PORTAL_NO_DEMAT",
        "developer_demat_required": False,
        "individual_setup_supported": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "capabilities": ["Equity Delivery & Intraday", "F&O / Options (CE & PE)", "Holdings & Positions", "Live Margins"],
        "max_orders_per_sec": 10,
        "auth_method": "Official Angel One SmartAPI Publisher OAuth Redirect",
        "trader_auth_label": "Sign in with Angel One (Official Login + OTP/TOTP)",
        "trader_auth_description": "Redirects directly to Angel One's official login page so you enter your Client ID, PIN & TOTP only on Angel One.",
        "docs_url": "https://smartapi.angelbroking.com/docs",
        "developer_portal_url": "https://smartapi.angelone.in/",
        "api_cost_summary": "Angel One SmartAPI app registration is free. Developer portal signup does not require an Angel One Demat account (Client ID is optional on registration).",
        "required_permissions_summary": ["SmartAPI Publisher Login", "RMS Funds & Margin", "Holdings & Positions", "Order Book & Placement"],
        "required_fields": ["api_key"],
        "individual_fields": ["api_key"],
        "partner_approval_notes": "Developers can register at smartapi.angelone.in with email only (Client ID optional) and create a Publisher Login app using the platform callback URL. Multi-user automated execution remains subject to SEBI static IP & exchange empanelment rules.",
        "individual_setup_steps": [
            "Log in or register on smartapi.angelone.in using your email.",
            "Click Create an App, choose Trading / Publisher API, and paste your TradePulse callback URL.",
            "Enter only your SmartAPI API Key below, then sign in on Angel One's official login screen.",
        ],
        "sebi_notes": "Never collect PIN or TOTP inside TradePulse Pro; use official SmartAPI publisher redirect with registered static IP for live orders.",
    },
    "DHAN": {
        "name": "Dhan",
        "technical_name": "DhanHQ API v2",
        "supports_live": True,
        "supports_sandbox": True,
        "oauth_supported": True,
        "multi_user_supported": True,
        "multi_user_mode": "PARTNER_APPROVAL_REQUIRED",
        "developer_demat_required": False,
        "individual_setup_supported": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "capabilities": ["Equity Delivery & Intraday", "NIFTY/BANKNIFTY/SENSEX Options", "Holdings & Funds", "Sandbox Testing"],
        "max_orders_per_sec": 10,
        "auth_method": "Official Dhan Partner Consent OAuth2 (Multi-User) or Individual Access Token",
        "trader_auth_label": "Official Dhan Consent Sign-In",
        "trader_auth_description": "Authorize TradePulse Pro safely on Dhan's official consent page without sharing your password, PIN, or OTP.",
        "docs_url": "https://dhanhq.co/docs/v2/",
        "developer_portal_url": "https://web.dhan.co/",
        "api_cost_summary": "Partner OAuth credentials (partner_id & partner_secret) are issued via Dhan partnership onboarding (api@dhan.co). Individual Trading API keys on web.dhan.co are available to active Dhan clients.",
        "required_permissions_summary": ["Dhan Partner Consent or Individual API Token", "Funds & Margin Sync", "Holdings & Positions", "Order Routing"],
        "required_fields": ["partner_id", "partner_secret"],
        "individual_fields": ["client_id", "access_token"],
        "partner_approval_notes": "Dhan supports true multi-user third-party login without a developer Demat account once approved as a Dhan Partner (api@dhan.co provides partner_id and partner_secret). Without partner approval, individual Dhan users can connect their own personal Dhan Client ID + daily Access Token privately.",
        "individual_setup_steps": [
            "Open web.dhan.co and go to My Profile -> Access DhanHQ APIs.",
            "Copy your Dhan Client ID and generate a daily Trading Access Token (or Sandbox token).",
            "Paste them privately below — stored encrypted only for your account and never shared.",
        ],
        "sebi_notes": "Requires Dhan Data/Trading API activation, registered Static IPv4 whitelist, daily 24h session refresh, and SEBI Algo ID tagging.",
    },
    "ZERODHA_KITE": {
        "name": "Zerodha",
        "technical_name": "Kite Connect v3",
        "supports_live": True,
        "supports_sandbox": False,
        "oauth_supported": True,
        "multi_user_supported": True,
        "multi_user_mode": "PARTNER_APPROVAL_REQUIRED",
        "developer_demat_required": True,
        "individual_setup_supported": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "capabilities": ["Equity Delivery & Intraday", "NSE/BSE F&O & Options", "Holdings & Margins", "Order Execution"],
        "max_orders_per_sec": 10,
        "auth_method": "Official Zerodha Kite OAuth2 (Partner Approval Required for Multi-User; Free Personal Plan for Individual Traders)",
        "trader_auth_label": "Official Zerodha Login (2FA + App Code)",
        "trader_auth_description": "Sign in safely on kite.zerodha.com using your Zerodha ID, password, and 2FA App Code.",
        "docs_url": "https://kite.trade/docs/connect/v3/",
        "developer_portal_url": "https://developers.kite.trade/",
        "api_cost_summary": "Individual traders: Kite Personal plan is ₹0/month (orders, portfolio, margins; no live quotes) or Connect plan ₹500/month (adds live WebSockets & historical data; waived at ₹2,000 monthly brokerage). Multi-user commercial apps require custom Zerodha partnership terms.",
        "required_permissions_summary": ["User Profile & Margins", "Holdings & Positions", "Order Placement", "Daily 06:00 IST OAuth Login"],
        "required_fields": ["api_key", "api_secret"],
        "individual_fields": ["api_key", "api_secret"],
        "partner_approval_notes": "Zerodha restricts self-serve Kite Connect apps to a single Zerodha User ID and requires a Zerodha account to sign up at developers.kite.trade. Multi-user platform login requires formal compliance & commercial partnership approval from kiteconnect@zerodha.com.",
        "individual_setup_steps": [
            "Sign in at developers.kite.trade with your own Zerodha account and create a Personal (₹0) or Connect (₹500/mo) app.",
            "Paste your TradePulse callback URL into the Kite app Redirect URL field.",
            "Save your own API Key & API Secret below — TradePulse immediately redirects you to kite.zerodha.com to sign in.",
        ],
        "sebi_notes": "Requires daily 06:00 IST OAuth re-login, registered Static IPv4 whitelisting for orders, and SEBI Algo compliance.",
    },
    "FYERS": {
        "name": "Fyers",
        "technical_name": "FYERS API v3",
        "supports_live": True,
        "supports_sandbox": False,
        "oauth_supported": True,
        "multi_user_supported": True,
        "multi_user_mode": "PARTNER_APPROVAL_REQUIRED",
        "developer_demat_required": True,
        "individual_setup_supported": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "capabilities": ["Equity & F&O", "Options Trading (CE/PE)", "Holdings & Tradebook", "Funds & Margin"],
        "max_orders_per_sec": 10,
        "auth_method": "Official Fyers OAuth2 v3 (Third-Party Approval for Multi-User; Free Individual App supported)",
        "trader_auth_label": "Official Fyers Sign-In",
        "trader_auth_description": "Sign in cleanly on Fyers's official OAuth v3 page and return to your dashboard automatically.",
        "docs_url": "https://myapi.fyers.in/docsv3",
        "developer_portal_url": "https://myapi.fyers.in/dashboard/",
        "api_cost_summary": "FYERS API v3 is free for Fyers clients. Self-serve apps default to Individual (single client); multi-user Third-Party App classification requires approval via api-support@fyers.in.",
        "required_permissions_summary": ["OAuth2 Auth Code", "Profile & Funds", "Holdings & Orders", "Daily 06:30 IST Token Expiry"],
        "required_fields": ["api_key", "api_secret"],
        "individual_fields": ["api_key", "api_secret"],
        "partner_approval_notes": "Fyers self-serve dashboard creates an Individual App (works only for the creator's own Fyers Client ID). Request Third-Party App conversion from api-support@fyers.in for multi-user support.",
        "individual_setup_steps": [
            "Open myapi.fyers.in/dashboard using your Fyers account and click Create App.",
            "Set the Redirect URL to the TradePulse callback URL shown below.",
            "Save your App ID and Secret Key privately — TradePulse sends you straight to Fyers's official sign-in page.",
        ],
        "sebi_notes": "Tokens expire daily at 06:30 AM IST. Static IPv4 compliance required for automated live execution.",
    },
    "UPSTOX": {
        "name": "Upstox",
        "technical_name": "Upstox API v2",
        "supports_live": True,
        "supports_sandbox": True,
        "oauth_supported": True,
        "multi_user_supported": True,
        "multi_user_mode": "PARTNER_APPROVAL_REQUIRED",
        "developer_demat_required": True,
        "individual_setup_supported": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "capabilities": ["Equity Delivery & Intraday", "Futures & Options", "Holdings & Tradebook", "Upstox Sandbox"],
        "max_orders_per_sec": 10,
        "auth_method": "Official Upstox OAuth2 (Business API Approval Required for Multi-User; Free Individual App)",
        "trader_auth_label": "Official Upstox Sign-In",
        "trader_auth_description": "Sign in on Upstox's official OAuth dialog using your mobile OTP and PIN.",
        "docs_url": "https://upstox.com/developer/api-documentation/",
        "developer_portal_url": "https://account.upstox.com/developer/apps",
        "api_cost_summary": "Upstox API v2 is free for active Upstox account holders. Multi-user Business/Partner API onboarding requires formal Upstox partnership review, and API market data cannot be redistributed across users.",
        "required_permissions_summary": ["OAuth2 Authorization Code", "Profile & Holdings", "Funds & Margin", "Order Execution"],
        "required_fields": ["api_key", "api_secret"],
        "individual_fields": ["api_key", "api_secret"],
        "partner_approval_notes": "Creating an app on account.upstox.com/developer/apps requires an active Upstox trading account, and Upstox restricts public third-party Business API apps pending partner approval & data compliance.",
        "individual_setup_steps": [
            "Log in to account.upstox.com/developer/apps with your own Upstox account and create a new app.",
            "Paste the TradePulse callback URL as the Redirect URI.",
            "Save your API Key and Secret privately below, then sign in directly via Upstox OAuth.",
        ],
        "sebi_notes": "Requires daily OAuth2 re-login (~03:30 IST expiry), Static IPv4 whitelisting, and exchange algo order tagging.",
    },
    "GROWW": {
        "name": "Groww",
        "technical_name": "Groww Trade API",
        "supports_live": True,
        "supports_sandbox": False,
        "oauth_supported": False,
        "multi_user_supported": False,
        "multi_user_mode": "INDIVIDUAL_ONLY",
        "developer_demat_required": True,
        "individual_setup_supported": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "capabilities": ["Equity (CASH)", "F&O Contracts", "Demat Holdings", "Positions & Order Status"],
        "max_orders_per_sec": 10,
        "auth_method": "Individual Account Groww Trade API Token (No Multi-User OAuth Portal)",
        "trader_auth_label": "Individual Groww API Connection",
        "trader_auth_description": "Connect your own personal Groww Trading API token securely for your isolated TradePulse account.",
        "docs_url": "https://groww.in/trade-api",
        "developer_portal_url": "https://groww.in/trade-api",
        "api_cost_summary": "Groww Trade API requires a personal Groww trading account and a Groww Trade API developer plan (trial / monthly subscription on groww.in/trade-api).",
        "required_permissions_summary": ["Individual Bearer Token", "Order Create & Detail", "Demat Holdings & Positions"],
        "required_fields": [],
        "individual_fields": ["access_token"],
        "partner_approval_notes": "Groww currently provides a single-account Trading API only and does not offer a public third-party multi-user OAuth portal. Individual Groww traders can connect their own personal token cleanly in isolated mode.",
        "individual_setup_steps": [
            "Visit groww.in/trade-api with your Groww account and activate a Trading API token.",
            "Paste your daily Groww Access Token privately below — never shared with any other user.",
            "TradePulse verifies your profile and syncs your real Groww holdings and positions.",
        ],
        "sebi_notes": "Groww daily tokens expire each morning (~06:00 AM IST). Automated trading requires SEBI static IP compliance.",
    },
}


class BrokerAdapter(ABC):
    broker_code: str = "BASE"

    @abstractmethod
    def verify_session(self) -> dict[str, Any]:
        ...

    @abstractmethod
    def get_profile(self) -> dict[str, Any]:
        ...

    @abstractmethod
    def get_funds(self) -> dict[str, Any]:
        ...

    @abstractmethod
    def get_holdings(self) -> list[dict[str, Any]]:
        ...

    @abstractmethod
    def get_trades(self) -> list[dict[str, Any]]:
        ...

    @abstractmethod
    def calculate_margin(self, order_req: dict[str, Any]) -> dict[str, Any]:
        ...

    @abstractmethod
    def place_order(self, order_req: dict[str, Any]) -> dict[str, Any]:
        ...

    @abstractmethod
    def modify_order(self, broker_order_id: str, modify_req: dict[str, Any]) -> dict[str, Any]:
        ...

    @abstractmethod
    def cancel_order(self, broker_order_id: str) -> dict[str, Any]:
        ...

    @abstractmethod
    def get_order_status(self, client_order_id: str, broker_order_id: Optional[str] = None) -> dict[str, Any]:
        ...

    @abstractmethod
    def get_orders(self) -> list[dict[str, Any]]:
        ...

    @abstractmethod
    def get_positions(self) -> list[dict[str, Any]]:
        ...


class SimulatedBrokerAdapter(BrokerAdapter):
    """
    Realistic simulated broker for Paper Trading.
    Applies bid-ask spread & slippage instead of assuming zero-cost LTP fills.
    """

    broker_code = "SIMULATED"

    def __init__(self, slippage_bps: float = 5.0) -> None:
        self.slippage_bps = slippage_bps
        self._orders: dict[str, dict[str, Any]] = {}

    def verify_session(self) -> dict[str, Any]:
        return {"connected": True, "broker": "SIMULATED", "message": "Virtual simulation broker active."}

    def get_profile(self) -> dict[str, Any]:
        return {"account_name": "Paper Trading Workspace", "client_id": "PAPER-SIM", "segments": ["NSE", "BSE", "NFO", "BFO"]}

    def get_funds(self) -> dict[str, Any]:
        return {"source": "SIMULATED", "is_simulated": True}

    def get_holdings(self) -> list[dict[str, Any]]:
        return []

    def get_trades(self) -> list[dict[str, Any]]:
        return []

    def calculate_margin(self, order_req: dict[str, Any]) -> dict[str, Any]:
        qty = int(order_req.get("quantity", 0))
        ltp = float(order_req.get("price") or 0)
        if ltp <= 0:
            q = market_data_engine.get_quote(order_req.get("trading_symbol", "")) or {}
            ltp = float(q.get("ltp", 0))
        mult = 3.0 if order_req.get("transaction_type", "BUY").upper() == "SELL" and order_req.get("intent") == "OPEN_SHORT" else 1.0
        return {"required_margin": round(qty * ltp * mult, 2), "is_simulated": True}

    def place_order(self, order_req: dict[str, Any]) -> dict[str, Any]:
        client_order_id = order_req["client_order_id"]
        if client_order_id in self._orders:
            return self._orders[client_order_id]

        symbol = order_req["trading_symbol"]
        tx_type = order_req["transaction_type"].upper()
        order_type = order_req.get("order_type", "MARKET").upper()
        qty = int(order_req["quantity"])
        limit_price = float(order_req.get("price") or 0)

        quote = market_data_engine.get_quote(symbol)
        if not quote:
            res = {
                "broker_order_id": None,
                "status": "REJECTED",
                "filled_quantity": 0,
                "average_fill_price": 0.0,
                "slippage": 0.0,
                "message": f"No quote available for {symbol}.",
            }
            self._orders[client_order_id] = res
            return res

        ltp = float(quote["ltp"])
        bid = float(quote.get("bid_price") or ltp * 0.999)
        ask = float(quote.get("ask_price") or ltp * 1.001)

        if order_type in ("LIMIT", "SL", "SL-M"):
            if order_type == "LIMIT" and tx_type == "BUY" and limit_price < ask:
                res = {
                    "broker_order_id": f"SIM-{uuid.uuid4().hex[:10].upper()}",
                    "status": "PENDING",
                    "filled_quantity": 0,
                    "average_fill_price": 0.0,
                    "slippage": 0.0,
                    "message": f"Limit BUY queued at ₹{limit_price:.2f} (current ask ₹{ask:.2f}).",
                }
                self._orders[client_order_id] = res
                return res
            if order_type == "LIMIT" and tx_type == "SELL" and limit_price > bid:
                res = {
                    "broker_order_id": f"SIM-{uuid.uuid4().hex[:10].upper()}",
                    "status": "PENDING",
                    "filled_quantity": 0,
                    "average_fill_price": 0.0,
                    "slippage": 0.0,
                    "message": f"Limit SELL queued at ₹{limit_price:.2f} (current bid ₹{bid:.2f}).",
                }
                self._orders[client_order_id] = res
                return res

        slip_mult = self.slippage_bps / 10000.0
        if tx_type == "BUY":
            fill_price = round(ask * (1.0 + slip_mult), 2)
            slippage = round(max(0.0, fill_price - ltp), 4)
        else:
            fill_price = round(max(0.05, bid * (1.0 - slip_mult)), 2)
            slippage = round(max(0.0, ltp - fill_price), 4)

        res = {
            "broker_order_id": f"SIM-{uuid.uuid4().hex[:10].upper()}",
            "status": "FULLY_FILLED",
            "filled_quantity": qty,
            "average_fill_price": fill_price,
            "slippage": slippage,
            "message": f"Simulated {tx_type} filled at ₹{fill_price:.2f} (includes bid/ask spread + {self.slippage_bps} bps slippage).",
        }
        self._orders[client_order_id] = res
        return res

    def modify_order(self, broker_order_id: str, modify_req: dict[str, Any]) -> dict[str, Any]:
        return {"broker_order_id": broker_order_id, "status": "PENDING", "message": "Simulated order updated."}

    def cancel_order(self, broker_order_id: str) -> dict[str, Any]:
        return {"broker_order_id": broker_order_id, "status": "CANCELLED", "message": "Simulated order cancelled."}

    def get_order_status(self, client_order_id: str, broker_order_id: Optional[str] = None) -> dict[str, Any]:
        return self._orders.get(client_order_id, {"status": "UNKNOWN", "message": "Order not found in simulator."})

    def get_orders(self) -> list[dict[str, Any]]:
        return list(self._orders.values())

    def get_positions(self) -> list[dict[str, Any]]:
        return []


class BaseHTTPLiveBrokerAdapter(BrokerAdapter):
    """Shared HTTP client & resilient status/timeout handling for official REST broker APIs."""

    def __init__(
        self,
        broker_code: str,
        base_url: str,
        credentials: dict[str, Any],
        timeout_seconds: float = 10.0,
        http_client: Optional[httpx.Client] = None,
    ) -> None:
        self.broker_code = broker_code
        self.base_url = base_url.rstrip("/")
        self.credentials = credentials or {}
        self.timeout_seconds = timeout_seconds
        self._client = http_client

    def _request(self, method: str, path: str, headers: dict[str, str], json_body: Optional[dict] = None, params: Optional[dict] = None) -> tuple[int, dict[str, Any]]:
        url = f"{self.base_url}{path}"
        if self._client is not None:
            resp = self._client.request(method, url, headers=headers, json=json_body, params=params, timeout=self.timeout_seconds)
        else:
            with create_broker_http_client(timeout_seconds=self.timeout_seconds) as client:
                resp = client.request(method, url, headers=headers, json=json_body, params=params)
        try:
            payload = resp.json() if resp.content else {}
        except Exception:
            payload = {"raw_text": resp.text[:400]}
        if not isinstance(payload, dict):
            payload = {"items": payload}
        return resp.status_code, payload

    def _map_status(self, raw_status: Optional[str], filled_qty: int = 0, total_qty: int = 0) -> str:
        s = (raw_status or "").strip().upper()
        if s in ("TRADED", "COMPLETE", "FILLED", "EXECUTED"):
            return "PARTIALLY_FILLED" if (0 < filled_qty < total_qty) else "FULLY_FILLED"
        if s in ("PART_TRADED", "PARTIALLY_FILLED", "PARTIAL"):
            return "PARTIALLY_FILLED"
        if s in ("TRANSIT", "PENDING", "OPEN", "TRIGGER PENDING", "VALIDATION PENDING"):
            return "PENDING"
        if s in ("CANCELLED", "CANCELED"):
            return "CANCELLED"
        if s in ("REJECTED", "FAILED", "ERROR"):
            return "REJECTED"
        if s in ("ACKNOWLEDGED", "SUBMITTED"):
            return "ACKNOWLEDGED"
        return "UNKNOWN"


class DhanHQAdapter(BaseHTTPLiveBrokerAdapter):
    """Official DhanHQ v2 REST Adapter (supports Sandbox and Live endpoints)."""

    def __init__(self, credentials: dict[str, Any], sandbox_mode: bool = False, http_client: Optional[httpx.Client] = None) -> None:
        base_url = "https://sandbox.dhan.co/v2" if sandbox_mode else "https://api.dhan.co/v2"
        super().__init__("DHAN", base_url, credentials, http_client=http_client)
        self.client_id = str(credentials.get("client_id", ""))
        self.access_token = str(credentials.get("access_token", ""))

    def _headers(self) -> dict[str, str]:
        return {"access-token": self.access_token, "Content-Type": "application/json", "Accept": "application/json"}

    def verify_session(self) -> dict[str, Any]:
        if not self.access_token or not self.client_id:
            return {"connected": False, "message": "Missing Dhan client_id or access_token."}
        try:
            code, data = self._request("GET", "/fundlimit", self._headers())
            if code == 200:
                return {
                    "connected": True,
                    "broker": "DHAN",
                    "funds": self._normalize_funds(data),
                    "token_expires_at": (now_ist() + timedelta(hours=24)).isoformat(),
                    "message": "DhanHQ v2 session verified cleanly.",
                }
            return {"connected": False, "status_code": code, "message": data.get("errorMessage") or data.get("message") or f"HTTP {code}"}
        except httpx.TimeoutException:
            return {"connected": False, "message": "DhanHQ API verification timed out."}
        except Exception as exc:
            return {"connected": False, "message": f"DhanHQ connection error: {exc}"}

    def _normalize_funds(self, data: dict[str, Any]) -> dict[str, Any]:
        avail = float(data.get("availabelBalance") or data.get("availableBalance") or 0.0)
        used = float(data.get("utilizedAmount") or 0.0)
        collat = float(data.get("collateralAmount") or 0.0)
        sod = float(data.get("sodLimit") or avail + used)
        return {
            "available_balance": round(avail, 2),
            "used_margin": round(used, 2),
            "available_margin": round(avail + collat, 2),
            "collateral": round(collat, 2),
            "equity": round(sod, 2),
            "synced_at": now_ist().isoformat(),
            "source": "DHAN",
            "is_simulated": False,
        }

    def get_funds(self) -> dict[str, Any]:
        code, data = self._request("GET", "/fundlimit", self._headers())
        if code != 200:
            raise RuntimeError(data.get("errorMessage") or f"DhanHQ fundlimit failed ({code}).")
        return self._normalize_funds(data)

    def get_profile(self) -> dict[str, Any]:
        code, data = self._request("GET", "/profile", self._headers())
        if code != 200:
            return {"account_name": f"Dhan ({self.client_id})", "client_id": self.client_id, "segments": ["NSE", "BSE", "NFO"]}
        raw_seg = str(data.get("activeSegment") or "NSE, BSE, NFO")
        segs = [s.strip() for s in raw_seg.replace("|", ",").split(",") if s.strip()]
        return {
            "account_name": str(data.get("dhanClientName") or f"Dhan ({self.client_id})"),
            "client_id": str(data.get("dhanClientId") or self.client_id),
            "segments": segs or ["NSE", "BSE", "NFO"],
        }

    def get_holdings(self) -> list[dict[str, Any]]:
        code, data = self._request("GET", "/holdings", self._headers())
        if code != 200:
            return []
        items = data.get("items") if isinstance(data.get("items"), list) else []
        return [
            {
                "trading_symbol": str(h.get("tradingSymbol") or ""),
                "exchange": str(h.get("exchange") or "NSE"),
                "quantity": int(h.get("totalQty") or h.get("dpQty") or 0),
                "average_price": float(h.get("avgCostPrice") or 0),
                "last_price": float(h.get("lastTradedPrice") or h.get("avgCostPrice") or 0),
            }
            for h in items
            if int(h.get("totalQty") or h.get("dpQty") or 0) > 0
        ]

    def get_trades(self) -> list[dict[str, Any]]:
        code, data = self._request("GET", "/trades", self._headers())
        if code != 200:
            return []
        return data.get("items") if isinstance(data.get("items"), list) else []

    def calculate_margin(self, order_req: dict[str, Any]) -> dict[str, Any]:
        body = {
            "dhanClientId": self.client_id,
            "exchangeSegment": "NSE_FNO" if order_req.get("exchange") in ("NFO", "BFO") else "NSE_EQ",
            "transactionType": order_req["transaction_type"].upper(),
            "quantity": int(order_req["quantity"]),
            "productType": "INTRADAY" if order_req.get("product", "MIS") == "MIS" else "MARGIN",
            "securityId": str(order_req.get("security_id") or order_req["trading_symbol"]),
            "price": float(order_req.get("price") or 0),
        }
        code, data = self._request("POST", "/margincalculator", self._headers(), json_body=body)
        if code != 200:
            return {"required_margin": None, "error": data.get("errorMessage") or f"HTTP {code}"}
        return {
            "required_margin": float(data.get("totalMargin") or 0),
            "available_balance": float(data.get("availabelBalance") or data.get("availableBalance") or 0),
            "insufficient_balance": bool(data.get("insufficientBalance", False)),
            "is_simulated": False,
        }

    def place_order(self, order_req: dict[str, Any]) -> dict[str, Any]:
        exch = order_req.get("exchange", "NFO")
        seg = "NSE_FNO" if exch == "NFO" else ("BSE_FNO" if exch == "BFO" else ("BSE_EQ" if exch == "BSE" else "NSE_EQ"))
        prod = {"MIS": "INTRADAY", "NRML": "MARGIN", "CNC": "CNC"}.get(order_req.get("product", "MIS"), "INTRADAY")
        otype = {"MARKET": "MARKET", "LIMIT": "LIMIT", "SL": "STOP_LOSS", "SL-M": "STOP_LOSS_MARKET"}.get(order_req.get("order_type", "MARKET").upper(), "MARKET")
        body = {
            "dhanClientId": self.client_id,
            "correlationId": order_req["client_order_id"],
            "transactionType": order_req["transaction_type"].upper(),
            "exchangeSegment": seg,
            "productType": prod,
            "orderType": otype,
            "validity": "DAY",
            "tradingSymbol": order_req["trading_symbol"],
            "quantity": int(order_req["quantity"]),
            "price": float(order_req.get("price") or 0),
            "triggerPrice": float(order_req.get("trigger_price") or 0),
            "algoId": str(order_req.get("algo_id") or "99999"),
        }
        try:
            code, data = self._request("POST", "/orders", self._headers(), json_body=body)
            if code in (200, 201, 202):
                filled = int(data.get("filledQty") or data.get("filled_quantity") or 0)
                qty = int(order_req["quantity"])
                status = self._map_status(data.get("orderStatus") or data.get("status") or "SUBMITTED", filled, qty)
                return {
                    "broker_order_id": str(data.get("orderId") or ""),
                    "exchange_order_id": data.get("exchangeOrderId"),
                    "status": status,
                    "filled_quantity": filled,
                    "average_fill_price": float(data.get("averageTradedPrice") or data.get("price") or 0),
                    "slippage": 0.0,
                    "message": data.get("message") or f"Dhan order {status}",
                }
            return {
                "broker_order_id": None,
                "status": "REJECTED",
                "filled_quantity": 0,
                "average_fill_price": 0.0,
                "slippage": 0.0,
                "message": data.get("errorMessage") or data.get("message") or f"Dhan order rejected (HTTP {code})",
            }
        except httpx.TimeoutException:
            return {
                "broker_order_id": None,
                "status": "UNKNOWN",
                "filled_quantity": 0,
                "average_fill_price": 0.0,
                "slippage": 0.0,
                "message": "Timeout submitting order to DhanHQ. Marked UNKNOWN until reconciled.",
            }
        except Exception as exc:
            return {
                "broker_order_id": None,
                "status": "FAILED",
                "filled_quantity": 0,
                "average_fill_price": 0.0,
                "slippage": 0.0,
                "message": f"DhanHQ request failed: {exc}",
            }

    def modify_order(self, broker_order_id: str, modify_req: dict[str, Any]) -> dict[str, Any]:
        body = {
            "dhanClientId": self.client_id,
            "orderId": broker_order_id,
            "orderType": modify_req.get("order_type", "LIMIT"),
            "quantity": int(modify_req.get("quantity", 0)) if modify_req.get("quantity") else None,
            "price": float(modify_req.get("price") or 0),
            "triggerPrice": float(modify_req.get("trigger_price") or 0),
            "validity": "DAY",
        }
        body = {k: v for k, v in body.items() if v is not None}
        code, data = self._request("PUT", f"/orders/{broker_order_id}", self._headers(), json_body=body)
        if code in (200, 202):
            return {"broker_order_id": broker_order_id, "status": self._map_status(data.get("orderStatus") or "PENDING"), "message": "Dhan order modified."}
        return {"broker_order_id": broker_order_id, "status": "FAILED", "message": data.get("errorMessage") or f"HTTP {code}"}

    def cancel_order(self, broker_order_id: str) -> dict[str, Any]:
        code, data = self._request("DELETE", f"/orders/{broker_order_id}", self._headers())
        if code in (200, 202):
            return {"broker_order_id": broker_order_id, "status": "CANCELLED", "message": "Dhan order cancelled."}
        return {"broker_order_id": broker_order_id, "status": "FAILED", "message": data.get("errorMessage") or f"HTTP {code}"}

    def get_order_status(self, client_order_id: str, broker_order_id: Optional[str] = None) -> dict[str, Any]:
        path = f"/orders/{broker_order_id}" if broker_order_id else f"/orders/external/{client_order_id}"
        code, data = self._request("GET", path, self._headers())
        if code != 200:
            return {"status": "UNKNOWN", "message": data.get("errorMessage") or f"HTTP {code}"}
        qty = int(data.get("quantity") or 0)
        filled = int(data.get("filledQty") or 0)
        return {
            "broker_order_id": str(data.get("orderId") or broker_order_id or ""),
            "exchange_order_id": data.get("exchangeOrderId"),
            "status": self._map_status(data.get("orderStatus"), filled, qty),
            "filled_quantity": filled,
            "average_fill_price": float(data.get("averageTradedPrice") or 0),
            "message": data.get("omsErrorDescription") or data.get("orderStatus") or "",
        }

    def get_orders(self) -> list[dict[str, Any]]:
        code, data = self._request("GET", "/orders", self._headers())
        if code != 200:
            return []
        items = data.get("items") if isinstance(data.get("items"), list) else []
        return items

    def get_positions(self) -> list[dict[str, Any]]:
        code, data = self._request("GET", "/positions", self._headers())
        if code != 200:
            return []
        items = data.get("items") if isinstance(data.get("items"), list) else []
        return items


class ZerodhaKiteAdapter(BaseHTTPLiveBrokerAdapter):
    """Official Zerodha Kite Connect v3 REST Adapter."""

    def __init__(self, credentials: dict[str, Any], http_client: Optional[httpx.Client] = None) -> None:
        super().__init__("ZERODHA_KITE", "https://api.kite.trade", credentials, http_client=http_client)
        self.api_key = str(credentials.get("api_key", ""))
        self.api_secret = str(credentials.get("api_secret", ""))
        self.access_token = str(credentials.get("access_token", ""))

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"token {self.api_key}:{self.access_token}", "X-Kite-Version": "3"}

    @staticmethod
    def build_oauth_login_url(api_key: str, state: str = "") -> str:
        from urllib.parse import quote

        url = f"https://kite.zerodha.com/connect/login?v=3&api_key={quote(api_key)}"
        if state:
            url += f"&redirect_params={quote(f'state={state}', safe='')}"
        return url

    def exchange_request_token(self, request_token: str) -> dict[str, Any]:
        checksum = hashlib.sha256(f"{self.api_key}{request_token}{self.api_secret}".encode("utf-8")).hexdigest()
        # Kite expects form-encoded /session/token
        url = f"{self.base_url}/session/token"
        form = {"api_key": self.api_key, "request_token": request_token, "checksum": checksum}
        if self._client is not None:
            resp = self._client.post(url, data=form, headers={"X-Kite-Version": "3"}, timeout=self.timeout_seconds)
        else:
            with create_broker_http_client(timeout_seconds=self.timeout_seconds) as client:
                resp = client.post(url, data=form, headers={"X-Kite-Version": "3"})
        payload = resp.json() if resp.content else {}
        if resp.status_code == 200 and payload.get("data", {}).get("access_token"):
            self.access_token = payload["data"]["access_token"]
            return {"ok": True, "access_token": self.access_token, "user_id": payload["data"].get("user_id")}
        return {"ok": False, "message": payload.get("message") or f"Kite token exchange failed ({resp.status_code})"}

    def verify_session(self) -> dict[str, Any]:
        if not self.api_key or not self.access_token:
            return {"connected": False, "message": "Missing Kite api_key or daily access_token. Complete OAuth login first."}
        try:
            code, data = self._request("GET", "/user/margins", self._headers())
            if code == 200:
                return {
                    "connected": True,
                    "broker": "ZERODHA_KITE",
                    "funds": self._normalize_funds(data.get("data", {})),
                    "token_expires_at": (now_ist() + timedelta(hours=18)).isoformat(),
                    "message": "Zerodha Kite Connect v3 session verified.",
                }
            return {"connected": False, "message": data.get("message") or f"HTTP {code}"}
        except httpx.TimeoutException:
            return {"connected": False, "message": "Kite Connect request timed out."}
        except Exception as exc:
            return {"connected": False, "message": f"Kite Connect error: {exc}"}

    def _normalize_funds(self, data: dict[str, Any]) -> dict[str, Any]:
        eq = data.get("equity", {})
        avail = float(eq.get("available", {}).get("live_balance") or eq.get("available", {}).get("cash") or 0.0)
        used = float(eq.get("utilised", {}).get("debits") or 0.0)
        collat = float(eq.get("available", {}).get("collateral") or 0.0)
        net = float(eq.get("net") or avail)
        return {
            "available_balance": round(avail, 2),
            "used_margin": round(used, 2),
            "available_margin": round(net, 2),
            "collateral": round(collat, 2),
            "equity": round(net + used, 2),
            "synced_at": now_ist().isoformat(),
            "source": "ZERODHA_KITE",
            "is_simulated": False,
        }

    def get_funds(self) -> dict[str, Any]:
        code, data = self._request("GET", "/user/margins", self._headers())
        if code != 200:
            raise RuntimeError(data.get("message") or f"Kite margins failed ({code}).")
        return self._normalize_funds(data.get("data", {}))

    def calculate_margin(self, order_req: dict[str, Any]) -> dict[str, Any]:
        body = [{
            "exchange": order_req.get("exchange", "NFO"),
            "tradingsymbol": order_req["trading_symbol"],
            "transaction_type": order_req["transaction_type"].upper(),
            "variety": "regular",
            "product": order_req.get("product", "MIS"),
            "order_type": order_req.get("order_type", "MARKET"),
            "quantity": int(order_req["quantity"]),
            "price": float(order_req.get("price") or 0),
        }]
        url = f"{self.base_url}/margins/orders"
        if self._client is not None:
            resp = self._client.post(url, headers=self._headers(), json=body, timeout=self.timeout_seconds)
        else:
            with create_broker_http_client(timeout_seconds=self.timeout_seconds) as client:
                resp = client.post(url, headers=self._headers(), json=body)
        if resp.status_code != 200:
            return {"required_margin": None, "error": f"HTTP {resp.status_code}"}
        items = resp.json().get("data", [])
        total = float(items[0].get("total", 0)) if items else 0.0
        return {"required_margin": total, "is_simulated": False}

    def place_order(self, order_req: dict[str, Any]) -> dict[str, Any]:
        form = {
            "exchange": order_req.get("exchange", "NFO"),
            "tradingsymbol": order_req["trading_symbol"],
            "transaction_type": order_req["transaction_type"].upper(),
            "quantity": str(int(order_req["quantity"])),
            "product": order_req.get("product", "MIS"),
            "order_type": order_req.get("order_type", "MARKET").upper(),
            "price": str(float(order_req.get("price") or 0)),
            "trigger_price": str(float(order_req.get("trigger_price") or 0)),
            "validity": "DAY",
            "tag": str(order_req.get("algo_id") or order_req["client_order_id"])[:20],
        }
        url = f"{self.base_url}/orders/regular"
        try:
            if self._client is not None:
                resp = self._client.post(url, headers=self._headers(), data=form, timeout=self.timeout_seconds)
            else:
                with create_broker_http_client(timeout_seconds=self.timeout_seconds) as client:
                    resp = client.post(url, headers=self._headers(), data=form)
            payload = resp.json() if resp.content else {}
            if resp.status_code == 200 and payload.get("data", {}).get("order_id"):
                oid = str(payload["data"]["order_id"])
                return {
                    "broker_order_id": oid,
                    "status": "SUBMITTED",
                    "filled_quantity": 0,
                    "average_fill_price": 0.0,
                    "slippage": 0.0,
                    "message": f"Kite order submitted: {oid}",
                }
            return {
                "broker_order_id": None,
                "status": "REJECTED",
                "filled_quantity": 0,
                "average_fill_price": 0.0,
                "slippage": 0.0,
                "message": payload.get("message") or f"Kite rejected ({resp.status_code})",
            }
        except httpx.TimeoutException:
            return {
                "broker_order_id": None,
                "status": "UNKNOWN",
                "filled_quantity": 0,
                "average_fill_price": 0.0,
                "slippage": 0.0,
                "message": "Timeout submitting order to Zerodha Kite. Marked UNKNOWN until reconciled.",
            }
        except Exception as exc:
            return {
                "broker_order_id": None,
                "status": "FAILED",
                "filled_quantity": 0,
                "average_fill_price": 0.0,
                "slippage": 0.0,
                "message": f"Kite request error: {exc}",
            }

    def modify_order(self, broker_order_id: str, modify_req: dict[str, Any]) -> dict[str, Any]:
        form = {
            "order_type": modify_req.get("order_type", "LIMIT"),
            "quantity": str(int(modify_req.get("quantity", 0))),
            "price": str(float(modify_req.get("price") or 0)),
            "trigger_price": str(float(modify_req.get("trigger_price") or 0)),
        }
        url = f"{self.base_url}/orders/regular/{broker_order_id}"
        if self._client is not None:
            resp = self._client.put(url, headers=self._headers(), data=form, timeout=self.timeout_seconds)
        else:
            with create_broker_http_client(timeout_seconds=self.timeout_seconds) as client:
                resp = client.put(url, headers=self._headers(), data=form)
        if resp.status_code == 200:
            return {"broker_order_id": broker_order_id, "status": "PENDING", "message": "Kite order modified."}
        return {"broker_order_id": broker_order_id, "status": "FAILED", "message": f"Kite modify failed ({resp.status_code})."}

    def cancel_order(self, broker_order_id: str) -> dict[str, Any]:
        code, data = self._request("DELETE", f"/orders/regular/{broker_order_id}", self._headers())
        if code == 200:
            return {"broker_order_id": broker_order_id, "status": "CANCELLED", "message": "Kite order cancelled."}
        return {"broker_order_id": broker_order_id, "status": "FAILED", "message": data.get("message") or f"HTTP {code}"}

    def get_order_status(self, client_order_id: str, broker_order_id: Optional[str] = None) -> dict[str, Any]:
        if not broker_order_id:
            return {"status": "UNKNOWN", "message": "Missing Kite broker_order_id for reconciliation."}
        code, data = self._request("GET", f"/orders/{broker_order_id}", self._headers())
        if code != 200:
            return {"status": "UNKNOWN", "message": data.get("message") or f"HTTP {code}"}
        hist = data.get("data") or []
        latest = hist[-1] if isinstance(hist, list) and hist else {}
        qty = int(latest.get("quantity") or 0)
        filled = int(latest.get("filled_quantity") or 0)
        return {
            "broker_order_id": broker_order_id,
            "exchange_order_id": latest.get("exchange_order_id"),
            "status": self._map_status(latest.get("status"), filled, qty),
            "filled_quantity": filled,
            "average_fill_price": float(latest.get("average_price") or 0),
            "message": latest.get("status_message") or latest.get("status") or "",
        }

    def get_orders(self) -> list[dict[str, Any]]:
        code, data = self._request("GET", "/orders", self._headers())
        return data.get("data", []) if code == 200 and isinstance(data.get("data"), list) else []

    def get_positions(self) -> list[dict[str, Any]]:
        code, data = self._request("GET", "/portfolio/positions", self._headers())
        return (data.get("data") or {}).get("net", []) if code == 200 else []

    def get_profile(self) -> dict[str, Any]:
        code, data = self._request("GET", "/user/profile", self._headers())
        d = (data.get("data") or {}) if code == 200 else {}
        return {
            "account_name": str(d.get("user_name") or d.get("user_shortname") or "Zerodha Trader"),
            "client_id": str(d.get("user_id") or self.credentials.get("client_id") or ""),
            "segments": list(d.get("exchanges") or ["NSE", "BSE", "NFO"]),
        }

    def get_holdings(self) -> list[dict[str, Any]]:
        code, data = self._request("GET", "/portfolio/holdings", self._headers())
        if code != 200 or not isinstance(data.get("data"), list):
            return []
        return [
            {
                "trading_symbol": str(h.get("tradingsymbol") or ""),
                "exchange": str(h.get("exchange") or "NSE"),
                "quantity": int(h.get("quantity") or 0),
                "average_price": float(h.get("average_price") or 0),
                "last_price": float(h.get("last_price") or h.get("average_price") or 0),
            }
            for h in data["data"]
            if int(h.get("quantity") or 0) > 0
        ]

    def get_trades(self) -> list[dict[str, Any]]:
        code, data = self._request("GET", "/trades", self._headers())
        return data.get("data", []) if code == 200 and isinstance(data.get("data"), list) else []


class GenericOfficialRestAdapter(BaseHTTPLiveBrokerAdapter):
    """Official REST adapter for Angel One SmartAPI, Upstox v2, and Fyers v3."""

    def __init__(self, broker_code: str, credentials: dict[str, Any], http_client: Optional[httpx.Client] = None) -> None:
        base_urls = {
            "ANGEL_ONE": "https://apiconnect.angelbroking.com",
            "UPSTOX": "https://api.upstox.com",
            "FYERS": "https://api-t1.fyers.in/api/v3",
        }
        super().__init__(broker_code, base_urls[broker_code], credentials, http_client=http_client)
        self.access_token = str(credentials.get("access_token", ""))
        self.api_key = str(credentials.get("api_key") or credentials.get("app_id") or "")

    def _headers(self) -> dict[str, str]:
        if self.broker_code == "ANGEL_ONE":
            return {"Authorization": f"Bearer {self.access_token}", "X-PrivateKey": self.api_key, "Content-Type": "application/json"}
        if self.broker_code == "FYERS":
            return {"Authorization": f"{self.api_key}:{self.access_token}", "Content-Type": "application/json"}
        return {"Authorization": f"Bearer {self.access_token}", "Accept": "application/json", "Content-Type": "application/json"}

    def verify_session(self) -> dict[str, Any]:
        if not self.access_token:
            return {"connected": False, "message": f"Missing daily access_token for {self.broker_code}. Complete OAuth login."}
        try:
            funds = self.get_funds()
            return {
                "connected": True,
                "broker": self.broker_code,
                "funds": funds,
                "token_expires_at": (now_ist() + timedelta(hours=18)).isoformat(),
                "message": f"{self.broker_code} session verified.",
            }
        except Exception as exc:
            return {"connected": False, "message": f"{self.broker_code} verification failed: {exc}"}

    def get_funds(self) -> dict[str, Any]:
        paths = {
            "ANGEL_ONE": "/rest/secure/angelbroking/user/v1/getRMS",
            "UPSTOX": "/v2/user/get-funds-and-margin",
            "FYERS": "/funds",
        }
        code, data = self._request("GET", paths[self.broker_code], self._headers())
        if code != 200:
            raise RuntimeError(data.get("message") or f"{self.broker_code} funds failed ({code}).")
        d = data.get("data") or {}
        if self.broker_code == "ANGEL_ONE":
            avail = float(d.get("availablecash") or d.get("net") or 0)
            used = float(d.get("utiliseddebits") or 0)
        elif self.broker_code == "UPSTOX":
            eq = d.get("equity", {})
            avail = float(eq.get("available_margin") or 0)
            used = float(eq.get("used_margin") or 0)
        else:
            flist = data.get("fund_limit") or []
            avail = float(flist[0].get("equityAmount", 0)) if flist else 0.0
            used = 0.0
        return {
            "available_balance": round(avail, 2),
            "used_margin": round(used, 2),
            "available_margin": round(avail, 2),
            "collateral": 0.0,
            "equity": round(avail + used, 2),
            "synced_at": now_ist().isoformat(),
            "source": self.broker_code,
            "is_simulated": False,
        }

    def calculate_margin(self, order_req: dict[str, Any]) -> dict[str, Any]:
        return {"required_margin": None, "note": f"Check live margin directly on {self.broker_code} terminal.", "is_simulated": False}

    def place_order(self, order_req: dict[str, Any]) -> dict[str, Any]:
        paths = {
            "ANGEL_ONE": "/rest/secure/angelbroking/order/v1/placeOrder",
            "UPSTOX": "/v2/order/place",
            "FYERS": "/orders/sync",
        }
        body = {
            "symbol": order_req["trading_symbol"],
            "exchange": order_req.get("exchange", "NFO"),
            "transaction_type": order_req["transaction_type"].upper(),
            "quantity": int(order_req["quantity"]),
            "order_type": order_req.get("order_type", "MARKET").upper(),
            "product": order_req.get("product", "MIS"),
            "price": float(order_req.get("price") or 0),
            "trigger_price": float(order_req.get("trigger_price") or 0),
            "tag": str(order_req.get("algo_id") or "99999"),
        }
        try:
            code, data = self._request("POST", paths[self.broker_code], self._headers(), json_body=body)
            if code in (200, 201):
                oid = str((data.get("data") or {}).get("orderid") or (data.get("data") or {}).get("order_id") or data.get("id") or "")
                return {"broker_order_id": oid, "status": "SUBMITTED", "filled_quantity": 0, "average_fill_price": 0.0, "slippage": 0.0, "message": f"{self.broker_code} order submitted."}
            return {"broker_order_id": None, "status": "REJECTED", "filled_quantity": 0, "average_fill_price": 0.0, "slippage": 0.0, "message": data.get("message") or f"HTTP {code}"}
        except httpx.TimeoutException:
            return {"broker_order_id": None, "status": "UNKNOWN", "filled_quantity": 0, "average_fill_price": 0.0, "slippage": 0.0, "message": f"Timeout submitting to {self.broker_code}; marked UNKNOWN."}
        except Exception as exc:
            return {"broker_order_id": None, "status": "FAILED", "filled_quantity": 0, "average_fill_price": 0.0, "slippage": 0.0, "message": str(exc)}

    def modify_order(self, broker_order_id: str, modify_req: dict[str, Any]) -> dict[str, Any]:
        return {"broker_order_id": broker_order_id, "status": "FAILED", "message": f"Order modification for {self.broker_code} requires broker orderbook reference."}

    def cancel_order(self, broker_order_id: str) -> dict[str, Any]:
        return {"broker_order_id": broker_order_id, "status": "FAILED", "message": f"Cancel {broker_order_id} directly or via synchronized {self.broker_code} session."}

    def get_order_status(self, client_order_id: str, broker_order_id: Optional[str] = None) -> dict[str, Any]:
        return {"status": "UNKNOWN", "message": f"Awaiting {self.broker_code} orderbook poll."}

    def get_orders(self) -> list[dict[str, Any]]:
        paths = {
            "ANGEL_ONE": "/rest/secure/angelbroking/order/v1/getOrderBook",
            "UPSTOX": "/v2/order/retrieve-orders",
            "FYERS": "/orders",
        }
        code, data = self._request("GET", paths[self.broker_code], self._headers())
        if code != 200:
            return []
        if self.broker_code == "FYERS":
            return data.get("orderBook", []) if isinstance(data.get("orderBook"), list) else []
        return data.get("data", []) if isinstance(data.get("data"), list) else []

    def get_positions(self) -> list[dict[str, Any]]:
        paths = {
            "ANGEL_ONE": "/rest/secure/angelbroking/order/v1/getPosition",
            "UPSTOX": "/v2/portfolio/short-term-positions",
            "FYERS": "/positions",
        }
        code, data = self._request("GET", paths[self.broker_code], self._headers())
        if code != 200:
            return []
        if self.broker_code == "FYERS":
            return data.get("netPositions", []) if isinstance(data.get("netPositions"), list) else []
        return data.get("data", []) if isinstance(data.get("data"), list) else []

    def get_profile(self) -> dict[str, Any]:
        paths = {
            "ANGEL_ONE": "/rest/secure/angelbroking/user/v1/getProfile",
            "UPSTOX": "/v2/user/profile",
            "FYERS": "/profile",
        }
        code, data = self._request("GET", paths[self.broker_code], self._headers())
        d = (data.get("data") or {}) if code == 200 else {}
        if self.broker_code == "ANGEL_ONE":
            return {
                "account_name": str(d.get("name") or "Angel One Trader"),
                "client_id": str(d.get("clientcode") or self.credentials.get("client_id") or ""),
                "segments": list(d.get("exchanges") or ["NSE", "BSE", "NFO"]),
            }
        if self.broker_code == "UPSTOX":
            return {
                "account_name": str(d.get("user_name") or "Upstox Trader"),
                "client_id": str(d.get("user_id") or self.credentials.get("client_id") or ""),
                "segments": list(d.get("exchanges") or ["NSE", "BSE", "NFO"]),
            }
        return {
            "account_name": str(d.get("name") or "Fyers Trader"),
            "client_id": str(d.get("fy_id") or self.credentials.get("client_id") or ""),
            "segments": ["NSE", "BSE", "NFO"],
        }

    def get_holdings(self) -> list[dict[str, Any]]:
        paths = {
            "ANGEL_ONE": "/rest/secure/angelbroking/portfolio/v1/getHolding",
            "UPSTOX": "/v2/portfolio/long-term-holdings",
            "FYERS": "/holdings",
        }
        code, data = self._request("GET", paths[self.broker_code], self._headers())
        if code != 200:
            return []
        raw = data.get("holdings") if self.broker_code == "FYERS" else data.get("data")
        if not isinstance(raw, list):
            return []
        out = []
        for h in raw:
            qty = int(h.get("quantity") or h.get("holdingQty") or 0)
            if qty <= 0:
                continue
            out.append({
                "trading_symbol": str(h.get("tradingsymbol") or h.get("trading_symbol") or h.get("symbol") or ""),
                "exchange": str(h.get("exchange") or "NSE"),
                "quantity": qty,
                "average_price": float(h.get("averageprice") or h.get("average_price") or h.get("costPrice") or 0),
                "last_price": float(h.get("ltp") or h.get("last_price") or 0),
            })
        return out

    def get_trades(self) -> list[dict[str, Any]]:
        paths = {
            "ANGEL_ONE": "/rest/secure/angelbroking/order/v1/getTradeBook",
            "UPSTOX": "/v2/order/trades/get-trades-for-day",
            "FYERS": "/tradebook",
        }
        code, data = self._request("GET", paths[self.broker_code], self._headers())
        if code != 200:
            return []
        if self.broker_code == "FYERS":
            return data.get("tradeBook", []) if isinstance(data.get("tradeBook"), list) else []
        return data.get("data", []) if isinstance(data.get("data"), list) else []


class GrowwTradingAdapter(BaseHTTPLiveBrokerAdapter):
    """Official Groww Trade API REST Adapter (`https://api.groww.in`). Individual account bearer session."""

    def __init__(self, credentials: dict[str, Any], http_client: Optional[httpx.Client] = None) -> None:
        super().__init__("GROWW", "https://api.groww.in", credentials, http_client=http_client)
        self.access_token = str(credentials.get("access_token", "")).strip()

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.access_token}",
            "Accept": "application/json",
            "Content-Type": "application/json",
            "X-API-VERSION": "1.0",
        }

    def verify_session(self) -> dict[str, Any]:
        if not self.access_token:
            return {"connected": False, "message": "Missing Groww Trade API access token."}
        try:
            prof = self.get_profile()
            funds = self.get_funds()
            return {
                "connected": True,
                "broker": "GROWW",
                "profile": prof,
                "funds": funds,
                "token_expires_at": (now_ist() + timedelta(hours=18)).isoformat(),
                "message": "Groww Trade API session verified.",
            }
        except Exception as exc:
            return {"connected": False, "message": f"Groww verification failed: {exc}"}

    def get_profile(self) -> dict[str, Any]:
        code, data = self._request("GET", "/v1/user/detail", self._headers())
        if code != 200:
            raise RuntimeError(data.get("message") or f"Groww profile failed ({code}).")
        d = data.get("payload") or data.get("data") or data
        return {
            "account_name": str(d.get("name") or d.get("userName") or "Groww Trader"),
            "client_id": str(d.get("ucc") or d.get("clientId") or self.credentials.get("client_id") or "GROWW"),
            "segments": list(d.get("segments") or ["CASH", "FNO"]),
        }

    def get_funds(self) -> dict[str, Any]:
        code, data = self._request("GET", "/v1/margins/detail/user", self._headers())
        if code != 200:
            return {
                "available_balance": 0.0,
                "used_margin": 0.0,
                "available_margin": 0.0,
                "collateral": 0.0,
                "equity": 0.0,
                "synced_at": now_ist().isoformat(),
                "source": "GROWW",
                "is_simulated": False,
            }
        d = data.get("payload") or data.get("data") or data
        avail = float(d.get("clear_cash") or d.get("available_cash") or d.get("net_margin_used") or 0)
        used = float(d.get("utilized_margin") or d.get("used_margin") or 0)
        return {
            "available_balance": round(avail, 2),
            "used_margin": round(used, 2),
            "available_margin": round(avail, 2),
            "collateral": round(float(d.get("collateral_available") or 0), 2),
            "equity": round(avail + used, 2),
            "synced_at": now_ist().isoformat(),
            "source": "GROWW",
            "is_simulated": False,
        }

    def get_holdings(self) -> list[dict[str, Any]]:
        code, data = self._request("GET", "/v1/holdings/user", self._headers())
        if code != 200:
            return []
        raw = (data.get("payload") or data.get("data") or {}).get("holdings") if isinstance(data.get("payload") or data.get("data"), dict) else data.get("items")
        if not isinstance(raw, list):
            return []
        return [
            {
                "trading_symbol": str(h.get("trading_symbol") or h.get("symbol") or ""),
                "exchange": str(h.get("exchange") or "NSE"),
                "quantity": int(h.get("quantity") or 0),
                "average_price": float(h.get("average_price") or 0),
                "last_price": float(h.get("ltp") or h.get("average_price") or 0),
            }
            for h in raw
            if int(h.get("quantity") or 0) > 0
        ]

    def get_positions(self) -> list[dict[str, Any]]:
        code, data = self._request("GET", "/v1/positions/user", self._headers())
        if code != 200:
            return []
        d = data.get("payload") or data.get("data") or {}
        return d.get("positions", []) if isinstance(d, dict) else []

    def get_orders(self) -> list[dict[str, Any]]:
        code, data = self._request("GET", "/v1/order/list", self._headers())
        if code != 200:
            return []
        d = data.get("payload") or data.get("data") or {}
        return d.get("orders", []) if isinstance(d, dict) else []

    def get_trades(self) -> list[dict[str, Any]]:
        return []

    def calculate_margin(self, order_req: dict[str, Any]) -> dict[str, Any]:
        return {"required_margin": None, "note": "Verify margin on Groww before submitting.", "is_simulated": False}

    def place_order(self, order_req: dict[str, Any]) -> dict[str, Any]:
        seg = "FNO" if order_req.get("exchange") in ("NFO", "BFO") else "CASH"
        body = {
            "trading_symbol": order_req["trading_symbol"],
            "quantity": int(order_req["quantity"]),
            "exchange": "BSE" if order_req.get("exchange") in ("BSE", "BFO") else "NSE",
            "segment": seg,
            "product": order_req.get("product", "MIS"),
            "order_type": order_req.get("order_type", "MARKET").upper(),
            "transaction_type": order_req["transaction_type"].upper(),
            "price": float(order_req.get("price") or 0),
            "trigger_price": float(order_req.get("trigger_price") or 0),
            "validity": "DAY",
        }
        try:
            code, data = self._request("POST", "/v1/order/create", self._headers(), json_body=body)
            if code in (200, 201):
                p = data.get("payload") or data.get("data") or {}
                oid = str(p.get("groww_order_id") or p.get("order_id") or "")
                return {"broker_order_id": oid, "status": "SUBMITTED", "filled_quantity": 0, "average_fill_price": 0.0, "slippage": 0.0, "message": f"Groww order submitted: {oid}"}
            return {"broker_order_id": None, "status": "REJECTED", "filled_quantity": 0, "average_fill_price": 0.0, "slippage": 0.0, "message": data.get("message") or f"HTTP {code}"}
        except httpx.TimeoutException:
            return {"broker_order_id": None, "status": "UNKNOWN", "filled_quantity": 0, "average_fill_price": 0.0, "slippage": 0.0, "message": "Timeout submitting order to Groww."}
        except Exception as exc:
            return {"broker_order_id": None, "status": "FAILED", "filled_quantity": 0, "average_fill_price": 0.0, "slippage": 0.0, "message": str(exc)}

    def modify_order(self, broker_order_id: str, modify_req: dict[str, Any]) -> dict[str, Any]:
        return {"broker_order_id": broker_order_id, "status": "FAILED", "message": "Use Groww order endpoint directly to modify."}

    def cancel_order(self, broker_order_id: str) -> dict[str, Any]:
        return {"broker_order_id": broker_order_id, "status": "FAILED", "message": "Use Groww order endpoint directly to cancel."}

    def get_order_status(self, client_order_id: str, broker_order_id: Optional[str] = None) -> dict[str, Any]:
        if not broker_order_id:
            return {"status": "UNKNOWN", "message": "Missing Groww order ID."}
        code, data = self._request("GET", f"/v1/order/detail/{broker_order_id}", self._headers(), params={"segment": "FNO"})
        if code != 200:
            return {"status": "UNKNOWN", "message": data.get("message") or f"HTTP {code}"}
        p = data.get("payload") or data.get("data") or {}
        qty = int(p.get("quantity") or 0)
        filled = int(p.get("filled_quantity") or 0)
        return {
            "broker_order_id": broker_order_id,
            "status": self._map_status(p.get("order_status"), filled, qty),
            "filled_quantity": filled,
            "average_fill_price": float(p.get("average_fill_price") or 0),
            "message": str(p.get("order_status") or ""),
        }


def get_live_broker_adapter(
    broker_name: str,
    credentials: dict[str, Any],
    sandbox_mode: bool = False,
    http_client: Optional[httpx.Client] = None,
) -> BrokerAdapter:
    b = broker_name.upper()
    if b == "DHAN":
        return DhanHQAdapter(credentials, sandbox_mode=sandbox_mode, http_client=http_client)
    if b == "ZERODHA_KITE":
        return ZerodhaKiteAdapter(credentials, http_client=http_client)
    if b in ("ANGEL_ONE", "UPSTOX", "FYERS"):
        return GenericOfficialRestAdapter(b, credentials, http_client=http_client)
    if b == "GROWW":
        return GrowwTradingAdapter(credentials, http_client=http_client)
    raise ValueError(f"Unsupported live broker adapter: {broker_name}")


def build_official_oauth_start_url(
    broker_name: str,
    app_creds: dict[str, Any],
    redirect_uri: str,
    state: str,
    code_challenge: str = "",
    http_client: Optional[httpx.Client] = None,
) -> dict[str, Any]:
    """Builds the official broker OAuth authorization URL (supporting PKCE & Dhan Partner Consent)."""
    from urllib.parse import quote

    b = broker_name.upper()
    api_key = str(app_creds.get("api_key") or app_creds.get("app_id") or "").strip()
    api_secret = str(app_creds.get("api_secret") or app_creds.get("secret_key") or "").strip()
    partner_id = str(app_creds.get("partner_id") or "").strip()
    partner_secret = str(app_creds.get("partner_secret") or "").strip()
    client_id = str(app_creds.get("client_id") or "").strip()

    if b == "ZERODHA_KITE":
        if not api_key:
            return {"ok": False, "message": "Zerodha API Key is not configured yet."}
        return {
            "ok": True,
            "flow": "REQUEST_TOKEN",
            "oauth_url": ZerodhaKiteAdapter.build_oauth_login_url(api_key, state=state),
        }

    if b == "UPSTOX":
        if not api_key or not redirect_uri:
            return {"ok": False, "message": "Upstox API Key and Redirect URI must be configured."}
        pkce = f"&code_challenge={quote(code_challenge)}&code_challenge_method=S256" if code_challenge else ""
        url = (
            f"https://api.upstox.com/v2/login/authorization/dialog"
            f"?response_type=code&client_id={quote(api_key)}&redirect_uri={quote(redirect_uri, safe='')}&state={quote(state)}{pkce}"
        )
        return {"ok": True, "flow": "AUTH_CODE", "oauth_url": url}

    if b == "FYERS":
        if not api_key or not redirect_uri:
            return {"ok": False, "message": "Fyers App ID and Redirect URI must be configured."}
        pkce = f"&code_challenge={quote(code_challenge)}&code_challenge_method=S256" if code_challenge else ""
        url = (
            f"https://api-t1.fyers.in/api/v3/generate-authcode"
            f"?client_id={quote(api_key)}&redirect_uri={quote(redirect_uri, safe='')}&response_type=code&state={quote(state)}{pkce}"
        )
        return {"ok": True, "flow": "AUTH_CODE", "oauth_url": url}

    if b == "ANGEL_ONE":
        if not api_key:
            return {"ok": False, "message": "Angel One SmartAPI Key is not configured yet."}
        url = f"https://smartapi.angelbroking.com/publisher-login?api_key={quote(api_key)}&state={quote(state)}"
        return {"ok": True, "flow": "PUBLISHER_LOGIN", "oauth_url": url}

    if b == "DHAN":
        # Multi-User Partner OAuth Consent Flow (no personal Dhan trading account needed by developer)
        if partner_id and partner_secret:
            headers = {"partner_id": partner_id, "partner_secret": partner_secret, "Content-Type": "application/json"}
            url = "https://auth.dhan.co/partner/generate-consent"
            try:
                if http_client is not None:
                    resp = http_client.post(url, headers=headers, timeout=10.0)
                else:
                    with create_broker_http_client(timeout_seconds=10.0) as client:
                        resp = client.post(url, headers=headers)
                payload = resp.json() if resp.content else {}
                consent_id = payload.get("consentId")
                if resp.status_code in (200, 201) and consent_id:
                    return {
                        "ok": True,
                        "flow": "DHAN_PARTNER_CONSENT",
                        "oauth_url": f"https://auth.dhan.co/consent-login?consentId={quote(str(consent_id))}",
                    }
                return {
                    "ok": False,
                    "message": payload.get("errorMessage") or payload.get("message") or f"Dhan Partner consent initiation failed (HTTP {resp.status_code}).",
                }
            except Exception as exc:
                return {"ok": False, "message": f"Dhan Partner consent error: {exc}"}

        # Individual App Consent fallback if client_id + app_id + app_secret provided
        if client_id and api_key and api_secret:
            headers = {"app_id": api_key, "app_secret": api_secret, "Content-Type": "application/json"}
            url = f"https://auth.dhan.co/app/generate-consent?client_id={quote(client_id)}"
            try:
                if http_client is not None:
                    resp = http_client.post(url, headers=headers, timeout=10.0)
                else:
                    with create_broker_http_client(timeout_seconds=10.0) as client:
                        resp = client.post(url, headers=headers)
                payload = resp.json() if resp.content else {}
                consent_id = payload.get("consentAppId")
                if resp.status_code in (200, 201) and consent_id:
                    return {
                        "ok": True,
                        "flow": "DHAN_CONSENT",
                        "oauth_url": f"https://auth.dhan.co/login/consentApp-login?consentAppId={quote(str(consent_id))}",
                    }
                return {
                    "ok": False,
                    "message": payload.get("errorMessage") or payload.get("message") or f"Dhan consent initiation failed (HTTP {resp.status_code}).",
                }
            except Exception as exc:
                return {"ok": False, "message": f"Dhan consent login error: {exc}"}

        return {
            "ok": False,
            "message": "Dhan Partner OAuth requires approved Partner ID & Secret (api@dhan.co), or Individual Client ID + Access Token.",
        }

    return {"ok": False, "message": f"Official OAuth redirect is not supported by {b}."}


def exchange_official_oauth_callback(
    broker_name: str,
    app_creds: dict[str, Any],
    redirect_uri: str,
    params: dict[str, str],
    code_verifier: str = "",
    http_client: Optional[httpx.Client] = None,
) -> dict[str, Any]:
    """Exchanges the official broker callback code/token for an access_token cleanly on the backend."""
    b = broker_name.upper()
    api_key = str(app_creds.get("api_key") or app_creds.get("app_id") or "").strip()
    api_secret = str(app_creds.get("api_secret") or app_creds.get("secret_key") or "").strip()
    partner_id = str(app_creds.get("partner_id") or "").strip()
    partner_secret = str(app_creds.get("partner_secret") or "").strip()

    if b == "ZERODHA_KITE":
        request_token = (params.get("request_token") or "").strip()
        if not request_token:
            return {"ok": False, "message": "Zerodha did not return a valid request_token."}
        adapter = ZerodhaKiteAdapter({"api_key": api_key, "api_secret": api_secret}, http_client=http_client)
        res = adapter.exchange_request_token(request_token)
        if not res.get("ok"):
            return res
        return {
            "ok": True,
            "access_token": res["access_token"],
            "client_id": str(res.get("user_id") or app_creds.get("client_id") or "").strip(),
        }

    if b == "UPSTOX":
        code = (params.get("code") or "").strip()
        if not code:
            return {"ok": False, "message": "Upstox did not return an authorization code."}
        form = {
            "code": code,
            "client_id": api_key,
            "client_secret": api_secret,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
        }
        if code_verifier:
            form["code_verifier"] = code_verifier
        url = "https://api.upstox.com/v2/login/authorization/token"
        headers = {"accept": "application/json", "Content-Type": "application/x-www-form-urlencoded"}
        if http_client is not None:
            resp = http_client.post(url, data=form, headers=headers, timeout=10.0)
        else:
            with create_broker_http_client(timeout_seconds=10.0) as client:
                resp = client.post(url, data=form, headers=headers)
        payload = resp.json() if resp.content else {}
        if resp.status_code == 200 and payload.get("access_token"):
            return {
                "ok": True,
                "access_token": payload["access_token"],
                "client_id": str(payload.get("user_id") or app_creds.get("client_id") or "").strip(),
                "trader_name": payload.get("user_name") or "",
                "email": payload.get("email") or "",
            }
        return {"ok": False, "message": payload.get("message") or f"Upstox token exchange failed (HTTP {resp.status_code})."}

    if b == "FYERS":
        auth_code = (params.get("auth_code") or params.get("code") or "").strip()
        if not auth_code:
            return {"ok": False, "message": "Fyers did not return an auth_code."}
        app_hash = hashlib.sha256(f"{api_key}:{api_secret}".encode("utf-8")).hexdigest()
        url = "https://api-t1.fyers.in/api/v3/validate-authcode"
        body = {"grant_type": "authorization_code", "appIdHash": app_hash, "code": auth_code}
        if code_verifier:
            body["code_verifier"] = code_verifier
        if http_client is not None:
            resp = http_client.post(url, json=body, timeout=10.0)
        else:
            with create_broker_http_client(timeout_seconds=10.0) as client:
                resp = client.post(url, json=body)
        payload = resp.json() if resp.content else {}
        if resp.status_code == 200 and payload.get("access_token"):
            return {
                "ok": True,
                "access_token": payload["access_token"],
                "client_id": str(payload.get("fy_id") or app_creds.get("client_id") or "").strip(),
            }
        return {"ok": False, "message": payload.get("message") or f"Fyers token exchange failed (HTTP {resp.status_code})."}

    if b == "ANGEL_ONE":
        auth_token = (params.get("auth_token") or params.get("access_token") or "").strip()
        if not auth_token:
            return {"ok": False, "message": "Angel One did not return an auth_token."}
        return {
            "ok": True,
            "access_token": auth_token,
            "client_id": str(params.get("client_code") or app_creds.get("client_id") or "").strip(),
        }

    if b == "DHAN":
        token_id = (params.get("tokenId") or "").strip()
        if not token_id:
            return {"ok": False, "message": "Dhan did not return a consent tokenId."}
        from urllib.parse import quote

        if partner_id and partner_secret:
            url = f"https://auth.dhan.co/partner/consume-consent?tokenId={quote(token_id)}"
            headers = {"partner_id": partner_id, "partner_secret": partner_secret}
            if http_client is not None:
                resp = http_client.post(url, headers=headers, timeout=10.0)
            else:
                with create_broker_http_client(timeout_seconds=10.0) as client:
                    resp = client.post(url, headers=headers)
        else:
            url = f"https://auth.dhan.co/app/consumeApp-consent?tokenId={quote(token_id)}"
            headers = {"app_id": api_key, "app_secret": api_secret}
            if http_client is not None:
                resp = http_client.get(url, headers=headers, timeout=10.0)
            else:
                with create_broker_http_client(timeout_seconds=10.0) as client:
                    resp = client.get(url, headers=headers)

        payload = resp.json() if resp.content else {}
        if resp.status_code == 200 and payload.get("accessToken"):
            return {
                "ok": True,
                "access_token": payload["accessToken"],
                "client_id": str(payload.get("dhanClientId") or app_creds.get("client_id") or "").strip(),
                "trader_name": payload.get("dhanClientName") or "",
            }
        return {"ok": False, "message": payload.get("errorMessage") or payload.get("message") or f"Dhan consent exchange failed (HTTP {resp.status_code})."}

    return {"ok": False, "message": f"Unsupported OAuth callback for {b}."}
