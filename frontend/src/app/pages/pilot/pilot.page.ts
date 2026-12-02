import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonNote,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
  ToastController,
  IonBackButton,
} from '@ionic/angular/standalone';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';
import type { PilotSuggestion, PilotSuggestionKind } from '../../core/models';
import { ReleasesService } from '../../core/releases.service';
import { PageHeroComponent } from '../../shared/page-hero.component';
import { BackHrefPipe } from '../../shared/back-href.pipe';

@Component({
  selector: 'fm-pilot',
  standalone: true,
  imports: [
    BackHrefPipe,
    DatePipe,
    FormsModule,
    IonBackButton,
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonInput,
    IonItem,
    IonLabel,
    IonList,
    IonNote,
    IonSpinner,
    IonTextarea,
    IonTitle,
    IonToolbar,
    PageHeroComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './pilot.page.scss',
  template: `
    <ion-header translucent="true">
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="'/tabs/competitions' | backHref" />
        </ion-buttons>
        <ion-title>Pilot suggestions</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content fullscreen="true">
      <fm-page-hero
        eyebrow="Pilot"
        title="Help shape Fair Measure"
        subtitle="Suggest product improvements or where the platform should scale next. Staff read every idea."
        image="assets/landing/corp-kpi.jpg"
      />

      <section class="form fm-card">
        <h2>Send an idea</h2>
        <p class="hint">
          Pick whether this is about how something works today, or how Fair Measure should grow.
        </p>
        <div class="kinds" role="radiogroup" aria-label="Suggestion type">
          <button
            type="button"
            role="radio"
            [attr.aria-checked]="kind() === 'functionality'"
            [class.on]="kind() === 'functionality'"
            (click)="kind.set('functionality')"
          >
            <ion-icon name="construct-outline" aria-hidden="true" />
            <span>
              <strong>Functionality</strong>
              <small>Improve something that already exists</small>
            </span>
          </button>
          <button
            type="button"
            role="radio"
            [attr.aria-checked]="kind() === 'scaleup'"
            [class.on]="kind() === 'scaleup'"
            (click)="kind.set('scaleup')"
          >
            <ion-icon name="trending-up-outline" aria-hidden="true" />
            <span>
              <strong>Scale-up</strong>
              <small>New sports, audiences or growth areas</small>
            </span>
          </button>
        </div>

        <ion-list inset="true">
          <ion-item>
            <ion-input
              label="Title"
              labelPlacement="stacked"
              [(ngModel)]="title"
              maxlength="160"
              [disabled]="busy()"
            />
          </ion-item>
          <ion-item>
            <ion-textarea
              label="Your suggestion"
              labelPlacement="stacked"
              [(ngModel)]="body"
              [autoGrow]="true"
              maxlength="4000"
              [disabled]="busy()"
            />
          </ion-item>
        </ion-list>
        <ion-button expand="block" class="action" [disabled]="busy()" (click)="submit()">
          @if (busy()) {
            <ion-spinner name="crescent" />
            Sending…
          } @else {
            Send suggestion
          }
        </ion-button>
        <ion-note class="footnote">Ideas stay with the pilot team. You can send more than one.</ion-note>
      </section>

      <section class="mine">
        <h3 class="fm-section-title">Your suggestions</h3>
        @if (loading()) {
          <div class="center"><ion-spinner /></div>
        } @else if (mine().length === 0) {
          <p class="hint empty">Nothing sent yet. Your ideas will show here after you send one.</p>
        } @else {
          <ion-list inset="true">
            @for (row of mine(); track row.id) {
              <ion-item>
                <ion-label>
                  <p class="kind">{{ kindLabel(row.kind) }} · {{ statusLabel(row.status) }}</p>
                  <h2>{{ row.title }}</h2>
                  <p>{{ row.body }}</p>
                  <p class="when">{{ row.created_at | date: 'mediumDate' }}</p>
                </ion-label>
              </ion-item>
            }
          </ion-list>
        }
      </section>

      @if (releases.platformAdmin()) {
        <section class="admin">
          <h3 class="fm-section-title">All pilot ideas</h3>
          <p class="hint">Visible to platform staff only. Turn this tab on or off under Platform releases.</p>
          @if (adminLoading()) {
            <div class="center"><ion-spinner /></div>
          } @else if (adminRows().length === 0) {
            <p class="hint empty">No suggestions yet.</p>
          } @else {
            <ion-list inset="true">
              @for (row of adminRows(); track row.id) {
                <ion-item>
                  <ion-label>
                    <p class="kind">
                      {{ kindLabel(row.kind) }} · {{ statusLabel(row.status) }} ·
                      {{ row.user.display_name }}
                    </p>
                    <h2>{{ row.title }}</h2>
                    <p>{{ row.body }}</p>
                    <p class="when">{{ row.created_at | date: 'mediumDate' }}</p>
                  </ion-label>
                </ion-item>
              }
            </ion-list>
          }
        </section>
      }
    </ion-content>
  `,
})
export class PilotPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toasts = inject(ToastController);
  readonly releases = inject(ReleasesService);

  readonly kind = signal<PilotSuggestionKind>('functionality');
  readonly busy = signal(false);
  readonly loading = signal(true);
  readonly mine = signal<PilotSuggestion[]>([]);
  readonly adminLoading = signal(false);
  readonly adminRows = signal<PilotSuggestion[]>([]);

  title = '';
  body = '';

  ngOnInit(): void {
    this.refreshMine();
    if (this.releases.platformAdmin()) {
      this.refreshAdmin();
    }
  }

  kindLabel(kind: PilotSuggestionKind): string {
    return kind === 'scaleup' ? 'Scale-up' : 'Functionality';
  }

  statusLabel(status: PilotSuggestion['status']): string {
    return status.charAt(0).toUpperCase() + status.slice(1);
  }

  submit(): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.api
      .createPilotSuggestion({
        kind: this.kind(),
        title: this.title.trim(),
        body: this.body.trim(),
      })
      .subscribe({
        next: async () => {
          this.busy.set(false);
          this.title = '';
          this.body = '';
          this.refreshMine();
          if (this.releases.platformAdmin()) this.refreshAdmin();
          const toast = await this.toasts.create({
            message: 'Thanks — your suggestion is with the pilot team.',
            duration: 2800,
            color: 'success',
          });
          await toast.present();
        },
        error: async (err: unknown) => {
          this.busy.set(false);
          const toast = await this.toasts.create({
            message: extractErrorMessage(err, 'Could not send that suggestion.'),
            duration: 3200,
            color: 'danger',
          });
          await toast.present();
        },
      });
  }

  private refreshMine(): void {
    this.loading.set(true);
    this.api.listMyPilotSuggestions().subscribe({
      next: (rows) => {
        this.mine.set(rows);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  private refreshAdmin(): void {
    this.adminLoading.set(true);
    this.api.listPilotSuggestionsAdmin().subscribe({
      next: (rows) => {
        this.adminRows.set(rows);
        this.adminLoading.set(false);
      },
      error: () => this.adminLoading.set(false),
    });
  }
}
