"""Pure-stdlib Europe/Oslo timezone helper with Windows-safe DST fallback.

Standard Python on Windows ships without the IANA ``tzdata`` package, causing
``ZoneInfo("Europe/Oslo")`` to raise ``ZoneInfoNotFoundError`` at import time.
``oslo_tz()`` prefers the system/tzdata ``ZoneInfo("Europe/Oslo")`` when
available and seamlessly falls back to an exact EU/Norway CET/CEST ``tzinfo``
implementation (last Sunday of March 01:00 UTC -> last Sunday of October
01:00 UTC) with zero external dependencies.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, tzinfo
from functools import lru_cache
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

_ZERO = timedelta(0)
_ONE_HOUR = timedelta(hours=1)
_TWO_HOURS = timedelta(hours=2)


def _last_sunday(year: int, month: int) -> int:
    """Return the day-of-month of the last Sunday in March or October (31-day months)."""
    last_day = date(year, month, 31)
    # Monday=0 .. Sunday=6 -> offset since Sunday is (weekday + 1) % 7
    return 31 - ((last_day.weekday() + 1) % 7)


class OsloFallbackTZ(tzinfo):
    """Pure-stdlib Europe/Oslo (CET UTC+1 / CEST UTC+2) tzinfo implementation."""

    key = "Europe/Oslo"

    def _is_dst_local(self, dt: datetime) -> bool:
        year = dt.year
        start_day = _last_sunday(year, 3)
        start_gap_start = datetime(year, 3, start_day, 2, 0, 0)
        start_gap_end = datetime(year, 3, start_day, 3, 0, 0)
        end_day = _last_sunday(year, 10)
        end_ambig_start = datetime(year, 10, end_day, 2, 0, 0)
        end_ambig_end = datetime(year, 10, end_day, 3, 0, 0)
        naive = dt.replace(tzinfo=None)
        if naive < start_gap_start or naive >= end_ambig_end:
            return False
        if naive < start_gap_end:
            # PEP 495 nonexistent spring-forward hour [02:00, 03:00): fold=0 is CET, fold=1 is CEST
            return getattr(dt, "fold", 0) == 1
        if naive < end_ambig_start:
            return True
        # Ambiguous autumn fallback hour [02:00, 03:00): fold=0 is CEST, fold=1 is CET
        return getattr(dt, "fold", 0) == 0

    def dst(self, dt: datetime | None) -> timedelta:
        if dt is None:
            return _ZERO
        return _ONE_HOUR if self._is_dst_local(dt) else _ZERO

    def utcoffset(self, dt: datetime | None) -> timedelta:
        if dt is None:
            return _ONE_HOUR
        return _TWO_HOURS if self._is_dst_local(dt) else _ONE_HOUR

    def tzname(self, dt: datetime | None) -> str:
        if dt is not None and self._is_dst_local(dt):
            return "CEST"
        return "CET"

    def fromutc(self, dt: datetime) -> datetime:
        if not isinstance(dt, datetime):
            raise TypeError("fromutc() requires a datetime argument")
        if dt.tzinfo is not self:
            raise ValueError("dt.tzinfo is not self")
        year = dt.year
        dst_start_utc = datetime(year, 3, _last_sunday(year, 3), 1, 0, 0, tzinfo=self)
        dst_end_utc = datetime(year, 10, _last_sunday(year, 10), 1, 0, 0, tzinfo=self)
        if dst_start_utc <= dt < dst_end_utc:
            return (dt + _TWO_HOURS).replace(fold=0)
        local = dt + _ONE_HOUR
        if dst_end_utc <= dt < dst_end_utc + _ONE_HOUR:
            return local.replace(fold=1)
        return local.replace(fold=0)

    def __repr__(self) -> str:
        return "OsloFallbackTZ('Europe/Oslo')"

    def __str__(self) -> str:
        return self.key


_FALLBACK_OSLO = OsloFallbackTZ()


@lru_cache(maxsize=1)
def oslo_tz() -> tzinfo:
    """Return ``ZoneInfo('Europe/Oslo')`` or pure-stdlib CET/CEST fallback."""
    try:
        return ZoneInfo("Europe/Oslo")
    except (ZoneInfoNotFoundError, KeyError, OSError):
        return _FALLBACK_OSLO
