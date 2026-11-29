from datetime import date, time

from apps.fixtures.services import ScheduleOptions, _random_slot_datetimes, _slot_datetimes


def test_random_slots_stay_inside_date_and_time_window():
    options = ScheduleOptions(
        starts_on=date(2026, 3, 2),  # Monday
        weekdays=[0, 2, 4],  # Mon Wed Fri
        kickoff=time(14, 0),
        randomise_times=True,
        ends_on=date(2026, 3, 27),
        kickoff_latest=time(19, 30),
    )

    slots = _random_slot_datetimes(options, 9)
    assert len(slots) == 9
    assert slots == sorted(slots)

    earliest = options.kickoff.hour * 60 + options.kickoff.minute
    latest = options.kickoff_latest.hour * 60 + options.kickoff_latest.minute
    for slot in slots:
        local = slot.astimezone()
        assert options.starts_on <= local.date() <= options.ends_on
        assert local.weekday() in options.weekdays
        minute = local.hour * 60 + local.minute
        assert earliest <= minute <= latest
        assert minute % 5 == 0


def test_fixed_slots_ignore_random_window():
    options = ScheduleOptions(
        starts_on=date(2026, 3, 2),
        weekdays=[0],
        kickoff=time(15, 0),
        randomise_times=False,
        ends_on=date(2026, 4, 1),
        kickoff_latest=time(20, 0),
    )
    slots = _slot_datetimes(options, 3)
    assert [slot.astimezone().date() for slot in slots] == [
        date(2026, 3, 2),
        date(2026, 3, 9),
        date(2026, 3, 16),
    ]
    assert all(slot.astimezone().time() == time(15, 0) for slot in slots)


def test_random_slots_fallback_when_window_has_no_weekdays():
    options = ScheduleOptions(
        starts_on=date(2026, 3, 3),  # Tuesday
        weekdays=[0],  # Mondays only — none inside a Tuesday-only one-day window
        kickoff=time(16, 0),
        randomise_times=True,
        ends_on=date(2026, 3, 3),
        kickoff_latest=time(16, 0),
    )
    slots = _random_slot_datetimes(options, 2)
    assert len(slots) == 2
    assert all(slot.astimezone().date() == date(2026, 3, 3) for slot in slots)
