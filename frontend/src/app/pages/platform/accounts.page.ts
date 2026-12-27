import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  IonBackButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonSearchbar,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ToastController,
} from '@ionic/angular/standalone';
import { Subject, debounceTime } from 'rxjs';

import { extractErrorMessage } from '../../core/error-message';
import {
  PlatformAccountRow,
  ReleasesService,
} from '../../core/releases.service';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import { PageHeroComponent } from '../../shared/page-hero.component';
import { PlatformStaffNavComponent } from './platform-staff-nav.component';

type AccountFilter = 'all' | 'active' | 'staff' | 'verified';

@Component({
  selector: 'fm-platform-accounts',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BackHrefPipe,
    DatePipe,
    IonBackButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonSearchbar,
    IonSpinner,
    IonTitle,
    IonToolbar,
    PageHeroComponent,
    PlatformStaffNavComponent,
    RouterLink,
  ],
  styleUrl: './accounts.page.scss',
  template: `
    <ion-header translucent="true">
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="'/tabs/profile' | backHref" />
        </ion-buttons>
        <ion-title>Accounts</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content fullscreen="true">
      <div class="staff-shell">
        <fm-platform-staff-nav />
        <div class="staff-main">
      <fm-page-hero
        eyebrow="Platform admin"
        title="Accounts on Fair Measure"
        subtitle="Search real or testing accounts by email, name or phone. Open a row for memberships and roles."
        image="assets/landing/hero.jpg"
      />

      <div class="categories filters" role="group" aria-label="Account category">
        <button type="button" class="filter" [class.on]="category() === 'real'"
          [attr.aria-pressed]="category() === 'real'" (click)="setCategory('real')">
          Real accounts
        </button>
        <button type="button" class="filter" [class.on]="category() === 'testing'"
          [attr.aria-pressed]="category() === 'testing'" (click)="setCategory('testing')">
          Testing accounts
        </button>
      </div>

      @if (category() === 'testing') {
        <p class="hint">Demo accounts, example.com accounts, and accounts with invalid email addresses are separate from real accounts.</p>
      }

      @if (deleteError()) {
        <p class="hint" role="alert">{{ deleteError() }}</p>
      }

      <ion-searchbar
        placeholder="Search email, name or phone"
        [value]="query()"
        (ionInput)="onSearch($any($event.detail.value) ?? '')"
        debounce="0"
      />

      <div class="filters" role="group" aria-label="Show">
        @for (option of filters; track option.value) {
          <button
            type="button"
            class="filter"
            [class.on]="filter() === option.value"
            (click)="setFilter(option.value)"
          >
            {{ option.label }}
          </button>
        }
      </div>

      <p class="count">{{ count() }} {{ count() === 1 ? 'account' : 'accounts' }}</p>

      @if (loading()) {
        <div class="center"><ion-spinner /></div>
      } @else if (error()) {
        <p class="hint" role="alert">{{ error() }}</p>
      } @else {
        <div class="table-wrap fm-card">
          <table>
            <thead>
              <tr>
                <th>Account</th>
                <th>Phone</th>
                <th>Joined</th>
                <th>Flags</th>
                <th>Leagues</th>
                @if (category() === 'testing') {
                  <th>Actions</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of results(); track row.id) {
                <tr [routerLink]="['/tabs/platform/accounts', row.id]" tabindex="0">
                  <td>
                    <strong>{{ row.display_name || row.email }}</strong>
                    <small>{{ row.email }}</small>
                    @if (row.given_name || row.family_name) {
                      <small>{{ row.given_name }} {{ row.family_name }}</small>
                    }
                  </td>
                  <td>{{ row.phone || '—' }}</td>
                  <td>
                    @if (row.date_joined) {
                      {{ row.date_joined | date: 'd MMM y' }}
                    } @else {
                      —
                    }
                  </td>
                  <td>
                    <span class="tags">
                      @if (category() === 'testing') {
                        <span class="tag warn">Testing</span>
                      }
                      @if (!row.is_active) {
                        <span class="tag warn">Inactive</span>
                      }
                      @if (row.is_staff) {
                        <span class="tag">Staff</span>
                      }
                      @if (row.is_demo) {
                        <span class="tag warn">Demo profile</span>
                      }
                      @if (row.email_verified) {
                        <span class="tag">Verified</span>
                      } @else {
                        <span class="tag warn">Unverified</span>
                      }
                    </span>
                  </td>
                  <td>{{ row.memberships }}</td>
                  @if (category() === 'testing') {
                    <td (click)="$event.stopPropagation()" (keydown)="$event.stopPropagation()">
                      @if (confirmDelete() === row.id) {
                        <div class="delete-actions">
                          <span>Permanently delete this testing account?</span>
                          <button type="button" class="pill danger" [disabled]="!!deleting()"
                            (click)="deleteAccount(row)">
                            {{ deleting() === row.id ? 'Deleting…' : 'Confirm delete' }}
                          </button>
                          <button type="button" class="pill" [disabled]="!!deleting()"
                            (click)="confirmDelete.set(null)">Cancel</button>
                        </div>
                      } @else {
                        <button type="button" class="pill danger"
                          [disabled]="!!deleting() || row.is_staff"
                          [attr.aria-label]="'Delete testing account ' + (row.display_name || row.email)"
                          (click)="confirmDelete.set(row.id)">Delete</button>
                      }
                    </td>
                  }
                </tr>
              } @empty {
                <tr>
                  <td [attr.colspan]="category() === 'testing' ? 6 : 5" class="empty">No account matches.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        @if (totalPages() > 1) {
          <div class="pager">
            <button type="button" class="pill" [disabled]="page() <= 1 || loading()" (click)="goPage(page() - 1)">
              Previous
            </button>
            <span>Page {{ page() }} of {{ totalPages() }}</span>
            <button
              type="button"
              class="pill"
              [disabled]="page() >= totalPages() || loading()"
              (click)="goPage(page() + 1)"
            >
              Next
            </button>
          </div>
        }
      }
        </div>
      </div>
    </ion-content>
  `,
})
export class PlatformAccountsPage implements OnInit {
  private readonly releases = inject(ReleasesService);
  private readonly toasts = inject(ToastController);
  private readonly search$ = new Subject<string>();

