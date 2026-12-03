import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
} from '@ionic/angular/standalone';
import { firstValueFrom } from 'rxjs';

import { CleanupService } from '../../core/cleanup.service';
import type { CleanupHome, CleanupMeasure } from '../../core/cleanup.models';
import { extractErrorMessage } from '../../core/error-message';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import { CleanupMapComponent } from './cleanup-map.component';

@Component({
  selector: 'fm-cleanup-home',
  standalone: true,
  imports: [
    BackHrefPipe,
    CleanupMapComponent,
    DecimalPipe,
    IonBackButton,
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonInput,
    IonSpinner,
    IonTextarea,
    IonTitle,
    IonToolbar,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './cleanup.scss',
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="leagueHref | backHref" />
        </ion-buttons>
        <ion-title>Clean &amp; Proud</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      @if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (error()) {
        <div class="fm-empty">
          <ion-icon name="alert-circle-outline" aria-hidden="true" />
          <h3>Could not open this challenge</h3>
          <p>{{ error() }}</p>
        </div>
      } @else if (home(); as page) {
        <header class="banner">
          <p class="eyebrow">{{ page.challenge.area || 'Community clean-up' }}</p>
          <h1>{{ page.challenge.name }}</h1>
          <p>{{ page.challenge.hashtag }}</p>
        </header>

        <ol class="phases">
          @for (phase of page.challenge.phases; track phase.key) {
            <li [class]="phase.state">
              <strong>{{ phase.label }}</strong>
              <span>{{ phase.hint }}</span>
            </li>
          }
        </ol>

        <h2 class="fm-section-title">Live totals</h2>
        <div class="counters">
          @for (counter of page.counters; track counter.key) {
            <article class="fm-card counter">
              <span>{{ counter.label }}</span>
              <strong>{{ counter.value | number: '1.0-1' }}</strong>
              <small>
                @if (counter.minimum != null) {
                  Ward minimum {{ counter.minimum | number: '1.0-0' }}.
                }
                @if (counter.target != null) {
                  Next stretch {{ counter.target | number: '1.0-0' }} {{ counter.unit }}.
                }
              </small>
              @if (counter.target) {
                <div class="bar" aria-hidden="true">
                  <i [style.width.%]="share(counter.value, counter.target)"></i>
                </div>
              }
            </article>
          }
        </div>

        @if (page.milestones.length) {
          <h2 class="fm-section-title">Ward milestones</h2>
          <ul class="milestones">
            @for (milestone of page.milestones; track milestone.key) {
              <li [class.reached]="milestone.reached">
                <ion-icon [name]="milestone.icon || 'ribbon-outline'" aria-hidden="true" />
                <span>
                  <strong>{{ milestone.name }}</strong>
                  <small>{{ milestone.current | number: '1.0-0' }} of {{ milestone.value | number: '1.0-0' }}</small>
                </span>
              </li>
            }
          </ul>
        }

        <h2 class="fm-section-title">Measures</h2>
        <p class="lead">
          @if (canEdit(page)) {
            Add, edit or delete a measure. The number is how many points that part of the score is worth.
          } @else {
            Schools and community teams are scored on these measures.
          }
        </p>
        @if (formError()) {
          <p class="form-error">{{ formError() }}</p>
        }
        <ul class="measures">
          @for (measure of page.measures; track measure.id) {
            <li>
              @if (editingId() === measure.id) {
                <form class="editor" (submit)="saveEdit(measure, $event)">
                  <ion-input
                    label="Measure"
                    labelPlacement="stacked"
                    [value]="draftName()"
                    maxlength="120"
                    (ionInput)="draftName.set(text($event))"
                  />
                  <ion-input
                    label="Points"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="decimal"
                    [value]="draftPoints()"
                    (ionInput)="draftPoints.set(text($event))"
                  />
                  <ion-textarea
                    label="How it is scored"
                    labelPlacement="stacked"
                    [value]="draftHow()"
                    autoGrow="true"
                    maxlength="600"
                    (ionInput)="draftHow.set(text($event))"
                  />
                  <span class="acts">
                    <ion-button type="button" fill="clear" [disabled]="busy()" (click)="cancelEdit()">
                      Cancel
                    </ion-button>
                    <ion-button type="submit" [disabled]="busy()">Save</ion-button>
                  </span>
                </form>
              } @else {
                <span>
                  <strong>{{ measure.name }}</strong>
                  <small>{{ measure.how }}</small>
                </span>
                <b>{{ measure.points | number: '1.0-2' }}</b>
                @if (canEdit(page)) {
                  <span class="acts">
                    <ion-button
                      fill="clear"
                      size="small"
                      aria-label="Edit measure"
                      [disabled]="busy()"
                      (click)="startEdit(measure)"
                    >
                      <ion-icon slot="icon-only" name="create-outline" aria-hidden="true" />
                    </ion-button>
                    @if (confirmingId() === measure.id) {
                      <ion-button
                        fill="clear"
                        size="small"
                        color="danger"
                        [disabled]="busy()"
                        (click)="remove(measure)"
                      >
                        Delete
                      </ion-button>
                    } @else {
                      <ion-button
                        fill="clear"
                        size="small"
                        color="medium"
                        aria-label="Delete measure"
                        [disabled]="busy()"
                        (click)="confirmingId.set(measure.id)"
                      >
                        <ion-icon slot="icon-only" name="trash-outline" aria-hidden="true" />
                      </ion-button>
                    }
                  </span>
                }
              }
            </li>
          }
        </ul>
        @if (canEdit(page)) {
          <form class="editor add" (submit)="add($event)">
            <h3 class="fm-section-title">Add a measure</h3>
            <ion-input
              label="Measure"
              labelPlacement="stacked"
              [value]="newName()"
              maxlength="120"
              placeholder="e.g. Water saving"
              (ionInput)="newName.set(text($event))"
            />
            <ion-input
              label="Points"
              labelPlacement="stacked"
              type="number"
              inputmode="decimal"
              [value]="newPoints()"
              placeholder="10"
              (ionInput)="newPoints.set(text($event))"
            />
            <ion-textarea
              label="How it is scored"
              labelPlacement="stacked"
              [value]="newHow()"
              autoGrow="true"
              maxlength="600"
              placeholder="What a team has to show to earn these points."
              (ionInput)="newHow.set(text($event))"
            />
            <ion-button type="submit" expand="block" [disabled]="busy() || !newName().trim()">
              Add measure
            </ion-button>
          </form>
        }

        <h2 class="fm-section-title">Sites</h2>
        <fm-cleanup-map [sites]="page.sites" />

        <h2 class="fm-section-title">Leading teams</h2>
        @if (!page.top_teams.length) {
          <div class="fm-empty">
            <h3>No teams yet</h3>
            <p>Teams of {{ page.challenge.team_size_min }} to {{ page.challenge.team_size_max }} people can register. Each one names a school and a community partner.</p>
          </div>
        } @else {
          <ol class="teams">
            @for (team of page.top_teams; track team.team_id) {
              <li>
                <em>{{ team.rank }}</em>
                <span>
                  <strong>{{ team.name }}</strong>
                  <small>{{ team.participants }} people · {{ team.recycled_kg | number: '1.0-1' }} kg</small>
                </span>
                <b>{{ team.total | number: '1.0-1' }}</b>
              </li>
            }
          </ol>
        }
      }
    </ion-content>
  `,
})
export class CleanupHomePage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly cleanup = inject(CleanupService);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  readonly home = signal<CleanupHome | null>(null);
  readonly busy = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly confirmingId = signal<string | null>(null);
  readonly draftName = signal('');
  readonly draftPoints = signal('');
  readonly draftHow = signal('');
  readonly newName = signal('');
  readonly newPoints = signal('');
  readonly newHow = signal('');
  id = '';

  get leagueHref(): string {
    return `/tabs/competitions/${this.id}`;
  }

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id') ?? '';
    this.cleanup.home(this.id).subscribe({
      next: (home) => {
        this.home.set(home);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(extractErrorMessage(err, 'Could not load this challenge.'));
        this.loading.set(false);
      },
    });
  }

  share(value: number, target: number): number {
    if (!target) return 0;
    return Math.max(0, Math.min(100, (value / target) * 100));
  }

  canEdit(page: CleanupHome): boolean {
    return page.viewer.organiser && !page.challenge.results_final;
  }

  text(event: CustomEvent): string {
    return String(event.detail?.value ?? '');
  }

  startEdit(measure: CleanupMeasure): void {
    this.confirmingId.set(null);
    this.formError.set(null);
    this.editingId.set(measure.id);
    this.draftName.set(measure.name);
    this.draftPoints.set(String(measure.points));
    this.draftHow.set(measure.how);
  }

  cancelEdit(): void {
    this.editingId.set(null);
  }

  async saveEdit(measure: CleanupMeasure, event: Event): Promise<void> {
    event.preventDefault();
    const name = this.draftName().trim();
    const points = Number(this.draftPoints());
    if (!name || !Number.isFinite(points) || points < 0) {
      this.formError.set('Give the measure a name and a points number of zero or more.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(
        this.cleanup.updateCategory(this.id, measure.id, {
          name,
          weight: points,
          description: this.draftHow().trim(),
        }),
      );
      this.editingId.set(null);
    });
  }

  async remove(measure: CleanupMeasure): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.cleanup.removeCategory(this.id, measure.id));
      this.confirmingId.set(null);
      if (this.editingId() === measure.id) this.editingId.set(null);
    });
  }

  async add(event: Event): Promise<void> {
    event.preventDefault();
    const name = this.newName().trim();
    const points = Number(this.newPoints() || '0');
    if (!name || !Number.isFinite(points) || points < 0) {
      this.formError.set('Give the new measure a name and a points number of zero or more.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(
        this.cleanup.addCategory(this.id, {
          name,
          weight: points,
          description: this.newHow().trim(),
        }),
      );
      this.newName.set('');
      this.newPoints.set('');
      this.newHow.set('');
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.formError.set(null);
    try {
      await work();
      const home = await firstValueFrom(this.cleanup.home(this.id));
      this.home.set(home);
    } catch (err: unknown) {
      this.formError.set(extractErrorMessage(err, 'That change could not be saved.'));
    } finally {
      this.busy.set(false);
    }
  }
}
