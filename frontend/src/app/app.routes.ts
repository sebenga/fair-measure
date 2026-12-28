import { Routes } from '@angular/router';

import { authGuard, guestGuard, landingGuard } from './core/auth.guard';
import { competitionPageMatcher } from './core/competition-id.guard';
import { featureGuard, platformAdminGuard } from './core/releases.service';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [landingGuard],
    loadComponent: () => import('./pages/landing/landing.page').then((m) => m.LandingPage),
  },

  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/register/register.page').then((m) => m.RegisterPage),
  },
  {
    path: 'forgot-password',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./pages/login/forgot-password.page').then((m) => m.ForgotPasswordPage),
  },
  {
    path: 'reset-password',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./pages/login/reset-password.page').then((m) => m.ResetPasswordPage),
  },
  {
    path: 'corporate',
    data: { section: 'corporate' },
    loadComponent: () =>
      import('./pages/landing/partner-section.page').then((m) => m.PartnerSectionPage),
  },
  {
    path: 'government',
    data: { section: 'government' },
    loadComponent: () =>
      import('./pages/landing/partner-section.page').then((m) => m.PartnerSectionPage),
  },
  {
    path: 'sponsors',
    data: { section: 'sponsors' },
    loadComponent: () =>
      import('./pages/landing/partner-section.page').then((m) => m.PartnerSectionPage),
  },
  { path: 'kids', redirectTo: 'child-development', pathMatch: 'full' },
  {
    path: 'child-development',
    data: { section: 'kids' },
    loadComponent: () =>
      import('./pages/landing/partner-section.page').then((m) => m.PartnerSectionPage),
  },
  {
    path: 'enquire',
    data: { section: 'enquire' },
    loadComponent: () =>
      import('./pages/landing/partner-section.page').then((m) => m.PartnerSectionPage),
  },
  {
    path: 'contact',
    data: { section: 'contact' },
    loadComponent: () =>
      import('./pages/landing/partner-section.page').then((m) => m.PartnerSectionPage),
  },
  {
    path: 'legal',
    loadComponent: () => import('./pages/legal/legal.page').then((m) => m.LegalPage),
  },
  {
    path: 'privacy',
    loadComponent: () => import('./pages/legal/privacy.page').then((m) => m.PrivacyPage),
  },
  { path: 'terms', redirectTo: 'legal', pathMatch: 'full' },

  {
    path: 'tabs',
    loadComponent: () => import('./pages/tabs/tabs.page').then((m) => m.TabsPage),
    children: [
      { path: '', redirectTo: 'competitions', pathMatch: 'full' },
      { path: 'login', redirectTo: '/login', pathMatch: 'full' },
      {
        path: 'home',
        loadComponent: () =>
          import('./pages/landing/landing.page').then((m) => m.LandingPage),
      },
      {
        path: 'football',
        canActivate: [featureGuard('football')],
        loadComponent: () =>
          import('./pages/football/leagues-home.page').then((m) => m.LeaguesHomePage),
      },
      {
        path: 'football/search',
        canActivate: [featureGuard('football')],
        loadComponent: () =>
          import('./pages/football/leagues-search.page').then((m) => m.LeaguesSearchPage),
      },
      {
        path: 'football/updates',
        canActivate: [authGuard, featureGuard('football')],
        loadComponent: () =>
          import('./pages/football/updates.page').then((m) => m.FootballUpdatesPage),
      },
      {
        path: 'football/leagues/:id',
        canActivate: [featureGuard('football')],
        loadComponent: () =>
          import('./pages/football/league.page').then((m) => m.FootballLeaguePage),
      },
      {
        path: 'football/teams/:id',
        canActivate: [featureGuard('football')],
        loadComponent: () =>
          import('./pages/football/team.page').then((m) => m.FootballTeamPage),
      },
      {
        path: 'football/matches/:id',
        canActivate: [featureGuard('football')],
        loadComponent: () =>
          import('./pages/football/match.page').then((m) => m.FootballMatchPage),
      },
      {
        path: 'competitions/sample',
        loadComponent: () =>
          import('./pages/competitions/competition-sample.page').then(
            (m) => m.CompetitionSamplePage,
          ),
      },
      {
        path: 'competitions/new',
        canActivate: [authGuard],
        loadComponent: () =>
          import('./pages/competitions/competition-start.page').then(
            (m) => m.CompetitionCreateEntry,
          ),
      },
      {
        path: 'competitions/:id/setup',
        canActivate: [authGuard],
        loadComponent: () =>
          import('./pages/competitions/competition-setup.page').then(
            (m) => m.CompetitionSetupPage,
          ),
      },
      {
        path: 'competitions/:id/squad',
        canActivate: [authGuard],
        loadComponent: () =>
          import('./pages/scouting/league-squad.page').then((m) => m.LeagueSquadPage),
      },
      {
        path: 'competitions/:id/score',
        canActivate: [authGuard],
        loadComponent: () =>
          import('./pages/competitions/competition-score.page').then(
            (m) => m.CompetitionScorePage,
          ),
      },
      {
        // Legacy bookmark: Clean & Proud uses the same league detail as KPI.
        path: 'competitions/:id/cleanup',
        redirectTo: 'competitions/:id',
        pathMatch: 'full',
      },
      {
        // Legacy bookmark: Workplace KPI uses the same league detail as other presets.
        path: 'competitions/:id/workplace',
        redirectTo: 'competitions/:id',
        pathMatch: 'full',
      },
      {
        path: 'family/:id',
        canActivate: [authGuard, featureGuard('kids')],
        loadComponent: () =>
          import('./pages/kids/kids-shell.page').then((m) => m.KidsShellPage),
      },
      {
        path: 'competitions/:id/kids',
        redirectTo: 'family/:id',
        pathMatch: 'full',
      },
      {
        path: 'competitions/:id/teams/:participantId',
        canActivate: [authGuard],
        loadComponent: () =>
          import('./pages/competitions/team-profile.page').then((m) => m.TeamProfilePage),
      },
      {
        path: 'competitions/:id/players/:userId',
        canActivate: [authGuard],
        loadComponent: () =>
          import('./pages/competitions/player-profile.page').then((m) => m.PlayerProfilePage),
      },
      {
        path: 'competitions/:competitionId/fixtures/:fixtureId/report',
        loadComponent: () =>
          import('./pages/fixtures/match-report.page').then((m) => m.MatchReportPage),
      },
      {
        path: 'competitions/:competitionId/fixtures/:fixtureId',
        loadComponent: () =>
          import('./pages/fixtures/fixture-detail.page').then((m) => m.FixtureDetailPage),
      },
      {
        matcher: competitionPageMatcher,
        loadComponent: () =>
          import('./pages/competitions/competition-detail.page').then(
            (m) => m.CompetitionDetailPage,
          ),
      },
      {
        path: 'competitions',
        loadComponent: () =>
          import('./pages/competitions/competition-list.page').then(
            (m) => m.CompetitionListPage,
          ),
      },
      {
        path: 'discover',
        canActivate: [authGuard, featureGuard('discover')],
        loadComponent: () =>
          import('./pages/discover/discover.page').then((m) => m.DiscoverPage),
      },
      {
        path: 'pilot',
        canActivate: [authGuard, featureGuard('pilot')],
        loadComponent: () => import('./pages/pilot/pilot.page').then((m) => m.PilotPage),
      },
      {
        path: 'partnerships',
        canActivate: [featureGuard('partnerships')],
        loadComponent: () =>
          import('./pages/partnerships/partnerships.page').then((m) => m.PartnershipsPage),
      },
      {
        // Open to everyone: organisers should be able to read the terms before signing up.
        path: 'commercial',
        loadComponent: () =>
          import('./pages/commercial/commercial.page').then((m) => m.CommercialPage),
      },
      {
        path: 'billing/return',
        canActivate: [authGuard],
        loadComponent: () =>
          import('./pages/billing/billing-return.page').then((m) => m.BillingReturnPage),
      },
      {
        path: 'profile',
        canActivate: [authGuard],
        loadComponent: () => import('./pages/profile/profile.page').then((m) => m.ProfilePage),
      },
      {
        path: 'platform',
        canActivate: [authGuard, platformAdminGuard],
        loadComponent: () =>
          import('./pages/platform/platform-admin.page').then((m) => m.PlatformAdminPage),
      },
      {
        path: 'platform/dashboard',
        canActivate: [authGuard, platformAdminGuard],
        loadComponent: () =>
          import('./pages/platform/staff-dashboard.page').then((m) => m.StaffDashboardPage),
      },
      {
        path: 'platform/legal',
        canActivate: [authGuard, platformAdminGuard],
        loadComponent: () =>
          import('./pages/platform/company-legal.page').then((m) => m.CompanyLegalPage),
      },
      {
        path: 'platform/accounts',
        canActivate: [authGuard, platformAdminGuard],
        loadComponent: () =>
          import('./pages/platform/accounts.page').then((m) => m.PlatformAccountsPage),
      },
      {
        path: 'platform/accounts/:id',
        canActivate: [authGuard, platformAdminGuard],
        loadComponent: () =>
          import('./pages/platform/account-detail.page').then((m) => m.PlatformAccountDetailPage),
      },
      {
        path: 'scouting',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () =>
          import('./pages/scouting/scouting-hub.page').then((m) => m.ScoutingHubPage),
      },
      {
        path: 'scouting/profile',
        canActivate: [authGuard],
        loadComponent: () =>
          import('./pages/scouting/talent-profile.page').then((m) => m.TalentProfilePage),
      },
      {
        path: 'scouting/guardian',
        canActivate: [authGuard],
        loadComponent: () => import('./pages/scouting/guardian.page').then((m) => m.GuardianPage),
      },
      {
        path: 'scouting/players',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () =>
          import('./pages/scouting/players.page').then((m) => m.ScoutingPlayersPage),
      },
      {
        path: 'scouting/players/:id',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () =>
          import('./pages/scouting/player-view.page').then((m) => m.ScoutingPlayerViewPage),
      },
      {
        path: 'scouting/reports/:kind',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () =>
          import('./pages/scouting/talent-report.page').then((m) => m.TalentReportPage),
      },
      {
        path: 'scouting/players/:id/report',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () =>
          import('./pages/scouting/scouting-report.page').then((m) => m.ScoutingReportPage),
      },
      {
        path: 'competitions/:competitionId/events/:fixtureId',
        canActivate: [authGuard],
        loadComponent: () =>
          import('./pages/results/event-results.page').then((m) => m.EventResultsPage),
      },
      {
        path: 'games',
        canActivate: [authGuard, featureGuard('games')],
        loadComponent: () => import('./pages/games/games-list.page').then((m) => m.GamesListPage),
      },
      {
        path: 'games/:id',
        canActivate: [authGuard, featureGuard('games')],
        loadComponent: () => import('./pages/games/games-home.page').then((m) => m.GamesHomePage),
      },
      {
        path: 'games/:id/sports',
        canActivate: [authGuard, featureGuard('games')],
        loadComponent: () => import('./pages/games/games-sports.page').then((m) => m.GamesSportsPage),
      },
      {
        path: 'games/:id/events/:eventId',
        canActivate: [authGuard, featureGuard('games')],
        loadComponent: () => import('./pages/games/games-event.page').then((m) => m.GamesEventPage),
      },
      {
        path: 'games/:id/nocs/:nocId',
        canActivate: [authGuard, featureGuard('games')],
        loadComponent: () => import('./pages/games/games-noc.page').then((m) => m.GamesNocPage),
      },
      {
        path: 'games/:id/athletes/:athleteId',
        canActivate: [authGuard, featureGuard('games')],
        loadComponent: () => import('./pages/games/games-athlete.page').then((m) => m.GamesAthletePage),
      },
      {
        path: 'games/:id/reports/:kind',
        canActivate: [authGuard, featureGuard('games')],
        loadComponent: () => import('./pages/games/games-report.page').then((m) => m.GamesReportPage),
      },
      {
        path: 'horses',
        canActivate: [authGuard, featureGuard('horses')],
        loadComponent: () => import('./pages/horses/horses.page').then((m) => m.HorsesPage),
      },
      {
        path: 'scouting/search',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () => import('./pages/scouting/search.page').then((m) => m.TalentSearchPage),
      },
      {
        path: 'scouting/compare',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () => import('./pages/scouting/compare.page').then((m) => m.ComparePage),
      },
      {
        path: 'scouting/shortlists',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () => import('./pages/scouting/shortlists.page').then((m) => m.ShortlistsPage),
      },
      {
        path: 'scouting/shortlists/:id',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () => import('./pages/scouting/shortlists.page').then((m) => m.ShortlistsPage),
      },
      {
        path: 'scouting/requests',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () => import('./pages/scouting/contact-requests.page').then((m) => m.ContactRequestsPage),
      },
      {
        path: 'scouting/rate',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () => import('./pages/scouting/rate.page').then((m) => m.RatePage),
      },
      {
        path: 'scouting/record-test',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () => import('./pages/scouting/record-test.page').then((m) => m.RecordTestPage),
      },
      {
        path: 'scouting/guide',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () => import('./pages/scouting/rating-guide.page').then((m) => m.RatingGuidePage),
      },
      {
        path: 'scouting/guide/:sport',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () => import('./pages/scouting/rating-guide.page').then((m) => m.RatingGuidePage),
      },
      {
        path: 'scouting/leagues',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () =>
          import('./pages/scouting/leagues.page').then((m) => m.ScoutingLeaguesPage),
      },
      {
        path: 'scouting/leagues/:id',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () =>
          import('./pages/scouting/league-squad.page').then((m) => m.LeagueSquadPage),
      },
      {
        path: 'scouting/organisations/:id',
        canActivate: [authGuard, featureGuard('scouting')],
        loadComponent: () =>
          import('./pages/scouting/organisation.page').then((m) => m.ScoutingOrganisationPage),
      },
    ],
  },

  // Older links land back inside the tab shell so the bottom nav stays up.
  { path: 'partnerships', redirectTo: 'tabs/partnerships', pathMatch: 'full' },
  { path: 'commercial', redirectTo: 'tabs/commercial', pathMatch: 'full' },
  { path: 'pricing', redirectTo: 'tabs/commercial', pathMatch: 'full' },
  { path: 'competitions/new', redirectTo: 'tabs/competitions/new', pathMatch: 'full' },
  { path: 'competitions/:id/setup', redirectTo: 'tabs/competitions/:id/setup', pathMatch: 'full' },
  { path: 'competitions/:id/squad', redirectTo: 'tabs/competitions/:id/squad', pathMatch: 'full' },
  { path: 'competitions/:id/score', redirectTo: 'tabs/competitions/:id/score', pathMatch: 'full' },
  { path: 'competitions/:id/cleanup', redirectTo: 'tabs/competitions/:id', pathMatch: 'full' },
  { path: 'competitions/:id/workplace', redirectTo: 'tabs/competitions/:id', pathMatch: 'full' },
  {
    path: 'competitions/:id/inbox',
    redirectTo: 'tabs/competitions/:id/partners',
    pathMatch: 'full',
  },
  {
    path: 'tabs/competitions/:id/inbox',
    redirectTo: 'tabs/competitions/:id/partners',
    pathMatch: 'full',
  },
  { path: 'competitions/:id/kids', redirectTo: 'tabs/family/:id', pathMatch: 'full' },
  { path: 'family/:id', redirectTo: 'tabs/family/:id', pathMatch: 'full' },
  {
    // A child's own device, signed in with a child session only.
    path: 'family/:id/child',
    loadComponent: () =>
      import('./pages/kids/kids-child.page').then((m) => m.KidsChildPage),
  },
  {
    // A school witness, signed in with a scoped witness token only.
    path: 'witness/invite/:code',
    loadComponent: () => import('./pages/kids/witness.page').then((m) => m.WitnessPage),
  },
  {
    path: 'witness',
    loadComponent: () => import('./pages/kids/witness.page').then((m) => m.WitnessPage),
  },
  {
    path: 'competitions/:id/teams/:participantId',
    redirectTo: 'tabs/competitions/:id/teams/:participantId',
    pathMatch: 'full',
  },
  {
    path: 'competitions/:id/players/:userId',
    redirectTo: 'tabs/competitions/:id/players/:userId',
    pathMatch: 'full',
  },
  {
    path: 'competitions/:competitionId/fixtures/:fixtureId/report',
    redirectTo: 'tabs/competitions/:competitionId/fixtures/:fixtureId/report',
    pathMatch: 'full',
  },
  {
    path: 'competitions/:competitionId/fixtures/:fixtureId',
    redirectTo: 'tabs/competitions/:competitionId/fixtures/:fixtureId',
    pathMatch: 'full',
  },
  {
    path: 'competitions/:competitionId/events/:fixtureId',
    redirectTo: 'tabs/competitions/:competitionId/events/:fixtureId',
    pathMatch: 'full',
  },
  {
    matcher: competitionPageMatcher,
    redirectTo: ({ params }) => {
      const id = String(params['id'] ?? '');
      const section = params['section'];
      return section ? `/tabs/competitions/${id}/${section}` : `/tabs/competitions/${id}`;
    },
  },

  {
    path: 'invite/:token',
    loadComponent: () => import('./pages/invite/invite-join.page').then((m) => m.InviteJoinPage),
  },

  {
    path: 'ref/watch/:matchId',
    loadComponent: () =>
      import('./pages/watch/ref-watch.page').then((m) => m.RefWatchPage),
  },

  {
    path: '**',
    loadComponent: () => import('./pages/not-found/not-found.page').then((m) => m.NotFoundPage),
  },
];
