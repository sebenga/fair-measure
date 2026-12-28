from django.core.management.base import BaseCommand

from apps.kids.models import SchoolCalendar
from apps.kids.school_calendar import load_seed


class Command(BaseCommand):
    help = "Load the published DBE school terms into school_calendar."

    def handle(self, *args, **options):
        self.stdout.write(self.style.SUCCESS(f"Loaded {load_seed(SchoolCalendar)} school terms."))
