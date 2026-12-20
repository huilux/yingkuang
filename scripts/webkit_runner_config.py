"""Configuration shared by WebKit regression runner tests and execution."""


def timeout_seconds(env):
    raw = env.get("WATERMARK_WEBKIT_TIMEOUT_SECONDS", "90")
    try:
        value = int(raw)
    except (TypeError, ValueError) as error:
        raise ValueError("WATERMARK_WEBKIT_TIMEOUT_SECONDS must be an integer") from error
    if value < 10 or value > 900:
        raise ValueError("WATERMARK_WEBKIT_TIMEOUT_SECONDS must be between 10 and 900")
    return value
