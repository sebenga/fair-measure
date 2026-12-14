import { DatePipe, TitleCasePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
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
import { PlatformAccountDetail, ReleasesService } from '../../core/releases.service';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import { PageHeroComponent } from '../../shared/page-hero.component';
import { PlatformStaffNavComponent } from './platform-staff-nav.component';

@Component({
  selector: 'fm-platform-account-detail',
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
    PageHeroComponent,
    PlatformStaffNavComponent,
    TitleCasePipe,
  ],
  styleUrl: './account-detail.page.scss',
  template: `
    <ion-header translucent="true">
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="'/tabs/platform/accounts' | backHref" />
        </ion-buttons>
        <ion-title>Account</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content fullscreen="true">
      <div class="staff-shell">
        <fm-platform-staff-nav />
        <div class="staff-main">
      @if (loading()) {
        <div class="center"><ion-spinner /></div>
      } @else if (error()) {
        <p class="hint" role="alert">{{ error() }}</p>
      } @else if (account(); as row) {
        <fm-page-hero
          eyebrow="Platform admin"
          [title]="row.display_name || row.email"
          [subtitle]="row.email"
          image="assets/landing/hero.jpg"
        />

        <section class="panel fm-card" aria-labelledby="profile-title">
          <h2 id="profile-title">Profile</h2>
          <dl class="grid">
            <div>
              <dt>Given name</dt>
              <dd>{{ row.given_name || '—' }}</dd>
            </div>
            <div>
              <dt>Family name</dt>
              <dd>{{ row.family_name || '—' }}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{{ row.phone || '—' }}</dd>
            </div>
            <div>
              <dt>City</dt>
              <dd>{{ row.city || '—' }}</dd>
            </div>
            <div>
              <dt>Country</dt>
              <dd>{{ row.country || '—' }}</dd>
            </div>
            <div>
              <dt>Joined</dt>
              <dd>
                @if (row.date_joined) {
                  {{ row.date_joined | date: 'd MMM y, HH:mm' }}
                } @else {
                  —
                }
              </dd>
            </div>
            <div>
              <dt>Last login</dt>
              <dd>
                @if (row.last_login) {
                  {{ row.last_login | date: 'd MMM y, HH:mm' }}
                } @else {
                  —
                }
              </dd>
            </div>
            <div>
              <dt>Flags</dt>
              <dd>
                <span class="tags">
                  <span class="tag" [class.warn]="!row.is_active">
                    {{ row.is_active ? 'Active' : 'Inactive' }}
                  </span>
                  @if (row.is_staff) {
                    <span class="tag">Staff</span>
                  }
                  <span class="tag" [class.warn]="!row.email_verified">
                    {{ row.email_verified ? 'Verified' : 'Unverified' }}
                  </span>
                </span>
              </dd>
            </div>
            @if (row.social_providers.length) {
              <div>
                <dt>Signed in with</dt>
                <dd>{{ row.social_providers.join(', ') }}</dd>
              </div>
            }
            @if (row.headline) {
              <div class="wide">
                <dt>Headline</dt>
                <dd>{{ row.headline }}</dd>
              </div>
            }
            @if (row.bio) {
              <div class="wide">
                <dt>Bio</dt>
                <dd>{{ row.bio }}</dd>
              </div>
            }
          </dl>
        </section>

        <section class="panel fm-card" aria-labelledby="memberships-title">
          <h2 id="memberships-title">
            Competition memberships
            <small>{{ row.memberships }}</small>
          </h2>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Competition</th>
                  <th>Role</th>
                  <th>Sport</th>
                  <th>Joined</th>
                </tr>
              </thead>
              <tbody>
                @for (item of row.competitions; track item.id + item.role) {
                  <tr>
                    <td>
                      <strong>{{ item.name }}</strong>
                      @if (item.is_private) {
                        <small>Private</small>
                      }
                    </td>
                    <td>{{ item.role | titlecase }}</td>
                    <td>{{ item.sport || '—' }}</td>
                    <td>
                      @if (item.joined_at) {
                        {{ item.joined_at | date: 'd MMM y' }}
                      } @else {
                        —
                      }
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="4" class="empty">No competition memberships.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
        </div>
      </div>
    </ion-content>
  `,
})
export class PlatformAccountDetailPage implements OnInit {
  private readonly releases = inject(ReleasesService);
  private readonly route = inject(ActivatedRoute);
  private readonly toasts = inject(ToastController);

  readonly account = signal<PlatformAccountDetail | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.loading.set(false);
      this.error.set('Account not found.');
      return;
    }
    this.releases.account(id).subscribe({
      next: (payload) => {
        this.account.set(payload);
        this.loading.set(false);
      },
      error: async (err: unknown) => {
        this.loading.set(false);
        const message = extractErrorMessage(err, 'Could not load account.');
        this.error.set(message);
        const toast = await this.toasts.create({ message, duration: 3200, color: 'danger' });
        await toast.present();
      },
    });
  }
}
