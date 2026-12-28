import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular/standalone';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { type KidsLanguage, type KidsString, kidsText } from '../../core/kids-i18n';
import { type KidsSession, clearKidsSession, loadKidsSession } from '../../core/kids-session';
import { registerKidsIcons } from '../../core/kids-ui';
import { PushService } from '../../core/push.service';
import { type KidsChildTab, KidsChildViewComponent } from './kids-child-view.component';

/** A child's own device: only their view, signed in with a child session. */
@Component({
  selector: 'fm-kids-child',
  standalone: true,
  imports: [IonContent, IonIcon, RouterLink, KidsChildViewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      @if (session(); as kid) {
        <header class="top">
          <strong>{{ kid.name }}</strong>
          @if (push.supported() && !pushOn()) {
            <button type="button" class="bell" aria-label="Turn on notifications" (click)="enablePush(kid)">
              <ion-icon name="notifications-outline" aria-hidden="true" />
            </button>
          }
        </header>
        <nav class="tabs" aria-label="Child view">
          @for (item of tabs; track item.key) {
            <button type="button" [class.on]="tab() === item.key" (click)="tab.set(item.key)">
              <ion-icon [name]="item.icon" aria-hidden="true" />
              {{ t(item.label) }}
            </button>
          }
        </nav>
        <fm-kids-child-view
          [competitionId]="kid.boardId"
          [childId]="kid.childId"
          [childToken]="kid.token"
          [tab]="tab()"
          (languageChange)="language.set($event)"
          (expired)="end()"
        />
      } @else {
        <div class="fm-empty">
          <ion-icon name="lock-closed-outline" aria-hidden="true" />
          <h3>Ask a grown-up</h3>
          <p>This child session has ended. A grown-up can open it again.</p>
          <a [routerLink]="['/tabs/family', boardId]">Grown-up sign in</a>
        </div>
      }
    </ion-content>
  `,
  styles: `
    ion-content::part(scroll) {
      max-width: 640px;
      margin: 0 auto;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 16px 16px 8px;
      font-size: 1.3rem;
      color: var(--fm-ink);
    }
    .bell {
      width: 64px;
      height: 64px;
      border: 0;
      border-radius: 18px;
      background: var(--fm-chip-bg);
      color: var(--fm-ink);
      font-size: 1.4rem;
    }
    .tabs {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin: 0 16px;
    }
    .tabs button {
      min-height: 64px;
      display: grid;
      place-items: center;
      gap: 2px;
      border: 0;
      border-radius: 16px;
      background: var(--fm-chip-bg);
      color: var(--fm-ink);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .tabs button.on {
      background: var(--fm-gradient);
      color: var(--fm-on-fill, #fff);
    }
    .tabs ion-icon {
      font-size: 1.3rem;
    }
  `,
})
export class KidsChildPage {
  private readonly api = inject(ApiService);
  readonly push = inject(PushService);
  readonly boardId = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';
  readonly session = signal<KidsSession | null>(loadKidsSession(this.boardId));
  readonly tab = signal<KidsChildTab>('dashboard');
  readonly language = signal<KidsLanguage>('en');
  readonly pushOn = signal(false);
  readonly tabs: { key: KidsChildTab; label: KidsString; icon: string }[] = [
    { key: 'dashboard', label: 'home', icon: 'home-outline' },
    { key: 'tasks', label: 'tasks', icon: 'list-outline' },
    { key: 'shop', label: 'shop', icon: 'bag-handle-outline' },
  ];

  constructor() {
    registerKidsIcons();
  }

  t(key: KidsString): string {
    return kidsText(this.language(), key);
  }

  end(): void {
    clearKidsSession();
    this.session.set(null);
  }

  async enablePush(kid: KidsSession): Promise<void> {
    try {
      const token = await this.push.deviceToken();
      if (!token) return;
      await firstValueFrom(
        this.api.kidsSession(kid.boardId, kid.childId, { push_token: token }, kid.token),
      );
      this.pushOn.set(true);
    } catch {
      // Notifications are optional on a child's device.
    }
  }
}
