from abc import ABC, abstractmethod
from decimal import Decimal
from typing import Any, Optional
import uuid

from app.engines.market_data import market_data_engine


SUPPORTED_BROKERS: dict[str, dict[str, Any]] = {
    "SIMULATED": {
        "name": "Simulated Paper Broker",
        "supports_live": False,
        "auth_method": "Internal Simulation Engine",
        "required_fields": [],
        "sebi_notes": "Virtual execution only. Orders never leave TradePulse Pro.",
    },
    "ZERODHA_KITE": {
        "name": "Zerodha Kite Connect",
        "supports_live": True,
        "auth_method": "Official OAuth2 / Kite Connect API Key + Daily Request Token",
        "required_fields": ["api_key", "api_secret", "client_id"],
        "sebi_notes": "Requires Kite Connect subscription, SEBI/NSE static IP whitelisting, and retail algo API registration.",
    },
    "ANGEL_ONE": {
        "name": "Angel One SmartAPI",
        "supports_live": True,
        "auth_method": "Official SmartAPI Key + Client Code + User TOTP",
        "required_fields": ["api_key", "client_id"],
        "sebi_notes": "Never store login PIN or static TOTP secrets in plaintext; user completes official 2FA login.",
    },
    "UPSTOX": {
        "name": "Upstox API v2",
        "supports_live": True,
        "auth_method": "Official OAuth2 Authorization Code Flow",
        "required_fields": ["api_key", "api_secret", "redirect_uri"],
        "sebi_notes": "Requires daily OAuth2 token refresh and exchange algo order tagging where applicable.",
    },
    "DHAN": {
        "name": "DhanHQ API v2",
        "supports_live": True,
        "auth_method": "Dhan Client ID + Scoped Access Token",
        "required_fields": ["client_id", "access_token"],
        "sebi_notes": "Requires Dhan API activation and static IP compliance for automated order routing.",
    },
    "FYERS": {
        "name": "Fyers API v3",
        "supports_live": True,
        "auth_method": "Official OAuth2 App ID + Secret",
        "required_fields": ["app_id", "secret_key", "redirect_uri"],
        "sebi_notes": "Requires Fyers API portal registration and SEBI retail algo compliance.",
    },
}


class BrokerAdapter(ABC):
    @abstractmethod
    def place_order(self, order_req: dict[str, Any]) -> dict[str, Any]:
        ...

    @abstractmethod
    def cancel_order(self, broker_order_id: str) -> dict[str, Any]:
        ...

    @abstractmethod
    def get_order_status(self, client_order_id: str, broker_order_id: Optional[str] = None) -> dict[str, Any]:
        ...

    @abstractmethod
    def get_positions(self) -> list[dict[str, Any]]:
        ...


class SimulatedBrokerAdapter(BrokerAdapter):
    """
    Realistic simulated broker for Paper Trading.
    Applies bid-ask spread & slippage instead of assuming zero-cost LTP fills.
    """

    def __init__(self, slippage_bps: float = 5.0) -> None:
        self.slippage_bps = slippage_bps
        self._orders: dict[str, dict[str, Any]] = {}

    def place_order(self, order_req: dict[str, Any]) -> dict[str, Any]:
        client_order_id = order_req["client_order_id"]
        if client_order_id in self._orders:
            # Idempotent return of original order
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

        if order_type == "LIMIT":
            if tx_type == "BUY" and limit_price < ask:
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
            if tx_type == "SELL" and limit_price > bid:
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

    def cancel_order(self, broker_order_id: str) -> dict[str, Any]:
        return {"broker_order_id": broker_order_id, "status": "CANCELLED", "message": "Simulated order cancelled."}

    def get_order_status(self, client_order_id: str, broker_order_id: Optional[str] = None) -> dict[str, Any]:
        return self._orders.get(client_order_id, {"status": "UNKNOWN", "message": "Order not found in simulator."})

    def get_positions(self) -> list[dict[str, Any]]:
        return []


class AuthorizedBrokerPlaceholderAdapter(BrokerAdapter):
    """
    Official broker integration boundary.
    Refuses execution unless official OAuth/API token and SEBI compliance verification are complete.
    """

    def __init__(self, broker_name: str) -> None:
        self.broker_name = broker_name

    def place_order(self, order_req: dict[str, Any]) -> dict[str, Any]:
        return {
            "broker_order_id": None,
            "status": "REJECTED",
            "filled_quantity": 0,
            "average_fill_price": 0.0,
            "slippage": 0.0,
            "message": f"{self.broker_name} live execution requires verified API session token and SEBI retail algo approval.",
        }

    def cancel_order(self, broker_order_id: str) -> dict[str, Any]:
        return {"broker_order_id": broker_order_id, "status": "FAILED", "message": "Live broker session not active."}

    def get_order_status(self, client_order_id: str, broker_order_id: Optional[str] = None) -> dict[str, Any]:
        return {"status": "UNKNOWN", "message": "Live broker session not active."}

    def get_positions(self) -> list[dict[str, Any]]:
        return []
