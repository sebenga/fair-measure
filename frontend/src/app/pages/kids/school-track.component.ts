import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertController, IonButton, IonIcon, IonSpinner, ToastController } from '@ionic/angular/standalone';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';
import type {
  KidsDashboard,
  KidsMeasure,
  SchoolActivity,
  SchoolReport,
  SchoolTrack,
  SchoolWitness,
  SupportFlag,
  WitnessActivity,
  WitnessInvite,
} from '../../core/kids.models';
import { KIDS_FREQUENCIES, kidsCategoryLook, kidsPoints, kidsTimeAgo, registerKidsIcons } from '../../core/kids-ui';
import { SchoolApiService } from '../../core/school-api.service';
import { KidsGrowthWheelComponent } from './kids-growth-wheel.component';
import { SchoolReportComponent, printSchoolReport, shareSchoolReport } from './school-report.component';

type View = 'overview' | 'witnesses' | 'measures' | 'report';

/** The parent's School tab: one child's school track, witnesses and term report. */
@Component({
  selector: 'fm-school-track',
  standalone: true,
  imports: [DatePipe, FormsModule, IonButton, IonIcon, IonSpinner, KidsGrowthWheelComponent, SchoolReportComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './school.scss',
  template: `
    <div class="wrap">
      @if (!children().length) {
        <section class="card"><p>Add a child first to start a school track.</p></section>
      } @else {
        @if (children().length > 1) {
          <div class="chips" role="tablist" aria-label="Child">
            @for (kid of children(); track kid.child_id) {
              <button type="button" role="tab" [class.on]="kid.child_id === childId()"
                [attr.aria-selected]="kid.child_id === childId()" (click)="pick(kid.child_id)">{{ kid.name }}</button>
            }
          </div>
        }

        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }

        @if (track(); as t) {
          @if (!t.school_track) {
            <section class="card">
              <h2>School development for {{ child()?.name }}</h2>
              <p>
                A separate school track for the {{ t.phase.label }}, with six areas: learning, attendance,
                extra-mural, leadership, social skills and life skills.
              </p>
              <p class="muted">
                Invite a teacher or coach to tick what they see at school. School points go into the same
                wallet, and the home wheel stays as it is.
              </p>
              @if (!child()?.grade) {
                <p class="note">Set {{ child()?.name }}'s grade on the Family tab so the right phase is used.</p>
              }
              <div class="actions">
                <ion-button [disabled]="busy()" (click)="start()">Start school track</ion-button>
              </div>
            </section>
          } @else {
            <div class="chips" role="tablist" aria-label="School sections">
              @for (item of views; track item.key) {
                <button type="button" role="tab" [class.on]="view() === item.key"
                  [attr.aria-selected]="view() === item.key" (click)="show(item.key)">{{ item.label }}</button>
              }
            </div>

            @switch (view()) {
              @case ('overview') {
                <section class="card">
                  <h2>{{ child()?.name }}'s school wheel</h2>
                  <p class="muted">
                    {{ t.phase.label }} · {{ t.in_term ? t.term.label : 'School holidays' }}
                    @if (child()?.school_streak_days) {
                      · {{ child()?.school_streak_days }}-day school streak
                    }
                  </p>
                  <fm-kids-growth-wheel [slices]="child()?.school_wheel ?? []" layout="side" [size]="150" unit="school" />
                  @if (!t.in_term) {
                    <p class="note">Term measures rest during the holidays. Holiday reading and projects are open.</p>
                  }
                  @if (!activeWitnesses().length) {
                    <p class="note">Invite a teacher or coach so school measures can be ticked.</p>
                    <div class="actions">
                      <ion-button size="small" (click)="show('witnesses')">Invite a witness</ion-button>
                    </div>
                  }
                </section>

                @if (openFlags().length) {
                  <section class="card">
                    <h2>Private support notes</h2>
                    <p class="muted">Only you and the witness see these. They never change points or levels.</p>
                    <ul class="list">
                      @for (flag of openFlags(); track flag.id) {
                        <li>
                          <span class="text">
                            <strong>{{ flag.label }}</strong>
                            <small>{{ flag.witness_label }} · {{ ago(flag.created_at) }}</small>
                            @if (flag.note) { <span>{{ flag.note }}</span> }
                          </span>
                          <ion-button size="small" fill="outline" [disabled]="busy()" (click)="resolve(flag)">Handled</ion-button>
                        </li>
                      }
                    </ul>
                  </section>
                }

                <section class="card">
                  <h2>Balance</h2>
                  @if (t.balance.balanced && t.balance.effort_ok) {
                    <p class="muted">All six areas are covered. About {{ points(t.balance.expected_points) }} school points a week.</p>
                  } @else {
                    <p class="warn">This school set is uneven. Keep each area between 10% and 35% of weekly points, mostly from effort.</p>
                  }
                  <ul class="list">
                    @for (spoke of t.balance.spokes; track spoke.key) {
                      <li>
                        <span class="dot" [style.background]="color(spoke.key)"></span>
                        <span class="text">{{ spoke.label }}</span>
                        <small>{{ percent(spoke.share) }}% · {{ points(spoke.expected_points) }} pts/week</small>
                      </li>
                    }
                  </ul>
                </section>
              }

              @case ('witnesses') {
                <section class="card">
                  <h2>Invite a school witness</h2>
                  <p class="muted">
                    A witness sees only {{ firstName() }}'s first name, grade and school measures. Access ends at
                    the end of term and you can remove it at any time.
                  </p>
                  <div class="form">
                    <label class="field">Role
                      <select [(ngModel)]="role" name="role">
                        @for (item of roles; track item.key) {
                          <option [value]="item.key">{{ item.label }}</option>
                        }
                      </select>
                    </label>
                    <label class="field">Name the child will see
                      <input [(ngModel)]="label" name="label" maxlength="80" placeholder="e.g. Coach Sipho" />
                    </label>
                    <label class="field">Subject (optional)
                      <input [(ngModel)]="subject" name="subject" maxlength="80" placeholder="e.g. Maths" />
                    </label>
                  </div>
                  <div class="actions">
                    <ion-button [disabled]="busy()" (click)="invite()">Create invite link</ion-button>
                  </div>
                  @if (created(); as link) {
                    <div class="note">
                      <p>Send this link to {{ label || 'the witness' }}. It works once and access ends {{ link.expires_at | date: 'd MMM y' }}.</p>
                      <div class="link">
                        <input readonly [value]="link.url" aria-label="Invite link" />
                        <ion-button size="small" (click)="copy(link.url)">Copy</ion-button>
                      </div>
                      <a [href]="whatsapp(link.url)" target="_blank" rel="noopener">Send on WhatsApp</a>
                    </div>
                  }
                </section>

                @if (activity()?.witnesses?.length) {
                  <section class="card">
                    <h2>Witnesses</h2>
                    <ul class="list">
                      @for (w of activity()!.witnesses; track w.id) {
                        <li>
                          <span class="text">
                            <strong>{{ w.label }}</strong>
                            <small>{{ w.role_label }} · {{ statusLabel(w) }} · until {{ w.expires_at | date: 'd MMM y' }}</small>
                          </span>
                          @if (w.status === 'active' || w.status === 'invited') {
                            <ion-button size="small" fill="clear" color="danger" [disabled]="busy()" (click)="revoke(w)">Remove</ion-button>
                          }
                        </li>
                      }
                    </ul>
                  </section>
                }

                <section class="card">
                  <h2>Witness activity</h2>
                  <ul class="list">
                    @for (row of activity()?.activity ?? []; track row.id) {
                      <li>
                        <span class="text">
                          <strong>{{ row.witness_label }} {{ row.kind === 'tick' ? 'ticked' : 'excused' }} {{ row.measure }}</strong>
                          <small>
                            {{ ago(row.created_at) }}
                            @if (row.kind === 'tick') { · +{{ row.points }} pts }
                            @if (row.status === 'retracted') { · taken back: {{ row.review_reason }} }
                          </small>
                          @if (row.note) { <span>“{{ row.note }}”</span> }
                        </span>
                        @if (row.can_retract) {
                          <ion-button size="small" fill="clear" color="medium" [disabled]="busy()" (click)="retract(row.id, row.measure)">Take back</ion-button>
                        }
                      </li>
                    } @empty {
                      <li class="muted">Nothing from a witness yet.</li>
                    }
                  </ul>
                </section>
              }

              @case ('measures') {
                <section class="card">
                  <h2>Extra-mural activities</h2>
                  <p class="muted">Pick what fits. Extra-mural earns at most {{ t.extra_mural_cap }} points a week.</p>
                  <ul class="list">
                    @for (item of t.extra_mural; track item.key) {
                      <li>
                        <label class="check">
                          <input type="checkbox" [checked]="item.chosen" [disabled]="busy()" (change)="toggle(item)" />
                          <span class="text">
                            <strong>{{ item.label }}</strong>
                            <small>{{ item.points }} pts · {{ cap(item) }}</small>
                            <small>Free option: {{ item.no_cost_alternative }}</small>
                          </span>
                        </label>
                      </li>
                    }
                  </ul>
                </section>

                @if (t.in_term) {
                  <section class="card">
                    <label class="check">
                      <input type="checkbox" [checked]="t.assessment_window" [disabled]="busy()" (change)="window(!t.assessment_window)" />
                      <span class="text">
                        <strong>Assessment window</strong>
                        <small>Opens test and past-paper measures. It opens by itself two weeks before term ends.</small>
                      </span>
                    </label>
                  </section>
                }

                <section class="card">
                  <h2>School measures</h2>
                  <ul class="list">
                    @for (m of schoolMeasures(); track m.meta_id) {
                      <li>
                        <span class="dot" [style.background]="color(m.school_spoke)"></span>
                        <span class="text">
                          <strong>{{ m.name }}</strong>
                          <small>
                            {{ spoke(m.school_spoke) }} · {{ points(m.points) }} pts ·
                            {{ m.holiday_only ? 'Holidays, ' : '' }}{{ frequency(m.frequency) }}
                            @if (m.evidence === 'witness') { · witness ticks }
                            @if (m.assessment_window) { · assessment window }
                          </small>
                          @if (m.no_cost_alternative) { <small>Free option: {{ m.no_cost_alternative }}</small> }
                        </span>
                        <ion-button size="small" fill="clear" type="button" [disabled]="busy()"
                          [attr.aria-label]="'Edit points for ' + m.name" (click)="editPoints(m)">
                          <ion-icon slot="icon-only" name="create-outline" aria-hidden="true" />
                        </ion-button>
                        <ion-button size="small" fill="clear" [disabled]="busy()" (click)="move(m, 'home')">Move home</ion-button>
                        <ion-button size="small" fill="clear" color="danger" type="button" [disabled]="busy()"
                          [attr.aria-label]="'Delete ' + m.name" (click)="remove(m)">
                          <ion-icon slot="icon-only" name="trash-outline" aria-hidden="true" />
                        </ion-button>
                      </li>
                    }
                  </ul>
                </section>

                <details class="card">
                  <summary>Add a school measure</summary>
                  <div class="form">
                    <label class="field">What did they do
                      <input [(ngModel)]="newName" name="newName" maxlength="120" placeholder="e.g. Helped set up the lab" />
                    </label>
                    <label class="field">Area
                      <select [(ngModel)]="newSpoke" name="newSpoke">
                        @for (s of t.balance.spokes; track s.key) {
                          <option [value]="s.key">{{ s.label }}</option>
                        }
                      </select>
                    </label>
                    <label class="field">Points
                      <input [(ngModel)]="newPoints" name="newPoints" type="number" min="1" max="15" />
                    </label>
                    <label class="field">How often
                      <select [(ngModel)]="newFrequency" name="newFrequency">
                        @for (f of frequencies; track f) {
                          <option [value]="f">{{ frequency(f) }}</option>
                        }
                      </select>
                    </label>
                  </div>
                  <div class="actions">
                    <ion-button size="small" [disabled]="busy() || !newName.trim()" (click)="addMeasure()">Add</ion-button>
                  </div>
                </details>

                <details class="card">
                  <summary>Move a home measure to school</summary>
                  <ul class="list">
                    @for (m of homeMeasures(); track m.meta_id) {
                      <li>
                        <span class="text">{{ m.name }}</span>
                        <ion-button size="small" fill="clear" [disabled]="busy()" (click)="move(m, 'school')">Move to school</ion-button>
                      </li>
                    }
                  </ul>
                </details>
              }

              @case ('report') {
                <div class="actions">
                  <select aria-label="Term" style="width:auto" [ngModel]="term()" (ngModelChange)="loadReport($event)">
                    @for (item of t.terms; track item.key) {
                      <option [value]="item.key">{{ item.label }}</option>
                    }
                  </select>
                  @if (report()) {
                    <ion-button size="small" fill="outline" (click)="print()">
                      <ion-icon slot="start" name="print-outline" aria-hidden="true" />Print
                    </ion-button>
                    <ion-button size="small" [disabled]="busy()" (click)="share()">
                      <ion-icon slot="start" name="share-social-outline" aria-hidden="true" />Share image
                    </ion-button>
                  }
                </div>
                @if (report(); as r) {
                  <fm-school-report [report]="r" />
                } @else {
                  <div class="center"><ion-spinner name="crescent" /></div>
                }
              }
            }
          }
        } @else if (!error()) {
          <div class="center"><ion-spinner name="crescent" /></div>
        }
      }
    </div>
  `,
})
export class SchoolTrackComponent {
  private readonly api = inject(SchoolApiService);
  private readonly kids = inject(ApiService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  readonly boardId = input.required<string>();
  readonly children = input.required<KidsDashboard[]>();
  readonly measures = input<KidsMeasure[]>([]);
  readonly openReport = input(false);
  readonly changed = output<void>();

  readonly views: { key: View; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'witnesses', label: 'Witnesses' },
    { key: 'measures', label: 'Measures' },
    { key: 'report', label: 'Report' },
  ];
  readonly roles = [
    { key: 'teacher', label: 'Teacher' },
    { key: 'coach', label: 'Coach' },
    { key: 'aftercare', label: 'Aftercare' },
    { key: 'tutor', label: 'Tutor' },
    { key: 'counsellor', label: 'Counsellor' },
  ];

  readonly childId = signal('');
  readonly view = signal<View>('overview');
  readonly track = signal<SchoolTrack | null>(null);
  readonly activity = signal<WitnessActivity | null>(null);
  readonly report = signal<SchoolReport | null>(null);
  readonly term = signal('');
  readonly created = signal<WitnessInvite | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');

  role = 'teacher';
  label = '';
  subject = '';
  readonly frequencies = ['school_days', 'term_time', 'weekly', 'each', 'once'];
  newName = '';
  newSpoke = 'learning';
  newPoints = 1;
  newFrequency = 'weekly';

  readonly points = kidsPoints;
  readonly ago = kidsTimeAgo;

  readonly child = computed(() => this.children().find((kid) => kid.child_id === this.childId()));
  readonly firstName = computed(() => (this.child()?.name ?? '').split(' ')[0]);
  readonly activeWitnesses = computed(() =>
    (this.activity()?.witnesses ?? []).filter((w) => w.status === 'active' || w.status === 'invited'),
  );
  readonly openFlags = computed(() => (this.activity()?.flags ?? []).filter((f) => !f.resolved_at));
  private readonly mine = computed(() =>
    this.measures().filter((m) => !m.child_ids || m.child_ids.includes(this.childId())),
  );
  readonly schoolMeasures = computed(() => this.mine().filter((m) => m.track === 'school'));
  readonly homeMeasures = computed(() => this.mine().filter((m) => m.track !== 'school'));

  constructor() {
    registerKidsIcons();
    effect(() => {
      const kids = this.children();
      untracked(() => {
        if (this.childId() && kids.some((kid) => kid.child_id === this.childId())) return;
        const first = kids.find((kid) => kid.school_track) ?? kids[0];
        if (!first) return;
        if (this.openReport()) this.view.set('report');
        this.pick(first.child_id);
      });
    });
  }

  pick(id: string): void {
    this.childId.set(id);
    this.track.set(null);
    this.activity.set(null);
    this.report.set(null);
    this.created.set(null);
    this.term.set('');
    void this.load();
  }

  show(view: View): void {
    this.view.set(view);
    if (view === 'report') void this.loadReport(this.term());
  }

  private async load(): Promise<void> {
    const id = this.childId();
    this.error.set('');
    try {
      const track = await this.api.track(this.boardId(), id);
      if (id !== this.childId()) return;
      this.track.set(track);
      if (!track.school_track) return;
      const activity = await this.api.activity(this.boardId(), id);
      if (id !== this.childId()) return;
      this.activity.set(activity);
      if (this.view() === 'report') await this.loadReport(this.term());
    } catch (err) {
      this.error.set(extractErrorMessage(err));
    }
  }

  async loadReport(term: string): Promise<void> {
    const id = this.childId();
    this.term.set(term || this.track()?.term.key || '');
    try {
      const report = await this.api.report(this.boardId(), id, this.term());
      if (id === this.childId()) this.report.set(report);
    } catch (err) {
      this.error.set(extractErrorMessage(err));
    }
  }

  private async run(task: () => Promise<unknown>, done?: string): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await task();
      if (done) await this.toast(done);
    } catch (err) {
      this.error.set(extractErrorMessage(err));
      await this.toast(this.error(), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  private async toast(message: string, color?: string): Promise<void> {
    const toast = await this.toasts.create({ message, color, duration: color ? 3500 : 2000, position: 'bottom' });
    await toast.present();
  }

  start(): Promise<void> {
    return this.run(async () => {
      this.track.set(await this.api.start(this.boardId(), this.childId()));
      this.activity.set(await this.api.activity(this.boardId(), this.childId()));
      this.view.set('overview');
      this.changed.emit();
    }, 'School track started');
  }

  invite(): Promise<void> {
    return this.run(async () => {
      const link = await this.api.invite(this.boardId(), this.childId(), {
        role: this.role,
        label: this.label.trim(),
        subject: this.subject.trim(),
      });
      // Use the address this browser is on, so the link works wherever the app is hosted.
      this.created.set({ ...link, url: `${location.origin}/witness/invite/${link.code}` });
      this.activity.set(await this.api.activity(this.boardId(), this.childId()));
    });
  }

  async copy(url: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(url);
      await this.toast('Link copied');
    } catch {
      await this.toast('Select the link and copy it');
    }
  }

  whatsapp(url: string): string {
    const text = `Please help me recognise ${this.firstName()}'s effort at school: ${url}`;
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  revoke(w: SchoolWitness): Promise<void> {
    return this.run(async () => {
      await this.api.revoke(this.boardId(), this.childId(), w.id);
      if (this.created()?.invite_id === w.id) this.created.set(null);
      this.activity.set(await this.api.activity(this.boardId(), this.childId()));
    }, 'Access removed');
  }

  async retract(id: string, measure: string): Promise<void> {
    const alert = await this.alerts.create({
      header: `Take back ${measure}?`,
      message: 'The witness will be told why.',
      inputs: [{ name: 'reason', type: 'text', placeholder: 'Reason', attributes: { maxlength: 280 } }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Take back', role: 'confirm' },
      ],
    });
    await alert.present();
    const result = await alert.onDidDismiss();
    if (result.role !== 'confirm') return;
    const reason = String(result.data?.values?.reason ?? '').trim();
    if (!reason) {
      this.error.set('Say why this award is being taken back.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.kids.kidsRetractTick(this.boardId(), id, reason));
      this.activity.set(await this.api.activity(this.boardId(), this.childId()));
      this.changed.emit();
    }, 'Taken back and the witness was told');
  }

  resolve(flag: SupportFlag): Promise<void> {
    return this.run(async () => {
      await this.api.resolveFlag(this.boardId(), this.childId(), flag.id);
      this.activity.set(await this.api.activity(this.boardId(), this.childId()));
    });
  }

  toggle(item: SchoolActivity): Promise<void> {
    return this.run(async () => {
      this.track.set(await this.api.updateTrack(this.boardId(), this.childId(), { activity: item.key, on: !item.chosen }));
      this.changed.emit();
    });
  }

  window(on: boolean): Promise<void> {
    return this.run(async () => {
      this.track.set(await this.api.updateTrack(this.boardId(), this.childId(), { assessment_window: on }));
    });
  }

  addMeasure(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.kids.kidsCreateMeasure(this.boardId(), {
        name: this.newName.trim(),
        points: Number(this.newPoints) || 1,
        frequency: this.newFrequency,
        track: 'school',
        school_spoke: this.newSpoke,
        evidence: 'witness',
        child_ids: [this.childId()],
      }));
      this.newName = '';
      this.track.set(await this.api.track(this.boardId(), this.childId()));
      this.changed.emit();
    }, 'School measure added');
  }

  async editPoints(m: KidsMeasure): Promise<void> {
    const alert = await this.alerts.create({
      header: `Points for ${m.name}`,
      inputs: [{ name: 'points', type: 'number', min: 1, value: Number(m.points), attributes: { step: 'any' } }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Save', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss();
    if (role !== 'confirm') return;
    const points = Number(data?.values?.points);
    if (points === Number(m.points)) return;
    await this.run(async () => {
      this.track.set(
        await this.api.updateTrack(this.boardId(), this.childId(), { measure: m.meta_id, action: 'points', points }),
      );
      this.changed.emit();
    }, 'Points saved');
  }

  async remove(m: KidsMeasure): Promise<void> {
    const alert = await this.alerts.create({
      header: `Delete ${m.name}?`,
      message: `This measure will be removed from ${this.firstName()}'s school list.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Delete', role: 'destructive' },
      ],
    });
    await alert.present();
    if ((await alert.onDidDismiss()).role === 'destructive') await this.move(m, 'remove');
  }

  move(m: KidsMeasure, action: 'home' | 'school' | 'remove'): Promise<void> {
    const done = { home: 'Moved to home', school: 'Moved to school', remove: 'Deleted' }[action];
    return this.run(async () => {
      this.track.set(await this.api.updateTrack(this.boardId(), this.childId(), { measure: m.meta_id, action }));
      this.changed.emit();
    }, done);
  }

  print(): void {
    const report = this.report();
    if (report) printSchoolReport(report);
  }

  share(): Promise<void> {
    return this.run(async () => {
      const shared = await this.api.report(this.boardId(), this.childId(), this.term(), true);
      await shareSchoolReport(shared);
    });
  }

  statusLabel(w: SchoolWitness): string {
    return { invited: 'Invite sent', active: 'Active', revoked: 'Removed', expired: 'Expired' }[w.status];
  }

  cap(item: SchoolActivity): string {
    if (item.max_per_month) return `up to ${item.max_per_month} a month`;
    if (item.max_per_week) return `up to ${item.max_per_week} a week`;
    return this.frequency(item.frequency);
  }

  frequency(key: string): string {
    return KIDS_FREQUENCIES[key] ?? key;
  }

  color(key?: string): string {
    return kidsCategoryLook(key).color;
  }

  spoke(key?: string): string {
    return kidsCategoryLook(key).label;
  }

  percent(share: number): number {
    return Math.round(share * 100);
  }
}
