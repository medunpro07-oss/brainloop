"""Structured application logging without patient-identifiable fields."""
import logging
import sys


def configure_logging(level: str = "INFO") -> None:
    logging.basicConfig(
        level=getattr(logging, level.upper(), logging.INFO),
        format='{"time":"%(asctime)s","level":"%(levelname)s","logger":"%(name)s","message":%(message)r}',
        handlers=[logging.StreamHandler(sys.stdout)],
        force=True,
    )
