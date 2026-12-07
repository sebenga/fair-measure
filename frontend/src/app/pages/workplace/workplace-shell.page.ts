import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';
import { firstValueFrom } from 'rxjs';

import { extractErrorMessage } from '../../core/error-message';
import { WorkplaceService } from '../../core/workplace.service';
import type {
  WorkplaceCategory,
  WorkplaceCriterion,
  WorkplaceDashboard,
  WorkplaceEntry,
  WorkplaceHome,
  WorkplaceLeaderboard,
  WorkplaceReport,
} from '../../core/workplace.models';
import { BackHrefPipe } from '../../shared/back-href.pipe';

type Tab = 'dashboard' | 'log' | 'clock' | 'approvals' | 'board' | 'criteria' | 'report';

@Component({
  selector: 'fm-workplace-shell',
  standalone: true,
  imports: [
    BackHrefPipe,
    DecimalPipe,
    FormsModule,
    IonBackButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonSpinner,
    IonTitle,
    IonToolbar,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './workplace.scss',
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="leagueHref | backHref" />
        </ion-buttons>
        <ion-title>Workplace KPI</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      @if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (error()) {
        <div class="empty">
          <h3>Could not open this challenge</h3>
          <p>{{ error() }}</p>
        </div>
      } @else if (home(); as page) {
        <header class="banner">
          <p class="eyebrow">{{ page.challenge.organisation || 'Workplace KPI Challenge' }}</p>
          <h1>{{ page.challenge.name }}</h1>
          <p>
            {{ page.challenge.season }} season · {{ page.challenge.mode }} mode · weekly hours cap
            {{ page.challenge.hours_weekly_cap }}
          </p>
        </header>

        <nav class="tabs" aria-label="Workplace sections">
          @for (tab of tabs; track tab.id) {
            <button type="button" [class.on]="section() === tab.id" (click)="section.set(tab.id)">
              {{ tab.label }}
            </button>
          }
        </nav>

        <div class="panel">
          @switch (section()) {
            @case ('dashboard') {
              @if (dashboard(); as dash) {
                <section class="card total">
                  <h2>Your running total</h2>
                  <strong>{{ dash.total | number: '1.0-0' }} pts</strong>
                  @if (dash.next_milestone; as next) {
                    <p>
                      Next: {{ next.name }} at {{ next.points }} pts
                      @if (next.reward) {
                        · {{ next.reward }}
                      }
                    </p>
                    <div class="bar" aria-hidden="true"><i [style.width.%]="dash.progress_pct"></i></div>
                  }
                </section>

                <section class="card">
                  <h2>Balance by category</h2>
                  <div class="wheel">
                    @for (cat of dash.categories; track cat.key) {
                      <article>
                        <span>{{ cat.name }}</span>
                        <strong>{{ cat.points | number: '1.0-0' }}</strong>
                      </article>
                    } @empty {
                      <p class="empty">Log activity to fill your balance wheel.</p>
                    }
                  </div>
                </section>

                <section class="card">
                  <h2>Badges</h2>
                  @for (badge of dash.badges; track badge.key) {
                    <span class="chip">{{ badge.name }}</span>
                  } @empty {
                    <p class="empty">Category badges unlock as your habits grow.</p>
                  }
                </section>

                <section class="card">
                  <h2>Recent entries</h2>
                  <ul class="list">
                    @for (row of dash.recent; track row.id) {
                      <li>
                        <span>
                          <strong>{{ row.criterion }}</strong>
                          <br />
                          <small>{{ row.category }} · {{ row.status }}</small>
                        </span>
                        <strong>{{ row.points | number: '1.0-0' }}</strong>
                      </li>
                    }
                  </ul>
                </section>
              } @else {
                <p class="empty">Add yourself as a participant to see your dashboard.</p>
              }
            }

            @case ('log') {
              <section class="card">
                <h2>Log activity</h2>
                <label>
                  Criterion
                  <select [(ngModel)]="logCriterionId">
                    <option value="">Pick a criterion</option>
                    @for (cat of page.categories; track cat.id) {
                      @for (c of activeCriteria(cat); track c.id) {
                        <option [value]="c.id">{{ cat.name }} — {{ c.name }}</option>
                      }
                    }
                  </select>
                </label>
                <label>
                  Quantity
                  <input type="number" min="0" step="0.25" [(ngModel)]="logQuantity" />
                </label>
                <label>
                  Evidence link (optional)
                  <input type="url" [(ngModel)]="logEvidence" placeholder="https://…" />
                </label>
                <label>
                  Note
                  <textarea rows="3" [(ngModel)]="logNote"></textarea>
                </label>
                <div class="actions">
                  <button type="button" class="primary" [disabled]="busy()" (click)="submitLog()">
                    {{ busy() ? 'Sending…' : 'Submit for approval' }}
                  </button>
                </div>
                @if (actionMsg()) {
                  <p>{{ actionMsg() }}</p>
                }
              </section>
            }

            @case ('clock') {
              <section class="card">
                <h2>Clock in / out</h2>
                <p>
                  Workday
                  {{ page.challenge.workday_start || '08:00' }}–
                  {{ page.challenge.workday_end || '17:00' }}. Early and late hours respect the weekly
                  cap of {{ page.challenge.hours_weekly_cap }}.
                </p>
                <div class="actions">
                  <button type="button" class="primary" [disabled]="busy()" (click)="punch('in')">
                    Clock in
                  </button>
                  <button type="button" class="ghost" [disabled]="busy()" (click)="punch('out')">
                    Clock out
                  </button>
                </div>
                @if (actionMsg()) {
                  <p>{{ actionMsg() }}</p>
                }
              </section>
            }

            @case ('approvals') {
              <section class="card">
                <h2>Manager approval queue</h2>
                <ul class="list">
                  @for (row of approvals(); track row.id) {
                    <li>
                      <span>
                        <strong>{{ row.participant_name }}</strong>
                        <br />
                        <small>{{ row.criterion_name }} · {{ row.points }} pts</small>
                        @if (row.note) {
                          <br />
                          <small>{{ row.note }}</small>
                        }
                      </span>
                      <span class="actions">
                        <button type="button" class="primary" (click)="decide(row, true)">Approve</button>
                        <button type="button" class="danger" (click)="decide(row, false)">Reject</button>
                      </span>
                    </li>
                  } @empty {
                    <li class="empty">Nothing waiting.</li>
                  }
                </ul>
              </section>
            }

            @case ('board') {
              <section class="card">
                <h2>Leaderboard</h2>
                @if (board()?.mode === 'hidden') {
                  <p class="empty">The organiser has hidden the leaderboard.</p>
                } @else {
                  <ul class="list">
                    @for (row of board()?.rows || []; track row.participant_id; let i = $index) {
                      <li>
                        <span>{{ i + 1 }}. {{ row.name }}</span>
                        <strong>{{ row.points | number: '1.0-0' }}</strong>
                      </li>
                    } @empty {
                      <li class="empty">No approved points yet.</li>
                    }
                  </ul>
                }
              </section>
            }

            @case ('criteria') {
              <section class="card">
                <h2>Criteria editor</h2>
                <p>Edits apply going forward. Past ledger rows keep the points they earned.</p>
              </section>
              @for (cat of page.categories; track cat.id) {
                <section class="card criteria-group">
                  <h3>{{ cat.name }}</h3>
                  <ul class="list">
                    @for (c of cat.criteria; track c.id) {
                      <li>
                        <span>
                          <strong>{{ c.name }}</strong>
                          <br />
                          <small>
                            {{ c.scoring_type }} · {{ c.points }} pts
                            @if (c.unit) {
                              / {{ c.unit }}
                            }
                            @if (!c.is_active) {
                              · inactive
                            }
                            @if (c.is_archived) {
                              · archived
                            }
                          </small>
                        </span>
                        <button type="button" class="ghost" (click)="bumpPoints(c)">+1 pt</button>
                      </li>
                    }
                  </ul>
                  <div class="actions">
                    <button type="button" class="primary" (click)="addCriterion(cat)">
                      Add more criteria
                    </button>
                  </div>
                </section>
              }
              @if (actionMsg()) {
                <p>{{ actionMsg() }}</p>
              }
            }

            @case ('report') {
              <section class="card">
                <h2>Report</h2>
                @if (report(); as rep) {
                  <h3>People</h3>
                  <ul class="list">
                    @for (row of rep.people; track row.participant_id) {
                      <li>
                        <span>{{ row.name }}</span>
                        <strong>{{ row.points | number: '1.0-0' }}</strong>
                      </li>
                    }
                  </ul>
                  <h3>Categories</h3>
                  <ul class="list">
                    @for (row of rep.categories; track row.key) {
                      <li>
                        <span>{{ row.name }}</span>
                        <strong>{{ row.points | number: '1.0-0' }}</strong>
                      </li>
                    }
                  </ul>
                  <h3>Milestones unlocked</h3>
                  <ul class="list">
                    @for (row of rep.milestones; track row.name) {
                      <li>
                        <span>{{ row.name }} ({{ row.points }})</span>
                        <strong>{{ row.count }}</strong>
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="empty">Managers and organisers can open the report.</p>
                }
              </section>
            }
          }
        </div>
      }
    </ion-content>
  `,
})
export class WorkplaceShellPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(WorkplaceService);

  readonly tabs: Array<{ id: Tab; label: string }> = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'log', label: 'Log' },
    { id: 'clock', label: 'Clock' },
    { id: 'approvals', label: 'Approvals' },
    { id: 'board', label: 'Board' },
    { id: 'criteria', label: 'Criteria' },
    { id: 'report', label: 'Report' },
  ];

  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly actionMsg = signal<string | null>(null);
  readonly home = signal<WorkplaceHome | null>(null);
  readonly dashboard = signal<WorkplaceDashboard | null>(null);
  readonly approvals = signal<WorkplaceEntry[]>([]);
  readonly board = signal<WorkplaceLeaderboard | null>(null);
  readonly report = signal<WorkplaceReport | null>(null);
  readonly section = signal<Tab>('dashboard');

  competitionId = '';
  leagueHref = '/tabs/competitions';
  logCriterionId = '';
  logQuantity = 1;
  logEvidence = '';
  logNote = '';

  ngOnInit(): void {
    this.competitionId = String(this.route.snapshot.paramMap.get('id') || '');
    this.leagueHref = `/tabs/competitions/${this.competitionId}`;
    void this.reload();
  }

  activeCriteria(cat: WorkplaceCategory): WorkplaceCriterion[] {
    return (cat.criteria || []).filter((row) => row.is_active && !row.is_archived);
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const home = await firstValueFrom(this.api.home(this.competitionId));
      this.home.set(home);
      try {
        this.dashboard.set(await firstValueFrom(this.api.dashboard(this.competitionId)));
      } catch {
        this.dashboard.set(null);
      }
      try {
        this.approvals.set(await firstValueFrom(this.api.approvals(this.competitionId)));
      } catch {
        this.approvals.set([]);
      }
      try {
        this.board.set(await firstValueFrom(this.api.leaderboard(this.competitionId)));
      } catch {
        this.board.set(null);
      }
      try {
        this.report.set(await firstValueFrom(this.api.report(this.competitionId)));
      } catch {
        this.report.set(null);
      }
    } catch (err) {
      this.error.set(extractErrorMessage(err, 'Could not load the Workplace KPI challenge.'));
    } finally {
      this.loading.set(false);
    }
  }

  async submitLog(): Promise<void> {
    if (!this.logCriterionId || this.busy()) return;
    this.busy.set(true);
    this.actionMsg.set(null);
    try {
      await firstValueFrom(
        this.api.log(this.competitionId, {
          criterion_id: this.logCriterionId,
          quantity: Number(this.logQuantity) || 1,
          note: this.logNote,
          evidence_url: this.logEvidence,
        }),
      );
      this.actionMsg.set('Submitted. Waiting for approval when needed.');
      this.logNote = '';
      this.logEvidence = '';
      await this.reload();
    } catch (err) {
      this.actionMsg.set(extractErrorMessage(err, 'Could not log that.'));
    } finally {
      this.busy.set(false);
    }
  }

  async punch(kind: 'in' | 'out'): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.actionMsg.set(null);
    try {
      await firstValueFrom(this.api.clock(this.competitionId, kind));
      this.actionMsg.set(kind === 'in' ? 'Clocked in.' : 'Clocked out.');
      await this.reload();
    } catch (err) {
      this.actionMsg.set(extractErrorMessage(err, 'Could not clock that.'));
    } finally {
      this.busy.set(false);
    }
  }

  async decide(row: WorkplaceEntry, approve: boolean): Promise<void> {
    try {
      await firstValueFrom(this.api.review(this.competitionId, row.id, approve));
      await this.reload();
    } catch (err) {
      this.actionMsg.set(extractErrorMessage(err, 'Could not review that entry.'));
    }
  }

  async bumpPoints(criterion: WorkplaceCriterion): Promise<void> {
    const next = Number(criterion.points) + 1;
    try {
      await firstValueFrom(
        this.api.updateCriterion(this.competitionId, criterion.id, { points: next }),
      );
      this.actionMsg.set(`Updated “${criterion.name}” to ${next} pts going forward.`);
      await this.reload();
    } catch (err) {
      this.actionMsg.set(extractErrorMessage(err, 'Could not update that criterion.'));
    }
  }

  async addCriterion(category: WorkplaceCategory): Promise<void> {
    const name = window.prompt('New criterion name');
    if (!name?.trim()) return;
    const points = Number(window.prompt('Points', '5') || '5');
    try {
      await firstValueFrom(
        this.api.addCriterion(this.competitionId, category.id, {
          name: name.trim(),
          points,
          scoring_type: 'occurrence',
          evidence: 'assessor',
          logged_by: ['self', 'manager'],
        }),
      );
      this.actionMsg.set(`Added “${name.trim()}”.`);
      await this.reload();
    } catch (err) {
      this.actionMsg.set(extractErrorMessage(err, 'Could not add that criterion.'));
    }
  }
}