  readonly filters: Array<{ value: AccountFilter; label: string }> = [
    { value: 'all', label: 'All' },
    { value: 'active', label: 'Active' },
    { value: 'staff', label: 'Staff' },
    { value: 'verified', label: 'Verified' },
  ];

  readonly category = signal<'real' | 'testing'>('real');
  readonly confirmDelete = signal<string | null>(null);
  readonly deleting = signal<string | null>(null);
  readonly deleteError = signal<string | null>(null);
  private loadSequence = 0;
  readonly query = signal('');
  readonly filter = signal<AccountFilter>('all');
  readonly page = signal(1);
  readonly pageSize = 50;
  readonly count = signal(0);
  readonly results = signal<PlatformAccountRow[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.count() / this.pageSize)));

  constructor() {
    this.search$.pipe(debounceTime(280), takeUntilDestroyed()).subscribe((value) => {
      this.query.set(value);
      this.page.set(1);
      this.load();
    });
  }

  ngOnInit(): void {
    this.load();
  }

  onSearch(value: string): void {
    this.search$.next(value.trim());
  }

  setCategory(value: 'real' | 'testing'): void {
    if (this.category() === value) return;
    this.category.set(value);
    this.page.set(1);
    this.confirmDelete.set(null);
    this.deleteError.set(null);
    this.load();
  }

  deleteAccount(row: PlatformAccountRow): void {
    if (this.category() !== 'testing' || this.deleting()) return;
    this.deleting.set(row.id);
    this.deleteError.set(null);
    this.releases.deleteTestingAccount(row.id).subscribe({
      next: () => {
        this.deleting.set(null);
        this.confirmDelete.set(null);
        if (this.category() === 'testing') {
          if (this.results().length === 1 && this.page() > 1) {
            this.page.update((page) => page - 1);
          }
          this.load();
        }
        void this.toasts
          .create({ message: 'Testing account deleted.', duration: 2400, color: 'success' })
          .then((toast) => toast.present());
      },
      error: (err: unknown) => {
        this.deleting.set(null);
        this.confirmDelete.set(null);
        this.deleteError.set(extractErrorMessage(err, 'Could not delete testing account.'));
      },
    });
  }

  setFilter(value: AccountFilter): void {
    if (this.filter() === value) return;
    this.filter.set(value);
    this.page.set(1);
    this.load();
  }

  goPage(next: number): void {
    this.page.set(next);
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.confirmDelete.set(null);
    const sequence = ++this.loadSequence;
    const filter = this.filter();
    this.releases
      .accounts({
        category: this.category(),
        q: this.query(),
        active: filter === 'active' ? '1' : '',
        staff: filter === 'staff' ? '1' : '',
        verified: filter === 'verified' ? '1' : '',
        page: this.page(),
        page_size: this.pageSize,
      })
      .subscribe({
        next: (payload) => {
          if (sequence !== this.loadSequence) return;
          this.results.set(payload.results);
          this.count.set(payload.count);
          this.page.set(payload.page);
          this.loading.set(false);
        },
        error: async (err: unknown) => {
          if (sequence !== this.loadSequence) return;
          this.loading.set(false);
          const message = extractErrorMessage(err, 'Could not load accounts.');
          this.error.set(message);
          const toast = await this.toasts.create({ message, duration: 3200, color: 'danger' });
          await toast.present();
        },
      });
  }
}
