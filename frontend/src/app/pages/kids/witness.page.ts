import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  AlertController,
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ToastController,
} from '@ionic/angular/standalone';

import { extractErrorMessage } from '../../core/error-message';
import type {
  SchoolActivity,
  SchoolReport,
  WitnessBoard,
  WitnessChild,
  WitnessInvitePreview,
  WitnessMeasure,
} from '../../core/kids.models';
import { KIDS_FREQUENCIES, kidsCategoryLook, kidsPoints, kidsTimeAgo, registerKidsIcons } from '../../core/kids-ui';
import { SchoolApiService, saveWitnessToken, witnessToken } from '../../core/school-api.service';
import { SchoolReportComponent, printSchoolReport } from './school-report.component';

type View = 'tick' | 'support' | 'report';

/** A school witness's own page: accept an invite, then tick one child's school measures. */
@Component({
  selector: 'fm-witness-page',
  standalone: true,
  imports: [DatePipe, FormsModule, IonButton, IonContent, IonHeader, IonIcon, IonSpinner, IonTitle, IonToolbar, SchoolReportComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './school.scss',
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar><ion-title>School witness</ion-title></ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="wrap">
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }

        @if (loading()) {
          <div class="center"><ion-spinner name="crescent" /></div>
        } @else if (preview(); as p) {
          <section class="card">
            <h2>Help recognise {{ p.child_first_name }}'s effort</h2>
            <p>
              {{ p.child_first_name }}'s parent invited you as {{ p.role_label.toLowerCase() }}. You will see
              {{ p.child_first_name }}'s school measures and can tick what you see. Access ends
              {{ p.expires_at | date: 'd MMM y' }}.
            </p>
            <p class="note">{{ p.disclosure }}</p>
            <div class="form">
              <label class="field">Your name
                <input [(ngModel)]="name" name="name" maxlength="80" autocomplete="name" />
              </label>
              <label class="field">Email (optional)
                <input [(ngModel)]="email" name="email" type="email" autocomplete="email" />
              </label>
            </div>
            <div class="actions">
              <ion-button [disabled]="busy() || !name.trim()" (click)="accept()">Accept invite</ion-button>
            </div>
          </section>
        } @else if (board(); as b) {
          @if (children().length > 1) {
            <div class="chips" role="tablist" aria-label="Learner">
              @for (kid of children(); track kid.child_id) {
                <button type="button" role="tab" [class.on]="kid.child_id === b.child_id"
                  [attr.aria-selected]="kid.child_id === b.child_id" (click)="open(kid.child_id)">{{ kid.child_first_name }}</button>
              }
            </div>
          }

          <section class="card">
            <h2>{{ b.child_first_name }}</h2>
            <p class="muted">
              @if (b.grade) { Grade {{ b.grade === '0' ? 'R' : b.grade }} · }
              {{ b.phase.label }} · You are {{ b.witness_label }} until {{ b.expires_at | date: 'd MMM y' }}
            </p>
            @for (notice of b.notices.slice(0, 3); track $index) {
              <p class="warn">{{ notice.message }} <small>{{ ago(notice.created_at) }}</small></p>
            }
          </section>

          <div class="chips" role="tablist" aria-label="Sections">
            @for (item of views; track item.key) {
              <button type="button" role="tab" [class.on]="view() === item.key"
                [attr.aria-selected]="view() === item.key" (click)="show(item.key)">{{ item.label }}</button>
            }
          </div>

          @switch (view()) {
            @case ('tick') {
              @if (!b.in_term) {
                <p class="note">It is school holidays. Term measures open again when term starts.</p>
              }
              @for (group of groups(); track group.key) {
                <section class="card">
                  <h3>{{ group.label }}</h3>
                  <ul class="list">
                    @for (m of group.items; track m.id) {
                      <li>
                        <span class="dot" [style.background]="color(m.spoke)"></span>
                        <span class="text">
                          <strong>{{ m.name }}</strong>
                          <small>{{ points(m.points) }} pts · {{ frequency(m.frequency) }}@if (m.definition) { · {{ m.definition }} }</small>
                          @if (m.no_cost_alternative) { <small>Free option: {{ m.no_cost_alternative }}</small> }
                        </span>
                        @if (m.done) {
                          <small>Done</small>
                        } @else {
                          <span class="actions end">
                          <ion-button size="small" [disabled]="busy()" [attr.aria-label]="'Tick ' + m.name" (click)="tick(m)">Tick</ion-button>
                          <ion-button size="small" fill="clear" [disabled]="busy()" [attr.aria-label]="'Tick with note ' + m.name" (click)="tickWithNote(m)">Note</ion-button>
                          @if (m.excused) {
                            <small>Excused</small>
                          } @else {
                            <ion-button size="small" fill="clear" color="medium" [disabled]="busy()" [attr.aria-label]="'Excuse ' + m.name" (click)="excuse(m)">Excuse</ion-button>
                          }
                          </span>
                        }
                      </li>
                    }
                  </ul>
                </section>
              } @empty {
                <section class="card"><p class="muted">No school measures are open today.</p></section>
              }

              @if (resting().length) {
                <details class="card">
                  <summary>{{ resting().length }} measures resting today</summary>
                  <ul class="list">
                    @for (m of resting(); track m.id) {
                      <li>
                        <span class="text">
                          <strong>{{ m.name }}</strong>
                          <small>{{ m.spoke_label }} · {{ frequency(m.frequency) }}@if (m.assessment_window) { · assessment window }</small>
                        </span>
                        @if (b.in_term) {
                          <ion-button size="small" fill="clear" color="medium" [disabled]="busy()" (click)="excuse(m)">Excuse</ion-button>
                        }
                      </li>
                    }
                  </ul>
                </details>
              }

              <details class="card">
                <summary>Extra-mural activities and assessments</summary>
                @if (b.in_term) {
                  <label class="check">
                    <input type="checkbox" [checked]="b.assessment_window" [disabled]="busy()"
                      (change)="settings({ assessment_window: !b.assessment_window })" />
                    <span class="text">
                      <strong>Assessment window</strong>
                      <small>Opens test and past-paper measures for two weeks.</small>
                    </span>
                  </label>
                }
                <ul class="list">
                  @for (item of b.extra_mural; track item.key) {
                    <li>
                      <label class="check">
                        <input type="checkbox" [checked]="item.chosen" [disabled]="busy()" (change)="toggle(item)" />
                        <span class="text">
                          <strong>{{ item.label }}</strong>
                          <small>{{ item.points }} pts · Free option: {{ item.no_cost_alternative }}</small>
                        </span>
                      </label>
                    </li>
                  }
                </ul>
              </details>

              @if (b.notes.length) {
                <section class="card">
                  <h2>Your recent ticks</h2>
                  <ul class="list">
                    @for (note of b.notes.slice(0, 10); track $index) {
                      <li>
                        <span class="text">
                          <strong>{{ note.measure }}</strong>
                          <small>{{ ago(note.created_at) }}@if (note.status === 'retracted') { · taken back by the parent }</small>
                          @if (note.note) { <span>“{{ note.note }}”</span> }
                        </span>
                      </li>
                    }
                  </ul>
                </section>
              }
            }

            @case ('support') {
              <section class="card">
                <h2>Private support note</h2>
                <p class="muted">
                  For things that need help rather than points. Only the parent reads this. It is never
                  shown to {{ b.child_first_name }} and never changes points.
                </p>
                <label class="field">What is needed
                  <select [(ngModel)]="flagKind" name="flagKind">
                    @for (kind of b.flag_kinds; track kind.key) {
                      <option [value]="kind.key">{{ kind.label }}</option>
                    }
                  </select>
                </label>
                <label class="field">Note for the parent
                  <textarea [(ngModel)]="flagNote" name="flagNote" rows="3" maxlength="500"></textarea>
                </label>
                <div class="actions">
                  <ion-button [disabled]="busy()" (click)="flag()">
                    <ion-icon slot="start" name="flag-outline" aria-hidden="true" />Send to parent
                  </ion-button>
                </div>
              </section>
            }

            @case ('report') {
              <div class="actions">
                <select aria-label="Term" style="width:auto" [ngModel]="term()" (ngModelChange)="loadReport($event)">
                  @for (item of b.terms; track item.key) {
                    <option [value]="item.key">{{ item.label }}</option>
                  }
                </select>
                @if (report()) {
                  <ion-button size="small" fill="outline" (click)="print()">
                    <ion-icon slot="start" name="print-outline" aria-hidden="true" />Print
                  </ion-button>
                }
              </div>
              @if (report(); as r) {
                <fm-school-report [report]="r" />
              }
            }
          }

          <div class="actions">
            <ion-button fill="clear" color="medium" size="small" (click)="signOut()">Sign out on this device</ion-button>
          </div>
        } @else if (!error()) {
          <section class="card">
            <h2>No active invite</h2>
            <p class="muted">Open the invite link a parent sent you to start.</p>
          </section>
        }
      </div>
    </ion-content>
  `,
})
export class WitnessPage implements OnInit {
  private readonly api = inject(SchoolApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  readonly views: { key: View; label: string }[] = [
    { key: 'tick', label: 'Today' },
    { key: 'support', label: 'Support' },
    { key: 'report', label: 'Report' },
  ];

  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly preview = signal<WitnessInvitePreview | null>(null);
  readonly children = signal<WitnessChild[]>([]);
  readonly board = signal<WitnessBoard | null>(null);
  readonly view = signal<View>('tick');
  readonly report = signal<SchoolReport | null>(null);
  readonly term = signal('');

  private code = '';
  name = '';
  email = '';
  flagKind = '';
  flagNote = '';

  readonly points = kidsPoints;
  readonly ago = kidsTimeAgo;

  readonly groups = computed(() => {
    const map = new Map<string, { key: string; label: string; items: WitnessMeasure[] }>();
    for (const m of this.board()?.measures ?? []) {
      if (!m.active) continue;
      const group = map.get(m.spoke) ?? { key: m.spoke, label: m.spoke_label, items: [] };
      group.items.push(m);
      map.set(m.spoke, group);
    }
    return [...map.values()];
  });
  readonly resting = computed(() => (this.board()?.measures ?? []).filter((m) => !m.active));

  constructor() {
    registerKidsIcons();
  }

  async ngOnInit(): Promise<void> {
    this.code = this.route.snapshot.paramMap.get('code') ?? '';
    try {
      if (this.code) {
        const preview = await this.api.preview(this.code);
        this.preview.set(preview);
        this.name = preview.label;
      } else if (witnessToken()) {
        await this.loadChildren(this.route.snapshot.queryParamMap.get('child') ?? '');
      }
    } catch (err) {
      this.fail(err);
    } finally {
      this.loading.set(false);
    }
  }

  private fail(err: unknown): void {
    this.error.set(extractErrorMessage(err));
    if (!this.code && err instanceof HttpErrorResponse && err.status === 403) {
      if (!this.board() || this.error().includes('access has ended')) {
        saveWitnessToken('');
        this.board.set(null);
        this.children.set([]);
      }
    }
  }

  private async loadChildren(preferred = ''): Promise<void> {
    const kids = await this.api.children();
    this.children.set(kids);
    const first = kids.find((kid) => kid.child_id === preferred) ?? kids[0];
    if (first) await this.open(first.child_id);
  }

  async accept(): Promise<void> {
    await this.run(async () => {
      const result = await this.api.accept(this.code, this.name.trim(), this.email.trim());
      saveWitnessToken(result.witness_token);
      await this.router.navigate(['/witness'], { queryParams: { child: result.child_id }, replaceUrl: true });
    });
  }

  async open(id: string): Promise<void> {
    this.report.set(null);
    try {
      const board = await this.api.board(id);
      this.board.set(board);
      this.flagKind ||= board.flag_kinds[0]?.key ?? '';
      this.term.set(board.terms[0]?.key ?? '');
      if (this.view() === 'report') await this.loadReport(this.term());
    } catch (err) {
      this.fail(err);
    }
  }

  show(view: View): void {
    this.view.set(view);
    if (view === 'report') void this.loadReport(this.term());
  }

  async loadReport(term: string): Promise<void> {
    const b = this.board();
    if (!b) return;
    this.term.set(term);
    try {
      this.report.set(await this.api.witnessReport(b.child_id, term));
    } catch (err) {
      this.fail(err);
    }
  }

  private async run(task: (id: string) => Promise<unknown>, done?: string): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await task(this.board()?.child_id ?? '');
      if (done) {
        const toast = await this.toasts.create({ message: done, duration: 2000, position: 'bottom' });
        await toast.present();
      }
    } catch (err) {
      this.fail(err);
      const toast = await this.toasts.create({ message: this.error(), color: 'danger', duration: 3500, position: 'bottom' });
      await toast.present();
    } finally {
      this.busy.set(false);
    }
  }

  private async refresh(id: string): Promise<void> {
    this.board.set(await this.api.board(id));
  }

  tick(m: WitnessMeasure, note = ''): Promise<void> {
    return this.run(async (id) => {
      await this.api.tick(id, m.id, note);
      await this.refresh(id);
    }, `${m.name} ticked`);
  }

  private async ask(header: string, placeholder: string, confirm: string): Promise<string | null> {
    const alert = await this.alerts.create({
      header,
      inputs: [{ name: 'text', type: 'text', placeholder, attributes: { maxlength: 280 } }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: confirm, role: 'confirm' },
      ],
    });
    await alert.present();
    const result = await alert.onDidDismiss();
    if (result.role !== 'confirm') return null;
    return String(result.data?.values?.text ?? '').trim();
  }

  async tickWithNote(m: WitnessMeasure): Promise<void> {
    const note = await this.ask(m.name, 'A short note', 'Tick');
    if (note !== null) await this.tick(m, note);
  }

  async excuse(m: WitnessMeasure): Promise<void> {
    const reason = await this.ask(`Excuse ${m.name}`, 'e.g. no transport, sick', 'Excuse');
    if (reason === null) return;
    if (!reason) {
      this.error.set('Say why this was missed.');
      return;
    }
    await this.run(async (id) => {
      await this.api.excuse(id, m.id, reason);
      await this.refresh(id);
    }, 'Excused. The streak is safe.');
  }

  flag(): Promise<void> {
    return this.run(async (id) => {
      await this.api.flag(id, this.flagKind, this.flagNote.trim());
      this.flagNote = '';
    }, 'Sent privately to the parent');
  }

  settings(body: Record<string, unknown>): Promise<void> {
    return this.run(async (id) => {
      await this.api.settings(id, body);
      await this.refresh(id);
    });
  }

  toggle(item: SchoolActivity): Promise<void> {
    return this.settings({ activity: item.key, on: !item.chosen });
  }

  print(): void {
    const r = this.report();
    if (r) printSchoolReport(r);
  }

  signOut(): void {
    saveWitnessToken('');
    this.board.set(null);
    this.children.set([]);
  }

  frequency(key: string): string {
    return KIDS_FREQUENCIES[key] ?? key;
  }

  color(key: string): string {
    return kidsCategoryLook(key).color;
  }
}
