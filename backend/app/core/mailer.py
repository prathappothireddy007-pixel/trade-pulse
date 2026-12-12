from email.message import EmailMessage
import logging
import smtplib

from app.core.config import get_settings

logger = logging.getLogger("tradepulse.mailer")


def send_transactional_email(to_email: str, subject: str, body_text: str) -> str:
    """
    Sends email via SMTP when configured; otherwise logs a non-secret operational notice
    and returns delivery mode ('smtp' or 'not_configured').
    """
    cfg = get_settings()
    if not cfg.SMTP_HOST or not cfg.SMTP_FROM:
        logger.info("SMTP not configured; email '%s' for %s was recorded without outbound SMTP.", subject, to_email)
        return "not_configured"

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = cfg.SMTP_FROM
    msg["To"] = to_email
    msg.set_content(body_text)

    try:
        with smtplib.SMTP(cfg.SMTP_HOST, cfg.SMTP_PORT, timeout=10) as server:
            server.ehlo()
            server.starttls()
            if cfg.SMTP_USER and cfg.SMTP_PASSWORD:
                server.login(cfg.SMTP_USER, cfg.SMTP_PASSWORD)
            server.send_message(msg)
        return "smtp"
    except Exception as exc:
        logger.warning("SMTP send failed for %s: %s", to_email, exc)
        return "smtp_failed"
