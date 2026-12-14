"""Letzte Prüfung je Quelle im Speicher.

`record_sync` schreibt `sync_state` nur, wenn sich Status, Detail oder Cursor ändern. Sonst bliebe
die Datei `tracker.db` nie gleich (BISS prüft jede Minute) und der Daten-Cache (`data_cache`, Schlüssel
= mtime der DB) verfiele jede Minute. Die Uhrzeit der letzten — unveränderten — Prüfung steht deshalb hier.
"""
from datetime import datetime

_seen: dict[str, tuple[datetime, datetime | None]] = {}


def note(source: str, checked: datetime, success: datetime | None) -> None:
    _seen[source] = (checked, success)


def times(source: str, last_sync: datetime | None, last_success: datetime | None) -> tuple:
    """(last_sync, last_success_at) — jeweils der neuere Wert aus DB und Speicher."""
    mem = _seen.get(source)
    if not mem:
        return last_sync, last_success
    newer = lambda a, b: b if a is None or (b is not None and b > a) else a  # noqa: E731
    return newer(last_sync, mem[0]), newer(last_success, mem[1])
