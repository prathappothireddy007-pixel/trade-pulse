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
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Internal Simulation Engine",
        "docs_url": "",
        "required_fields": [],
        "sebi_notes": "Virtual execution only. Orders never leave TradePulse Pro.",
    },
    "DHAN": {
        "name": "DhanHQ API v2",
        "supports_live": True,
        "supports_sandbox": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Dhan Client ID + Daily Access Token (or Sandbox Token)",
        "docs_url": "https://dhanhq.co/docs/v2/",
        "required_fields": ["client_id", "access_token"],
        "sebi_notes": "Requires Dhan Data/Trading API activation, registered Static IPv4 whitelist, daily token generation, and SEBI Algo ID tagging.",
    },
    "ZERODHA_KITE": {
        "name": "Zerodha Kite Connect v3",
        "supports_live": True,
        "supports_sandbox": False,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Official OAuth2 / Kite Connect API Key + Daily Request Token",
        "docs_url": "https://kite.trade/docs/connect/v3/",
        "required_fields": ["api_key", "api_secret", "client_id"],
        "sebi_notes": "Requires Kite Connect app subscription, daily 06:00 IST OAuth re-login, SEBI/NSE static IP whitelisting, and retail algo registration above 10 OPS.",
    },
    "ANGEL_ONE": {
        "name": "Angel One SmartAPI",
        "supports_live": True,
        "supports_sandbox": False,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Official SmartAPI Key + Client Code + Daily Session JWT",
        "docs_url": "https://smartapi.angelbroking.com/docs",
        "required_fields": ["api_key", "client_id", "access_token"],
        "sebi_notes": "Never store login PIN or TOTP secrets; use daily SmartAPI OAuth/session JWT with registered static IP.",
    },
    "UPSTOX": {
        "name": "Upstox API v2",
        "supports_live": True,
        "supports_sandbox": True,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Official OAuth2 Authorization Code Flow",
        "docs_url": "https://upstox.com/developer/api-documentation/",
        "required_fields": ["api_key", "api_secret", "redirect_uri"],
        "sebi_notes": "Requires daily OAuth2 token refresh at ~03:30 IST, static IPv4 whitelisting, and exchange algo order tagging.",
    },
    "FYERS": {
        "name": "Fyers API v3",
        "supports_live": True,
        "supports_sandbox": False,
        "supported_products": ["MIS", "NRML", "CNC"],
        "supported_order_types": ["MARKET", "LIMIT", "SL", "SL-M"],
        "max_orders_per_sec": 10,
        "auth_method": "Official OAuth2 App ID + Secret Hash + Auth Code",
        "docs_url": "https://myapi.fyers.in/docsv3",
        "required_fields": ["app_id", "secret_key", "redirect_uri"],
        "sebi_notes": "Requires Fyers API v3 app approval, daily OAuth login, and static IPv4 compliance.",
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
    def build_oauth_login_url(api_key: str) -> str:
        return f"https://kite.zerodha.com/connect/login?v=3&api_key={api_key}"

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
