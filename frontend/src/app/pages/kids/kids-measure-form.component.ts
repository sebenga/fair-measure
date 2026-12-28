import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonInput, IonItem, IonList, IonSelect, IonSelectOption } from '@ionic/angular/standalone';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';
import { KIDS_FREQUENCIES, KIDS_TIERS, kidsFieldErrors } from '../../core/kids-ui';
import type { KidsDashboard, KidsMeasure } from '../../core/kids.models';
import { NEW_MEASURE_GROUP_VALUE, type MeasureGroupOption } from '../../core/models';

/** Add or edit one measure. */
@Component({
  selector: 'fm-kids-measure-form',
  standalone: true,
  imports: [FormsModule, IonButton, IonInput, IonItem, IonList, IonSelect, IonSelectOption],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-list inset="true">
      <ion-item>
        <ion-input label="Name" labelPlacement="stacked" [(ngModel)]="name" name="measure-name"
          maxlength="80" placeholder="e.g. Feed the dog" />
      </ion-item>
      @if (errors()['name']) { <p class="err">{{ errors()['name'] }}</p> }
      <ion-item>
        <ion-input label="Child's label (3 words max)" labelPlacement="stacked" [(ngModel)]="childLabel"
          name="measure-label" maxlength="60" placeholder="e.g. Feed dog" />
      </ion-item>
      @if (errors()['child_label']) { <p class="err">{{ errors()['child_label'] }}</p> }
      <ion-item>
        <ion-input label="Done means" labelPlacement="stacked" [(ngModel)]="definition"
          name="measure-definition" maxlength="240" placeholder="Feed the dog = bowl filled and water topped up." />
      </ion-item>
      <ion-item>
        <ion-select label="Effort" labelPlacement="stacked" [value]="tier"
          (ionChange)="pickTier($any($event).detail.value)">
          @for (row of tiers; track row.key) {
            <ion-select-option [value]="row.key">
              {{ row.label }} · {{ row.min }}–{{ row.max }} pts · {{ row.effort }}
            </ion-select-option>
          }
        </ion-select>
      </ion-item>
      <ion-item>
        <ion-input label="Points" labelPlacement="stacked" type="number" inputmode="numeric" min="1"
          [(ngModel)]="points" name="measure-points" />
      </ion-item>
      @if (errors()['points']) { <p class="err">{{ errors()['points'] }}</p> }
      @if (tierWarning()) { <p class="warn">{{ tierWarning() }}</p> }
      @if (groupsEnabled()) {
        <ion-item>
          <ion-select label="Group" labelPlacement="stacked" [value]="group()"
            (ionChange)="pickGroup($any($event).detail.value)">
            @for (row of groups(); track row.key) {
              <ion-select-option [value]="row.key">{{ row.label }}</ion-select-option>
            }
            <ion-select-option [value]="newGroupValue">+ Add new group…</ion-select-option>
          </ion-select>
        </ion-item>
      }
      <ion-item>
        <ion-select label="How often" labelPlacement="stacked" [(ngModel)]="frequency">
          @for (row of frequencies; track row.key) {
            <ion-select-option [value]="row.key">{{ row.label }}</ion-select-option>
          }
        </ion-select>
      </ion-item>
      @if (frequency !== 'weekly' && frequency !== 'once') {
        <ion-item>
          <ion-select label="Times a day" labelPlacement="stacked" [(ngModel)]="maxPerDay">
            <ion-select-option [value]="1">Once a day</ion-select-option>
            <ion-select-option [value]="2">Twice a day</ion-select-option>
            <ion-select-option [value]="3">Three times a day</ion-select-option>
          </ion-select>
        </ion-item>
        @if (maxPerDay > 1) {
          <ion-item>
            <ion-input label="Minutes between ticks" labelPlacement="stacked" type="number" min="0"
              [(ngModel)]="cooldown" name="measure-cooldown" />
          </ion-item>
        }
      }
      <ion-item>
        <ion-select label="Who confirms it" labelPlacement="stacked" [(ngModel)]="evidence">
          <ion-select-option value="none">Child ticks it</ion-select-option>
          <ion-select-option value="note">Child adds a note</ion-select-option>
          <ion-select-option value="parent_witnessed">A grown-up sees it and awards it</ion-select-option>
        </ion-select>
      </ion-item>
      @if (children().length) {
        <ion-item>
          <ion-select label="For" labelPlacement="stacked" [multiple]="true" placeholder="All children"
            [(ngModel)]="childIds">
            @for (child of children(); track child.child_id) {
              <ion-select-option [value]="child.child_id">{{ child.name }}</ion-select-option>
            }
          </ion-select>
        </ion-item>
      }
    </ion-list>
    @if (failure()) { <p class="err wide" role="alert">{{ failure() }}</p> }
    <ion-button expand="block" class="submit" [disabled]="busy() || !name.trim()" (click)="save()">
      {{ measure() ? 'Save measure' : 'Add measure' }}
    </ion-button>
  `,
  styles: `
    .err,
    .warn {
      margin: 0;
      padding: 4px 16px 8px;
      font-size: 0.8rem;
      font-weight: 600;
    }
    .err {
      color: var(--ion-color-danger);
    }
    .warn {
      color: var(--ion-color-warning-shade);
    }
    .submit {
      margin: 12px 16px;
    }
  `,
})
export class KidsMeasureFormComponent implements OnInit {
  private readonly api = inject(ApiService);

  readonly boardId = input.required<string>();
  readonly measure = input<KidsMeasure | null>(null);
  readonly children = input<KidsDashboard[]>([]);
  readonly groups = input<MeasureGroupOption[]>([]);
  readonly groupsEnabled = input(true);
  readonly saved = output<void>();
  readonly newGroup = output<(key: string) => void>();

  readonly tiers = KIDS_TIERS;
  readonly frequencies = Object.entries(KIDS_FREQUENCIES)
    .filter(([key]) => key !== 'holidays')
    .map(([key, label]) => ({ key, label }));
  readonly newGroupValue = NEW_MEASURE_GROUP_VALUE;
  readonly busy = signal(false);
  readonly errors = signal<Record<string, string>>({});
  readonly failure = signal('');

  name = '';
  childLabel = '';
  definition = '';
  tier = 'small';
  points: number | string | null = 3;
  readonly group = signal('chores');
  frequency = 'daily';
  maxPerDay = 1;
  cooldown: number | string | null = 0;
  evidence = 'none';
  childIds: string[] = [];

  ngOnInit(): void {
    const m = this.measure();
    this.group.set(this.groups()[0]?.key || 'chores');
    if (!m) return;
    this.name = m.name;
    this.childLabel = m.child_label || '';
    this.definition = m.definition || '';
    this.tier = m.effort_tier || 'small';
    this.points = Number(m.points);
    this.group.set(m.measure_category || this.group());
    this.frequency = m.frequency;
    this.maxPerDay = m.max_per_day || 1;
    this.cooldown = m.cooldown_minutes || 0;
    this.evidence = m.evidence || 'none';
    this.childIds = [...(m.child_ids ?? [])];
  }

  pickTier(key: string): void {
    this.tier = key;
    const tier = KIDS_TIERS.find((row) => row.key === key);
    const value = Number(this.points);
    if (tier && (value < tier.min || value > tier.max)) this.points = tier.min;
  }

  pickGroup(value: string): void {
    if (value === NEW_MEASURE_GROUP_VALUE) {
      this.newGroup.emit((key) => this.group.set(key));
      return;
    }
    this.group.set(value);
  }

  tierWarning(): string {
    const tier = KIDS_TIERS.find((row) => row.key === this.tier);
    const value = Number(this.points);
    if (!tier || !value || (value >= tier.min && value <= tier.max)) return '';
    return `${tier.label} measures are usually ${tier.min}–${tier.max} points.`;
  }

  async save(): Promise<void> {
    const points = Number(this.points);
    const errors: Record<string, string> = {};
    if (!(points > 0)) errors['points'] = 'Measures only add points. Use a value above 0.';
    if (this.childLabel.trim().split(/\s+/).filter(Boolean).length > 3) {
      errors['child_label'] = "Keep the child's label to three words or fewer.";
    }
    this.errors.set(errors);
    this.failure.set('');
    if (Object.keys(errors).length) return;
    const all = !this.childIds.length || this.childIds.length === this.children().length;
    const body = {
      name: this.name.trim(),
      points,
      measure_category: this.group(),
      frequency: this.frequency,
      max_per_day: this.maxPerDay,
      cooldown_minutes: this.maxPerDay > 1 ? Number(this.cooldown) || 0 : 0,
      effort_tier: this.tier,
      definition: this.definition.trim(),
      evidence: this.evidence,
      child_label: this.childLabel.trim() || this.name.trim().split(/\s+/).slice(0, 3).join(' '),
      child_ids: all ? null : this.childIds,
    };
    this.busy.set(true);
    try {
      const existing = this.measure();
      if (existing) await firstValueFrom(this.api.kidsUpdateMeasure(this.boardId(), existing.meta_id, body));
      else await firstValueFrom(this.api.kidsCreateMeasure(this.boardId(), body));
      this.saved.emit();
    } catch (err) {
      const fields = kidsFieldErrors(err);
      this.errors.set(fields);
      if (!fields['name'] && !fields['points'] && !fields['child_label']) {
        this.failure.set(extractErrorMessage(err));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
