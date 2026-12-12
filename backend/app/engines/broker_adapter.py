from abc import ABC, abstractmethod
from datetime import datetime, timedelta
import hashlib
from typing import Any, Optional
import uuid

import httpx

from app.core.market_hours import now_ist
from app.engines.market_data import market_data_engine


SUPPORTED_BROKERS: dict[str, dict[str, Any]] = {
    "SIMULATED": {
        "name": "Simulated Paper Broker",
        "supports_live": False,
        "supports_sandbox": True,
        "oauth_supported": False,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Internal Simulation Engine",
        "trader_auth_label": "Built-in Virtual Paper Trading",
        "trader_auth_description": "Instant virtual account with ₹10,00,000 simulated funds. No broker account needed.",
        "docs_url": "",
        "developer_portal_url": "",
        "api_cost_summary": "Free built-in simulation.",
        "required_permissions_summary": ["Virtual Market Replay", "Simulated Paper Execution"],
        "required_fields": [],
        "sebi_notes": "Virtual execution only. Orders never leave TradePulse Pro.",
    },
    "ZERODHA_KITE": {
        "name": "Zerodha Kite Connect v3",
        "supports_live": True,
        "supports_sandbox": False,
        "oauth_supported": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Official OAuth2 / Kite Connect API Key + Daily Request Token",
        "trader_auth_label": "Official Zerodha Kite Sign-In",
        "trader_auth_description": "Sign in safely on Zerodha's official page using your Zerodha User ID, password, and 2FA/App Code.",
        "docs_url": "https://kite.trade/docs/connect/v3/",
        "developer_portal_url": "https://developers.kite.trade/",
        "api_cost_summary": "Zerodha charges a monthly Kite Connect subscription (check Kite Connect Personal vs Connect paid plan tariff on developers.kite.trade).",
        "required_permissions_summary": ["User Profile & Margins", "Live Order Execution", "Portfolio & Holdings", "Historical/Quote Access (add-on if subscribed)"],
        "required_fields": ["api_key", "api_secret"],
        "sebi_notes": "Requires Kite Connect app registration, daily 06:00 IST OAuth re-login, SEBI/NSE static IP whitelisting, and retail algo registration above 10 OPS.",
    },
    "DHAN": {
        "name": "DhanHQ API v2",
        "supports_live": True,
        "supports_sandbox": True,
        "oauth_supported": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Official Dhan Consent OAuth2 or Registered Daily Access Token",
        "trader_auth_label": "Official Dhan Sign-In",
        "trader_auth_description": "Authorize TradePulse Pro safely through Dhan's official consent login without sharing your PIN or OTP with us.",
        "docs_url": "https://dhanhq.co/docs/v2/",
        "developer_portal_url": "https://web.dhan.co/",
        "api_cost_summary": "Check DhanHQ Trading & Data API tariff sheet on dhanhq.co (Trading APIs are generally available at low/zero fee for active Dhan accounts; Data APIs may carry a monthly plan).",
        "required_permissions_summary": ["Order Placement & Modification", "Funds & Margin Sync", "Holdings & Positions", "Optional Sandbox Testing"],
        "required_fields": ["client_id", "api_key", "api_secret"],
        "sebi_notes": "Requires Dhan Data/Trading API activation, registered Static IPv4 whitelist, daily 24h session authorization, and SEBI Algo ID tagging.",
    },
    "UPSTOX": {
        "name": "Upstox API v2",
        "supports_live": True,
        "supports_sandbox": True,
        "oauth_supported": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Official OAuth2 Authorization Code Flow",
        "trader_auth_label": "Official Upstox Sign-In",
        "trader_auth_description": "Sign in on Upstox's official authorization dialog with your mobile/OTP and PIN directly on Upstox.",
        "docs_url": "https://upstox.com/developer/api-documentation/",
        "developer_portal_url": "https://account.upstox.com/developer/apps",
        "api_cost_summary": "Upstox API access is typically free with an Upstox trading account (verify current Upstox Developer tariff for Pro/Plus add-ons).",
        "required_permissions_summary": ["OAuth2 Authorization Code", "Funds & Margin", "Order Routing", "Portfolio Holdings"],
        "required_fields": ["api_key", "api_secret"],
        "sebi_notes": "Requires daily OAuth2 token refresh at ~03:30 IST, static IPv4 whitelisting, and exchange algo order tagging.",
    },
    "FYERS": {
        "name": "Fyers API v3",
        "supports_live": True,
        "supports_sandbox": False,
        "oauth_supported": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Official OAuth2 App ID + Secret Hash + Auth Code",
        "trader_auth_label": "Official Fyers Sign-In",
        "trader_auth_description": "Sign in on Fyers's official login portal and return straight to your dashboard.",
        "docs_url": "https://myapi.fyers.in/docsv3",
        "developer_portal_url": "https://myapi.fyers.in/dashboard/",
        "api_cost_summary": "Fyers API v3 is generally free for Fyers clients (confirm current Fyers MyAPI terms on myapi.fyers.in).",
        "required_permissions_summary": ["OAuth2 Auth Code", "Funds & Margin Limits", "Live Orders & Positions"],
        "required_fields": ["api_key", "api_secret"],
        "sebi_notes": "Requires Fyers API v3 app approval, daily OAuth login, and static IPv4 compliance.",
    },
    "ANGEL_ONE": {
        "name": "Angel One SmartAPI",
        "supports_live": True,
        "supports_sandbox": False,
        "oauth_supported": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Official SmartAPI Publisher Login (OAuth Redirect)",
        "trader_auth_label": "Official Angel One SmartAPI Sign-In",
        "trader_auth_description": "Redirects to Angel One's official SmartAPI login so you enter your Client ID, PIN & TOTP only on Angel One.",
        "docs_url": "https://smartapi.angelbroking.com/docs",
        "developer_portal_url": "https://smartapi.angelbroking.com/",
        "api_cost_summary": "Angel One SmartAPI is generally free for Angel One demat holders (verify current SmartAPI rate/IP policies).",
        "required_permissions_summary": ["SmartAPI Publisher Login", "RMS Funds & Margin", "Order Book & Placement"],
        "required_fields": ["api_key"],
        "sebi_notes": "Never store login PIN or TOTP secrets; use official SmartAPI publisher OAuth redirect with registered static IP.",
    },
}


