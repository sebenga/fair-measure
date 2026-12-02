from django.urls import path

from .views import (
    EnquiryCreateView,
    PilotSuggestionAdminListView,
    PilotSuggestionListCreateView,
    PlacementListView,
)

urlpatterns = [
    path("marketing/placements", PlacementListView.as_view(), name="marketing-placements"),
    path("marketing/enquiries", EnquiryCreateView.as_view(), name="marketing-enquiries"),
    path("pilot/suggestions", PilotSuggestionListCreateView.as_view(), name="pilot-suggestions"),
    path(
        "pilot/admin/suggestions",
        PilotSuggestionAdminListView.as_view(),
        name="pilot-admin-suggestions",
    ),
]
