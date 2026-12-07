import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { IonButton, IonIcon, IonSpinner, IonTextarea } from '@ionic/angular/standalone';

import { Router } from '@angular/router';

import { ApiService } from '../../../core/api.service';
import { AuthService } from '../../../core/auth.service';
import { competitionTabCommands } from '../../../core/competition-id.guard';
import { extractErrorMessage } from '../../../core/error-message';
import type { CompetitionDetail, PartnershipMessage } from '../../../core/models';
import { addIcons } from 'ionicons';
import { alertCircleOutline, chatbubbleEllipsesOutline, logInOutline } from 'ionicons/icons';

import { RealtimeService } from '../../../core/realtime.service';

@Component({
  selector: 'fm-competition-partners',
  standalone: true,
  imports: [DatePipe, FormsModule, IonButton, IonIcon, IonSpinner, IonTextarea],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="partners">
      <header>
        <h3>Competition inbox</h3>
        <p>
          Message the owner and admins as a group. Sponsors and signed-in profiles use this inbox
          for sponsorship, kit, naming rights, questions or a staff league on this competition.
        </p>
      </header>

      @if (!auth.isAuthenticated()) {
        <div class="fm-empty">
          <ion-icon name="log-in-outline" aria-hidden="true" />
          <h3>Sign in to message this competition</h3>
          <p>Sponsors and profiles can write to the owner and admins here.</p>
          <ion-button (click)="goLogin()">Sign in</ion-button>
        </div>
      } @else if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (error()) {
        <div class="fm-empty">
          <ion-icon name="alert-circle-outline" aria-hidden="true" />
          <h3>Inbox unavailable</h3>
          <p>{{ error() }}</p>
          <ion-button fill="clear" (click)="load()">Try again</ion-button>
        </div>
      } @else {
        <div class="thread" #thread>
          @if (messages().length === 0) {
            <div class="empty">
              <ion-icon name="chatbubble-ellipses-outline" aria-hidden="true" />
              <p>
                No messages yet. Introduce yourself or your organisation. The owner and admins are
                in this group with you.
              </p>
            </div>
          } @else {
            @for (message of messages(); track message.id) {
              <article class="bubble" [class.mine]="isMine(message)">
                <header>
                  <strong>{{ message.author.display_name || 'Member' }}</strong>
                  <time>{{ message.created_at | date: 'MMM d, HH:mm' }}</time>
                </header>
                <p>{{ message.body }}</p>
              </article>
            }
          }
        </div>

        <form class="composer" (submit)="send($event)">
          <ion-textarea
            [(ngModel)]="draft"
            name="body"
            rows="3"
            autoGrow="true"
            maxlength="4000"
            placeholder="Message the owner and admins…"
            [disabled]="sending()"
          />
          @if (sendError()) {
            <p class="error" role="alert">{{ sendError() }}</p>
          }
          <ion-button type="submit" [disabled]="sending() || !draft.trim()">
            {{ sending() ? 'Sending…' : 'Send' }}
          </ion-button>
        </form>
      }
    </section>
  `,
  styles: `
    .partners {
      display: grid;
      gap: 14px;
      padding: 12px 16px 28px;
    }
    header h3 {
      margin: 0 0 6px;
      font-size: 1.1rem;
    }
    header p {
      margin: 0;
      color: var(--ion-color-medium);
      font-size: 0.88rem;
      line-height: 1.45;
    }
    .thread {
      display: grid;
      gap: 10px;
      min-height: 180px;
      max-height: min(52vh, 420px);
      overflow: auto;
      padding: 12px;
      border-radius: 16px;
      background: var(--fm-chip-bg, #f1f5f9);
    }
    .empty {
      display: grid;
      justify-items: center;
      gap: 8px;
      padding: 28px 12px;
      text-align: center;
      color: var(--ion-color-medium);
    }
    .empty ion-icon {
      font-size: 2rem;
    }
    .empty p {
      margin: 0;
      max-width: 28ch;
      line-height: 1.45;
      font-size: 0.88rem;
    }
    .bubble {
      justify-self: start;
      max-width: min(92%, 34rem);
      padding: 10px 12px;
      border-radius: 14px 14px 14px 4px;
      background: #fff;
      box-shadow: 0 4px 14px rgb(15 23 42 / 6%);
    }
    .bubble.mine {
      justify-self: end;
      border-radius: 14px 14px 4px 14px;
      background: #e6f4f2;
    }
    .bubble header {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 4px;
      font-size: 0.74rem;
    }
    .bubble header strong {
      color: #0f766e;
    }
    .bubble header time {
      color: var(--ion-color-medium);
    }
    .bubble p {
      margin: 0;
      white-space: pre-wrap;
      line-height: 1.45;
      font-size: 0.92rem;
    }
    .composer {
      display: grid;
      gap: 10px;
    }
    .error {
      margin: 0;
      color: var(--ion-color-danger);
      font-size: 0.86rem;
    }
    .centered {
      display: grid;
      place-items: center;
      min-height: 120px;
    }
  `,
})
export class CompetitionPartnersComponent implements OnInit {
  readonly competition = input.required<CompetitionDetail>();

  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  readonly loading = signal(true);
  readonly sending = signal(false);
  readonly error = signal<string | null>(null);
  readonly sendError = signal<string | null>(null);
  readonly messages = signal<PartnershipMessage[]>([]);
  draft = '';

  constructor() {
    addIcons({ alertCircleOutline, chatbubbleEllipsesOutline, logInOutline });
  }

  ngOnInit(): void {
    if (!this.auth.isAuthenticated()) {
      this.loading.set(false);
      return;
    }
    this.load();
    this.realtime
      .on<{ id: string; competition_id: string }>('partnership.message')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((payload) => {
        if (payload.competition_id !== this.competition().id) return;
        if (this.messages().some((row) => row.id === payload.id)) return;
        this.load(false);
      });
  }

  goLogin(): void {
    const next = competitionTabCommands(this.competition().id, 'partners').join('/');
    void this.router.navigate(['/login'], { queryParams: { next } });
  }

  load(showSpinner = true): void {
    if (!this.auth.isAuthenticated()) {
      this.loading.set(false);
      return;
    }
    if (showSpinner) this.loading.set(true);
    this.error.set(null);
    this.api.listPartnershipMessages(this.competition().id).subscribe({
      next: (rows) => {
        this.messages.set(rows);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(extractErrorMessage(err, 'Could not open the competition inbox.'));
      },
    });
  }

  isMine(message: PartnershipMessage): boolean {
    return message.author.id === this.auth.user()?.id;
  }

  send(event: Event): void {
    event.preventDefault();
    const body = this.draft.trim();
    if (!body || this.sending()) return;
    this.sending.set(true);
    this.sendError.set(null);
    this.api.createPartnershipMessage(this.competition().id, body).subscribe({
      next: (message) => {
        this.messages.update((rows) =>
          rows.some((row) => row.id === message.id) ? rows : [...rows, message],
        );
        this.draft = '';
        this.sending.set(false);
      },
      error: (err) => {
        this.sending.set(false);
        this.sendError.set(extractErrorMessage(err, 'Could not send that message.'));
      },
    });
  }
}

