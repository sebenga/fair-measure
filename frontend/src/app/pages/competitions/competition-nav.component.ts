import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { IonLabel, IonSegment, IonSegmentButton, IonToolbar } from '@ionic/angular/standalone';

import type { CompetitionDetail } from '../../core/models';
import {
  isKidsBoard,
  isKpiBoard,
  isPointsTable,
  kidsHidesRanking,
  showsCup,
  showsFantasy,
} from '../../core/models';
import { ReleasesService } from '../../core/releases.service';

export type CompetitionNavTab =
  | 'feed'
  | 'fixtures'
  | 'cup'
  | 'standings'
  | 'fantasy'
  | 'partners'
  | 'approvals'
  | 'setup';

@Component({
  selector: 'fm-competition-nav',
  standalone: true,
  imports: [IonToolbar, IonSegment, IonSegmentButton, IonLabel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // display:contents so ion-toolbar is a direct layout child of ion-header and stays pinned.
  host: { class: 'fm-competition-nav' },
  template: `
    <ion-toolbar class="comp-nav-bar">
      <ion-segment [value]="active()" [scrollable]="true">
        <ion-segment-button value="feed" (click)="pick('feed')">
          <ion-label>Feed</ion-label>
        </ion-segment-button>
        @if (showsFixtures()) {
          <ion-segment-button value="fixtures" (click)="pick('fixtures')">
            <ion-label>Fixtures</ion-label>
          </ion-segment-button>
        }
        @if (showsCupTab()) {
          <ion-segment-button value="cup" (click)="pick('cup')">
            <ion-label>Cup</ion-label>
          </ion-segment-button>
        }
        @if (showsTable()) {
          <ion-segment-button value="standings" (click)="pick('standings')">
            <ion-label>{{ growthLabel() ? 'Growth' : 'Table' }}</ion-label>
          </ion-segment-button>
        }
        @if (showsFantasyTab()) {
          <ion-segment-button value="fantasy" (click)="pick('fantasy')">
            <ion-label>Fantasy</ion-label>
          </ion-segment-button>
        }
        <ion-segment-button value="partners" (click)="pick('partners')">
          <ion-label>Inbox</ion-label>
        </ion-segment-button>
        @if (showsApprovals()) {
          <ion-segment-button value="approvals" (click)="pick('approvals')">
            <ion-label>Approvals</ion-label>
          </ion-segment-button>
        }
        @if (canManage()) {
          <ion-segment-button value="setup" (click)="pick('setup')">
            <ion-label>Setup</ion-label>
          </ion-segment-button>
        }
      </ion-segment>
    </ion-toolbar>
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .comp-nav-bar {
        --background: var(--ion-toolbar-background, var(--ion-background-color, #fff));
        position: sticky;
        top: 0;
        z-index: 20;
      }
    `,
  ],
})
export class CompetitionNavComponent {
  private readonly releases = inject(ReleasesService);

  readonly competition = input<CompetitionDetail | null>(null);
  readonly active = input<CompetitionNavTab>('feed');
  readonly canManage = input(false);
  readonly selected = output<CompetitionNavTab>();

  readonly growthLabel = computed(() => {
    const competition = this.competition();
    return competition ? isKidsBoard(competition) && kidsHidesRanking(competition) : false;
  });

  showsFixtures(): boolean {
    const competition = this.competition();
    return competition ? !isPointsTable(competition) : false;
  }

  showsCupTab(): boolean {
    return showsCup(this.competition());
  }

  showsTable(): boolean {
    return this.competition()?.format !== 'knockout';
  }

  showsFantasyTab(): boolean {
    const competition = this.competition();
    return competition ? showsFantasy(competition) && this.releases.isOpen('fantasy') : false;
  }

  showsApprovals(): boolean {
    const competition = this.competition();
    if (!competition || !this.canManage()) return false;
    return isKpiBoard(competition) && Boolean(competition.settings_json?.['require_manager_approval']);
  }

  pick(tab: CompetitionNavTab): void {
    this.selected.emit(tab);
  }
}
