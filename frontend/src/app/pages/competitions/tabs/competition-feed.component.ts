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
import {
  IonButton,
  IonIcon,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
  IonSpinner,
  type InfiniteScrollCustomEvent,
} from '@ionic/angular/standalone';

import { ApiService } from '../../../core/api.service';
import { extractErrorMessage } from '../../../core/error-message';
import type { CompetitionDetail, Post } from '../../../core/models';
import { isKpiBoard } from '../../../core/models';
import { RealtimeService } from '../../../core/realtime.service';
import { PostCardComponent } from '../../../shared/post-card.component';
import { PostComposerComponent } from '../../../shared/post-composer.component';

@Component({
  selector: 'fm-competition-feed',
  standalone: true,
  imports: [
    IonSpinner,
    IonIcon,
    IonButton,
    IonInfiniteScroll,
    IonInfiniteScrollContent,
    PostCardComponent,
    PostComposerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (periodBanner(); as period) {
      <p class="period-banner" role="status">{{ period }}</p>
    }
    @if (canPost()) {
      <fm-post-composer
        [competitionId]="competition().id"
        (posted)="prepend($event)"
      />
    }

    @if (loading()) {
      <div class="centered"><ion-spinner name="crescent" /></div>
    } @else if (error()) {
      <div class="fm-empty">
        <ion-icon name="alert-circle-outline" aria-hidden="true" />
        <h3>Feed unavailable</h3>
        <p>{{ error() }}</p>
        <ion-button fill="clear" (click)="load()">Try again</ion-button>
      </div>
    } @else if (posts().length === 0) {
      <div class="fm-empty">
        <ion-icon name="chatbubbles-outline" aria-hidden="true" />
        <h3>{{ emptyTitle() }}</h3>
        <p>{{ emptyBody() }}</p>
      </div>
    } @else {
      @for (post of posts(); track post.id) {
        <fm-post-card
          [post]="post"
          [competitionId]="competition().id"
          [canModerate]="canModerate()"
          (deleted)="remove(post.id)"
        />
      }

      <ion-infinite-scroll [disabled]="!nextUrl()" (ionInfinite)="loadMore($event)">
        <ion-infinite-scroll-content loadingSpinner="crescent" />
      </ion-infinite-scroll>
    }
  `,
  styles: [
    `
      .centered {
        display: grid;
        place-items: center;
        padding: 64px 0;
      }

      .period-banner {
        margin: 8px 16px 0;
        font-size: 0.85rem;
        color: var(--ion-color-medium-shade, #6b7280);
      }
    `,
  ],
})
export class CompetitionFeedComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  readonly competition = input.required<CompetitionDetail>();

  readonly posts = signal<Post[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly nextUrl = signal<string | null>(null);

  emptyTitle(): string {
    return isKpiBoard(this.competition()) ? 'No updates yet' : 'Quiet in here';
  }

  emptyBody(): string {
    if (isKpiBoard(this.competition())) {
      return 'Logged KPI points and team posts will show up here.';
    }
    return 'Share a match photo, a clip, or some trash talk to get things going.';
  }

  periodBanner(): string | null {
    const competition = this.competition();
    if (!isKpiBoard(competition)) return null;
    const starts = competition.starts_on;
    if (!starts) return null;
    const settings = competition.settings_json ?? {};
    const period = String(settings['kpi_period'] ?? 'quarter');
    const label =
      period === 'semester' ? 'Semester' : period === 'year' ? 'Year' : 'Quarter';
    const startLabel = this.shortDate(starts);
    const ends = competition.ends_on;
    return ends ? `${label}: ${startLabel} – ${this.shortDate(ends)}` : `${label} from ${startLabel}`;
  }

  private shortDate(iso: string): string {
    const date = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  ngOnInit(): void {
    this.load();

    // Keep the latest event or post on top as soon as the feed changes.
    this.realtime
      .on<{ post_id: string; author_id: string }>('post.created')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load(false));

    this.realtime
      .on<{ post_id: string }>('post.updated')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load(false));

    this.realtime
      .on<{ post_id: string }>('post.deleted')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((payload) => this.remove(payload.post_id));
  }

  load(showSpinner = true): void {
    if (showSpinner) this.loading.set(true);
    this.error.set(null);

    this.api.listPosts(this.competition().id, { page_size: 20 }).subscribe({
      next: (page) => {
        this.posts.set(page.results);
        this.nextUrl.set(page.next);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(extractErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  loadMore(event: InfiniteScrollCustomEvent): void {
    const url = this.nextUrl();
    if (!url) {
      void event.target.complete();
      return;
    }

    this.api.loadMorePosts(url).subscribe({
      next: (page) => {
        this.posts.update((current) => [...current, ...page.results]);
        this.nextUrl.set(page.next);
        void event.target.complete();
      },
      error: () => void event.target.complete(),
    });
  }

  prepend(post: Post): void {
    this.posts.update((current) => [post, ...current]);
  }

  remove(postId: string): void {
    this.posts.update((current) => current.filter((post) => post.id !== postId));
  }

  canPost(): boolean {
    const role = this.competition().my_role;
    return role !== null && role !== 'viewer';
  }

  canModerate(): boolean {
    const role = this.competition().my_role;
    return role === 'owner' || role === 'admin';
  }
}
