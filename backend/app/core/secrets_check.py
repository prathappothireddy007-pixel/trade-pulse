from typing import Optional


def validate_secrets(
    jwt_secret_key: Optional[str],
    encryption_key: Optional[str],
) -> list[str]:
    """
    Validate required cryptographic secrets for non-development environments.
    Returns a list of human-readable error strings; empty list means valid.
    """
    errors: list[str] = []
    for name, value in (
        ("JWT_SECRET_KEY", jwt_secret_key),
        ("ENCRYPTION_KEY", encryption_key),
    ):
        if not value or not value.strip():
            errors.append(f"{name} is missing and must be set.")
            continue
        if value.startswith("dev-"):
            errors.append(f"{name} must not use a 'dev-' placeholder value.")
        if len(value) < 48:
            errors.append(f"{name} must be at least 48 characters long (got {len(value)}).")
    return errors
