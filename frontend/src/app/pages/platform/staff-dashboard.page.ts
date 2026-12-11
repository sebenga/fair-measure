import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ToastController,
} from '@ionic/angular/standalone';

import { extractErrorMessage } from '../../core/error-message';
import {
  AnalyticsRange,
  PlatformAnalytics,
  ReleasesService,
} from '../../core/releases.service';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import { LineChartComponent } from '../../shared/line-chart.component';
import { PageHeroComponent } from '../../shared/page-hero.component';

@Component({
  selector: 'fm-staff-dashboard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BackHrefPipe,
    DatePipe,
    IonBackButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonSpinner,
    IonTitle,
    IonToolbar,
    LineChartComponent,
    PageHeroComponent,
    RouterLink,
  ],
  styleUrl: './staff-dashboard.page.scss',
  template: `
    <ion-header translucent="true">
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="'/tabs/platform' | backHref" />
        </ion-buttons>
        <ion-title>Staff dashboard</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content fullscreen="true">
      <fm-page-hero
        eyebrow="Platform admin"
        title="Where Fair Measure is growing"
        subtitle="Registrations, competitions, demos and sign-ins from your own data. Website traffic plugs in when you connect analytics."
        image="assets/landing/hero.jpg"
      >
        <a class="hero-chip" routerLink="/tabs/platform">Platform releases</a>
        <a class="hero-chip" routerLink="/tabs/platform/accounts">Accounts</a>
        <a class="hero-chip" routerLink="/tabs/platform/legal">Company legal</a>
      </fm-page-hero>

      <div class="ranges" role="group" aria-label="Reporting period">
        @for (option of ranges; track option.value) {
          <button
            type="button"
            class="range"
            [class.on]="range() === option.value"
            (click)="setRange(option.value)"
          >
            {{ option.label }}
          </button>
        }
      </div>

      @if (loading()) {
        <div class="center"><ion-spinner /></div>
      } @else if (error()) {
        <p class="error">{{ error() }}</p>
      } @else if (data(); as report) {
        <section class="kpis" aria-label="Key numbers">
          <article>
            <p>Registrations</p>
            <strong>{{ report.totals.users.range }}</strong>
            <small>{{ report.totals.users.lifetime }} all time</small>
          </article>
          <article>
            <p>Competitions created</p>
            <strong>{{ report.totals.competitions_created.range }}</strong>
            <small>{{ report.totals.competitions_created.lifetime }} all time</small>
          </article>
          <article>
            <p>Active competitions</p>
            <strong>{{ report.totals.competitions_active.lifetime }}</strong>
            <small>Currently in play</small>
          </article>
          <article>
            <p>Demos started</p>
            <strong>{{ report.totals.demos_started.range }}</strong>
            <small>{{ report.totals.demos_started.lifetime }} all time</small>
          </article>
          <article>
            <p>Sign-ins</p>
            <strong>{{ report.totals.sign_ins.range }}</strong>
            <small>Users with last login in period</small>
          </article>
        </section>

        <section class="panel">
          <header>
            <h2>Trends</h2>
            <p>{{ report.from }} → {{ report.to }}</p>
          </header>
          <fm-line-chart [labels]="chartLabels()" [series]="chartSeries()" />
        </section>

        <section class="panel traffic">
          <header>
            <h2>Website traffic</h2>
            <p>Hits and top pages</p>
          </header>
          <div class="empty">
            <strong>Not connected yet</strong>
            <p>
              Connect Google Analytics or PostHog later to see visits and top landing pages here.
              Account and competition numbers above already come from Fair Measure.
            </p>
          </div>
        </section>

        <section class="grid">
          <div class="panel">
            <header>
              <h2>Competitions by sport</h2>
            </header>
            <table>
              <thead>
                <tr>
                  <th>Sport</th>
                  <th>Count</th>
                </tr>
              </thead>
              <tbody>
                @for (row of report.tables.competitions_by_sport; track row.sport) {
                  <tr>
                    <td>{{ row.sport }}</td>
                    <td>{{ row.count }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="2">No competitions yet</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div class="panel">
            <header>
              <h2>Competitions by status</h2>
            </header>
            <table>
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Count</th>
                </tr>
              </thead>
              <tbody>
                @for (row of report.tables.competitions_by_status; track row.status) {
                  <tr>
                    <td>{{ row.status }}</td>
                    <td>{{ row.count }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="2">No competitions yet</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div class="panel">
            <header>
              <h2>Demos by kind</h2>
            </header>
            <table>
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>Count</th>
                </tr>
              </thead>
              <tbody>
                @for (row of report.tables.demos_by_kind; track row.kind) {
                  <tr>
                    <td>{{ row.kind }}</td>
                    <td>{{ row.count }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="2">No demos yet</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div class="panel">
            <header>
              <h2>Recent registrations</h2>
            </header>
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Joined</th>
                </tr>
              </thead>
              <tbody>
                @for (row of report.tables.recent_registrations; track row.joined_at + row.email_masked) {
                  <tr>
                    <td>{{ row.display_name }}</td>
                    <td>{{ row.email_masked }}</td>
                    <td>{{ row.joined_at | date: 'mediumDate' }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="3">No registrations yet</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
    </ion-content>
  `,
})
export class StaffDashboardPage implements OnInit {
  private readonly releases = inject(ReleasesService);
  private readonly toasts = inject(ToastController);

  readonly ranges: { value: AnalyticsRange; label: string }[] = [
    { value: '7d', label: '7 days' },
    { value: '30d', label: '30 days' },
    { value: '90d', label: '90 days' },
  ];

  readonly range = signal<AnalyticsRange>('30d');
  readonly loading = signal(true);
  readonly error = signal('');
  readonly data = signal<PlatformAnalytics | null>(null);

  readonly chartLabels = computed(() => {
    const report = this.data();
    if (!report) return [];
    return report.series.registrations.map((point) => point.date.slice(5));
  });

  readonly chartSeries = computed(() => {
    const report = this.data();
    if (!report) return [];
    return [
      {
        label: 'Registrations',
        data: report.series.registrations.map((point) => point.count),
        color: '#0f766e',
      },
      {
        label: 'Competitions',
        data: report.series.competitions.map((point) => point.count),
        color: '#2563eb',
      },
      {
        label: 'Demos',
        data: report.series.demos.map((point) => point.count),
        color: '#b45309',
      },
      {
        label: 'Sign-ins',
        data: report.series.sign_ins.map((point) => point.count),
        color: '#7c3aed',
      },
    ];
  });

  ngOnInit(): void {
    this.load();
  }

  setRange(next: AnalyticsRange): void {
    if (this.range() === next) return;
    this.range.set(next);
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set('');
    this.releases.analytics(this.range()).subscribe({
      next: (body) => {
        this.data.set(body);
        this.loading.set(false);
      },
      error: async (err) => {
        this.loading.set(false);
        this.error.set(extractErrorMessage(err, 'Could not load the staff dashboard.'));
        const toast = await this.toasts.create({
          message: this.error(),
          duration: 2800,
          color: 'danger',
        });
        await toast.present();
      },
    });
  }
}