class BrokerAdapter(ABC):
    broker_code: str = "BASE"

    @abstractmethod
    def verify_session(self) -> dict[str, Any]:
        ...

    @abstractmethod
    def get_funds(self) -> dict[str, Any]:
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

    def get_funds(self) -> dict[str, Any]:
        return {"source": "SIMULATED", "is_simulated": True}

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
            with httpx.Client(timeout=self.timeout_seconds) as client:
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
            with httpx.Client(timeout=self.timeout_seconds) as client:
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
            with httpx.Client(timeout=self.timeout_seconds) as client:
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
                with httpx.Client(timeout=self.timeout_seconds) as client:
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
            with httpx.Client(timeout=self.timeout_seconds) as client:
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
        return []

    def get_positions(self) -> list[dict[str, Any]]:
        return []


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
    raise ValueError(f"Unsupported live broker adapter: {broker_name}")


def build_official_oauth_start_url(
    broker_name: str,
    app_creds: dict[str, Any],
    redirect_uri: str,
    state: str,
    http_client: Optional[httpx.Client] = None,
) -> dict[str, Any]:
    """Builds the official broker OAuth authorization URL without exposing secrets."""
    from urllib.parse import quote

    b = broker_name.upper()
    api_key = str(app_creds.get("api_key") or app_creds.get("app_id") or "").strip()
    api_secret = str(app_creds.get("api_secret") or app_creds.get("secret_key") or "").strip()
    client_id = str(app_creds.get("client_id") or "").strip()

    if b == "ZERODHA_KITE":
        if not api_key:
            return {"ok": False, "message": "Zerodha Kite API Key is not configured yet."}
        return {
            "ok": True,
            "flow": "REQUEST_TOKEN",
            "oauth_url": ZerodhaKiteAdapter.build_oauth_login_url(api_key, state=state),
        }

    if b == "UPSTOX":
        if not api_key or not redirect_uri:
            return {"ok": False, "message": "Upstox API Key and Redirect URI must be configured by your administrator."}
        url = (
            f"https://api.upstox.com/v2/login/authorization/dialog"
            f"?response_type=code&client_id={quote(api_key)}&redirect_uri={quote(redirect_uri, safe='')}&state={quote(state)}"
        )
        return {"ok": True, "flow": "AUTH_CODE", "oauth_url": url}

    if b == "FYERS":
        if not api_key or not redirect_uri:
            return {"ok": False, "message": "Fyers App ID and Redirect URI must be configured by your administrator."}
        url = (
            f"https://api-t1.fyers.in/api/v3/generate-authcode"
            f"?client_id={quote(api_key)}&redirect_uri={quote(redirect_uri, safe='')}&response_type=code&state={quote(state)}"
        )
        return {"ok": True, "flow": "AUTH_CODE", "oauth_url": url}

    if b == "ANGEL_ONE":
        if not api_key:
            return {"ok": False, "message": "Angel One SmartAPI Key is not configured yet."}
        url = f"https://smartapi.angelbroking.com/publisher-login?api_key={quote(api_key)}&state={quote(state)}"
        return {"ok": True, "flow": "PUBLISHER_LOGIN", "oauth_url": url}

    if b == "DHAN":
        if not client_id or not api_key or not api_secret:
            return {
                "ok": False,
                "message": "Dhan consent OAuth requires Client ID, App ID, and App Secret configured in the Admin Setup Wizard.",
            }
        headers = {"app_id": api_key, "app_secret": api_secret, "Content-Type": "application/json"}
        url = f"https://auth.dhan.co/app/generate-consent?client_id={quote(client_id)}"
        try:
            if http_client is not None:
                resp = http_client.post(url, headers=headers, timeout=10.0)
            else:
                with httpx.Client(timeout=10.0) as client:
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

    return {"ok": False, "message": f"OAuth login not supported for {b}."}


def exchange_official_oauth_callback(
    broker_name: str,
    app_creds: dict[str, Any],
    redirect_uri: str,
    params: dict[str, str],
    http_client: Optional[httpx.Client] = None,
) -> dict[str, Any]:
    """Exchanges the official broker callback code/token for an access_token cleanly on the backend."""
    b = broker_name.upper()
    api_key = str(app_creds.get("api_key") or app_creds.get("app_id") or "").strip()
    api_secret = str(app_creds.get("api_secret") or app_creds.get("secret_key") or "").strip()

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
        url = "https://api.upstox.com/v2/login/authorization/token"
        headers = {"accept": "application/json", "Content-Type": "application/x-www-form-urlencoded"}
        if http_client is not None:
            resp = http_client.post(url, data=form, headers=headers, timeout=10.0)
        else:
            with httpx.Client(timeout=10.0) as client:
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
        if http_client is not None:
            resp = http_client.post(url, json=body, timeout=10.0)
        else:
            with httpx.Client(timeout=10.0) as client:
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

        url = f"https://auth.dhan.co/app/consumeApp-consent?tokenId={quote(token_id)}"
        headers = {"app_id": api_key, "app_secret": api_secret}
        if http_client is not None:
            resp = http_client.get(url, headers=headers, timeout=10.0)
        else:
            with httpx.Client(timeout=10.0) as client:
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
