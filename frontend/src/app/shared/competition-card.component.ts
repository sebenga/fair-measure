import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { DatePipe, TitleCasePipe } from '@angular/common';
import { Router } from '@angular/router';
import { ToastController } from '@ionic/angular/standalone';

import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { competitionTabCommands } from '../core/competition-id.guard';
import { extractErrorMessage } from '../core/error-message';
import { IonBadge, IonButton, IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowForwardOutline } from 'ionicons/icons';

import type { Competition, LiveMatchSummary, Role } from '../core/models';
import { showsCup as competitionShowsCup } from '../core/models';

export type CompetitionCardPromo = {
  kind: 'corporate' | 'government' | 'competition' | 'featured';
  eyebrow: string;
  title: string;
};

export type CompetitionCardTab = 'feed' | 'fixtures' | 'cup' | 'standings';

let nextCardId = 0;

@Component({
  selector: 'fm-competition-card',
  standalone: true,
  imports: [DatePipe, TitleCasePipe, IonBadge, IonButton, IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
      @if (social()) {
    <article class="comp-card" [class.comp-expandable]="expandable()" [class.comp-expanded]="expandable() && expanded()" [attr.data-theme]="competitionTheme()">
      <button type="button" class="comp-cover" (click)="expandable() ? toggleExpanded() : open.emit()"
        [attr.aria-expanded]="expandable() ? expanded() : null"
        [attr.aria-controls]="expandable() ? detailsId : null">
        @if (competition().banner_url; as banner) {
          <img class="comp-banner" [src]="banner" alt="" loading="lazy" decoding="async" />
        }
        <span class="comp-shade" aria-hidden="true"></span>
        <span class="comp-pitch" aria-hidden="true"></span>
        @if (!competition().banner_url) {
          <ion-icon class="comp-watermark" [name]="competitionIcon()" aria-hidden="true" />
        }

        <span class="comp-cover-top">
          <span class="comp-sport">
            <ion-icon [name]="competitionIcon()" aria-hidden="true" />
            {{ sportLabel() || 'Competition' }}
          </span>
          @if (liveMatches().length) {
            <span class="comp-status live"><i aria-hidden="true"></i>Live now</span>
          } @else {
            <span class="comp-status" [attr.data-status]="competition().status">
              <i aria-hidden="true"></i>{{ demoCard() ? '1 hour' : competitionStatusLabel() }}
            </span>
          }
        </span>

        <span class="comp-identity">
          <span class="comp-crest">
            @if (competition().logo_url) {
              <img [src]="competition().logo_url" alt="" />
            } @else {
              <span>{{ initials() }}</span>
            }
          </span>
          <span class="comp-heading">
            <span class="comp-kicker">
              <ion-icon [name]="competition().is_private ? 'lock-closed-outline' : 'globe-outline'" aria-hidden="true" />
              {{ demoCard() ? 'One-hour demo' : competition().is_private ? 'Private competition' : 'Public competition' }}
            </span>
            <span class="comp-title" role="heading" aria-level="2">{{ competition().name }}</span>
          </span>
        </span>
      </button>

      <div class="comp-content-wrap" [attr.id]="expandable() ? detailsId : null" [hidden]="expandable() && !expanded()">
      <div class="comp-content">
        @if (competition().description) {
          <p class="comp-description">{{ competition().description }}</p>
        }

        @if (!demoCard()) {
        <div class="comp-stats">
          <div class="comp-stat">
            <span class="comp-stat-label"><ion-icon name="people-outline" aria-hidden="true" />Entrants</span>
            <strong>{{ competition().participant_count }}</strong>
          </div>
          <div class="comp-stat">
            <span class="comp-stat-label"><ion-icon name="trophy-outline" aria-hidden="true" />Format</span>
            <strong class="comp-format">{{ competitionFormatLabel() }}</strong>
          </div>
          <div class="comp-stat">
            <span class="comp-stat-label"><ion-icon name="calendar-outline" aria-hidden="true" />Schedule</span>
            @if (competition().starts_on || competition().ends_on) {
              <strong class="comp-date">
                @if (competition().starts_on) {
                  <span>{{ competition().starts_on | date: 'd MMM y' : 'UTC' }}</span>
                }
                @if (competition().starts_on && competition().ends_on) {
                  <span class="comp-date-end">to {{ competition().ends_on | date: 'd MMM y' : 'UTC' }}</span>
                } @else if (competition().ends_on) {
                  <span>Ends {{ competition().ends_on | date: 'd MMM y' : 'UTC' }}</span>
                }
              </strong>
            } @else {
              <strong class="comp-format">To be announced</strong>
            }
          </div>
        </div>

        }
        @if (shortcuts() && liveMatches().length) {
          <div class="comp-live" role="region" aria-label="Live matches">
            @for (match of liveMatches(); track match.id) {
              <button type="button" class="comp-match" (click)="goLive(match, $event)">
                <span class="comp-match-live">Live</span>
                @if (match.sides.length >= 2) {
                  <span class="comp-scoreboard">
                    <span class="comp-team">{{ sideName(match, 0) }}</span>
                    <strong>{{ sideScore(match, 0) }} – {{ sideScore(match, 1) }}</strong>
                    <span class="comp-team away">{{ sideName(match, 1) }}</span>
                  </span>
                } @else {
                  <span class="comp-scoreboard">{{ match.label || 'Match' }}</span>
                }
                <ion-icon name="chevron-forward-outline" aria-hidden="true" />
              </button>
            }
          </div>
        }

        <div class="comp-details">
          <div class="comp-tags">
            @if (competition().is_demo) { <span>Demo · 1 hour</span> }
            @if (competition().show_on_landing) { <span><ion-icon name="star-outline" aria-hidden="true" />Featured</span> }
            @if (competition().open_to_scouts) { <span><ion-icon name="eye-outline" aria-hidden="true" />Open to scouts</span> }
            @if (competition().my_role && competition().my_role !== 'viewer') {
              <span><ion-icon name="shield-checkmark-outline" aria-hidden="true" />{{ competition().my_role | titlecase }}</span>
            }
          </div>
          <div class="comp-primary-actions">
            @if (showFollow() && canFollow()) {
              <button type="button" class="comp-follow" [disabled]="followBusy()" (click)="onFollow($event)">
                <ion-icon name="add-outline" aria-hidden="true" />Follow
              </button>
            } @else if (showFollow() && isFollowing()) {
              <button type="button" class="comp-follow following" [disabled]="followBusy()" (click)="onUnfollow($event)">
                <ion-icon name="checkmark-outline" aria-hidden="true" />Following
              </button>
            }
            <button type="button" class="comp-open" [disabled]="actionBusy() || actionDisabled()" (click)="open.emit()">
              {{ actionBusy() ? 'Building…' : (actionLabel() || 'View competition') }} <ion-icon name="arrow-forward-outline" aria-hidden="true" />
            </button>
          </div>
        </div>

        @if (promo(); as ad) {
          <button type="button" class="comp-promo" [attr.data-kind]="ad.kind" (click)="onPromo($event)">
            <ion-icon name="ribbon-outline" aria-hidden="true" />
            <span>{{ ad.eyebrow }}</span>
            <strong>{{ ad.title }}</strong>
            <ion-icon name="chevron-forward-outline" aria-hidden="true" />
          </button>
        }
      </div>

      @if (shortcuts()) {
        <nav class="comp-actions" aria-label="Open a section">
          @if (showsFixtures()) {
            <button type="button" (click)="goTab('fixtures', $event)">
              <ion-icon name="calendar-outline" aria-hidden="true" />Fixtures
            </button>
          }
          @if (showsTable()) {
            <button type="button" (click)="goTab('standings', $event)">
              <ion-icon name="podium-outline" aria-hidden="true" />Table
            </button>
          }
          @if (showsCup()) {
            <button type="button" (click)="goTab('cup', $event)">
              <ion-icon name="trophy-outline" aria-hidden="true" />Cup
            </button>
          }
          <button type="button" (click)="goTab('feed', $event)">
            <ion-icon name="chatbubble-outline" aria-hidden="true" />Feed
          </button>
        </nav>
      }
      </div>
      @if (expandable()) {
        <button type="button" class="comp-toggle" [class.has-menu]="showMenu()" [attr.aria-expanded]="expanded()"
          [attr.aria-controls]="detailsId" (click)="toggleExpanded()">
          {{ expanded() ? 'Show less' : 'Show more' }}
          <ion-icon name="chevron-up-outline" [class.down]="!expanded()" aria-hidden="true" />
        </button>
        @if (showMenu()) {
          <button type="button" class="comp-social-menu" aria-label="Competition actions"
            (click)="onMenu($event)">
            <ion-icon name="ellipsis-horizontal" aria-hidden="true" />
          </button>
        }
      }
    </article>
      } @else {
    <div
      class="card"
      [class.has-banner]="!!competition().banner_url"
      [attr.data-size]="size()"
      [attr.data-promo]="promo()?.kind || null"
      [attr.data-shortcuts]="shortcuts() ? '' : null"
    >
      @if (competition().banner_url; as banner) {
        <img class="banner-bg" [src]="banner" alt="" loading="lazy" decoding="async" />
      }
      <button type="button" class="card-main" (click)="open.emit()">
        <div class="crest" [style.background]="crestColour()">
          @if (competition().logo_url) {
            <img [src]="competition().logo_url" alt="" />
          } @else {
            <span>{{ initials() }}</span>
          }
        </div>

        <div class="body">
          <div class="title-row">
            <h2>{{ competition().name }}</h2>
            @if (competition().is_private) {
              <ion-icon name="lock-closed-outline" aria-label="Private" />
            }
            @if (liveMatches().length) {
              <span class="live-pill" aria-label="Live matches">Live</span>
            }
          </div>

          <div class="meta">
            @if (sportLabel()) {
              <span>{{ sportLabel() }}</span>
            }
            <span>{{ competition().participant_count }} entrants</span>
            <span>{{ formatLabel() }}</span>
          </div>

          <div class="tags">
            <ion-badge [color]="statusColour()">{{ competition().status | titlecase }}</ion-badge>
            @if (competition().is_demo) {
              <ion-badge color="medium">Demo · 1 hour</ion-badge>
            }
            @if (competition().show_on_landing) {
              <ion-badge color="warning">On landing page</ion-badge>
            }
            @if (competition().open_to_scouts) {
              <ion-badge color="tertiary">Open to scouts</ion-badge>
            }
            @if (competition().my_role && competition().my_role !== 'viewer') {
              <ion-badge color="light">{{ competition().my_role | titlecase }}</ion-badge>
            }
          </div>
        </div>

        @if (showFollow() && canFollow()) {
          <ion-button
            class="follow"
            size="small"
            fill="outline"
            type="button"
            [disabled]="followBusy()"
            (click)="onFollow($event)"
          >
            Follow
          </ion-button>
        } @else if (showFollow() && isFollowing()) {
          <ion-button
            class="follow following"
            size="small"
            fill="solid"
            type="button"
            [disabled]="followBusy()"
            (click)="onUnfollow($event)"
          >
            Following
          </ion-button>
        } @else if (!showMenu()) {
          <ion-icon name="chevron-forward-outline" class="chevron" aria-hidden="true" />
        }
      </button>

      @if (shortcuts()) {
        <nav class="shortcuts" aria-label="Open a section">
          @if (showsFixtures()) {
            <button type="button" (click)="goTab('fixtures', $event)">Fixtures</button>
          }
          @if (showsTable()) {
            <button type="button" (click)="goTab('standings', $event)">Table</button>
          }
          @if (showsCup()) {
            <button type="button" (click)="goTab('cup', $event)">Cup</button>
          }
          <button type="button" (click)="goTab('feed', $event)">Feed</button>
        </nav>
      }

      @if (shortcuts() && liveMatches().length) {
        <div class="live-row" role="region" aria-label="Live matches">
          @for (match of liveMatches(); track match.id) {
            <button type="button" class="live-game" (click)="goLive(match, $event)">
              <span class="live-pill">Live</span>
              @if (match.sides.length >= 2) {
                <span class="teams">
                  <span>{{ sideName(match, 0) }}</span>
                  <strong>{{ sideScore(match, 0) }}–{{ sideScore(match, 1) }}</strong>
                  <span>{{ sideName(match, 1) }}</span>
                </span>
              } @else {
                <span class="teams">{{ match.label || 'Match' }}</span>
              }
              <ion-icon name="chevron-forward-outline" aria-hidden="true" />
            </button>
          }
        </div>
      }

      @if (promo(); as ad) {
        <button type="button" class="promo" [attr.data-kind]="ad.kind" (click)="onPromo($event)">
          <span>{{ ad.eyebrow }}</span>
          <strong>{{ ad.title }}</strong>
        </button>
      }

      @if (showMenu()) {
        <ion-button
          fill="clear"
          size="small"
          type="button"
          (click)="onMenu($event)"
        >
          <ion-icon slot="icon-only" name="ellipsis-horizontal" aria-label="Competition actions" />
        </ion-button>
      }
    </div>
      }
  `,
  styles: [
    `
      :host {
        display: block;
        animation: fm-rise 0.5s var(--fm-ease-out) backwards;
        animation-delay: calc(min(var(--i, 0), 10) * 60ms);
      }

      .card {
        position: relative;
        isolation: isolate;
        overflow: hidden;
        display: flex;
        flex-wrap: wrap;
        transition:
          transform 0.25s var(--fm-ease-out),
          box-shadow 0.25s var(--fm-ease-out);
        align-items: center;
        gap: 8px;
        width: calc(100% - 32px);
        margin: 12px 16px;
        padding: 0;
        background: var(--ion-card-background, #fff);
        border-radius: var(--fm-radius);
        box-shadow: var(--fm-shadow);
      }

      .banner-bg {
        position: absolute;
        inset: 0;
        z-index: -2;
        width: 100%;
        height: 100%;
        object-fit: cover;
        transition: transform 0.6s ease;
      }

      .card.has-banner::after {
        content: '';
        position: absolute;
        inset: 0;
        z-index: -1;
        background: linear-gradient(
          105deg,
          rgb(4 10 22 / 88%) 0%,
          rgb(4 10 22 / 62%) 48%,
          rgb(4 10 22 / 38%) 100%
        );
        pointer-events: none;
      }

      .card.has-banner {
        color: #fff;
        background: #0b1220;
        min-height: 132px;
      }

      .card.has-banner .title-row h2,
      .card.has-banner .meta,
      .card.has-banner .chevron {
        color: #fff;
      }

      .card.has-banner .meta {
        color: rgb(255 255 255 / 82%);
      }

      .card.has-banner .title-row ion-icon {
        color: rgb(255 255 255 / 78%);
      }

      .card.has-banner .crest {
        box-shadow: 0 0 0 2px rgb(255 255 255 / 35%);
      }

      .card.has-banner .shortcuts button {
        border-color: rgb(255 255 255 / 28%);
        background: rgb(255 255 255 / 14%);
        color: #fff;
      }

      .card.has-banner .live-game {
        background: rgb(255 255 255 / 12%);
        border-color: rgb(255 255 255 / 28%);
        color: #fff;
      }

      .card.has-banner .live-game ion-icon {
        color: rgb(255 255 255 / 75%);
      }

      .card.has-banner .promo {
        background: rgb(255 255 255 / 14%);
        color: #fff;
      }

      .card.has-banner .promo span {
        color: rgb(255 255 255 / 72%);
      }

      .card-main {
        position: relative;
        z-index: 1;
        display: flex;
        align-items: center;
        gap: 14px;
        flex: 1 1 auto;
        min-width: 0;
        padding: 14px;
        text-align: left;
        background: transparent;
        border: none;
        cursor: pointer;
        transition: transform 120ms ease;
      }

      .card:active {
        transform: scale(0.985);
      }

      @media (hover: hover) {
        .card:hover {
          transform: translateY(-2px);
          box-shadow: 0 12px 28px rgba(0, 0, 0, 0.12);
        }

        .card:hover .chevron {
          transform: translateX(3px);
        }

        .card.has-banner:hover .banner-bg {
          transform: scale(1.04);
        }
      }

      .card[data-promo='corporate'] {
        box-shadow:
          var(--fm-shadow),
          inset 3px 0 0 #0f766e;
      }

      .card[data-promo='government'] {
        box-shadow:
          var(--fm-shadow),
          inset 3px 0 0 #1e3a5f;
      }

      .card[data-promo='competition'],
      .card[data-promo='featured'] {
        box-shadow:
          var(--fm-shadow),
          inset 3px 0 0 #ea580c;
      }

      .card[data-size='large'] {
        width: calc(100% - 24px);
        margin: 16px 12px;
      }

      .card[data-size='large'] .card-main {
        padding: 20px 16px;
        gap: 16px;
      }

      .card[data-size='large'] .crest {
        width: 72px;
        height: 72px;
        border-radius: 18px;
        font-size: 1.25rem;
      }

      .card[data-size='large'] .title-row h2 {
        font-size: 1.22rem;
      }

      .card[data-size='large'] .meta {
        font-size: 0.88rem;
        margin-top: 6px;
      }

      .crest {
        flex: 0 0 auto;
        width: 48px;
        height: 48px;
        border-radius: 12px;
        display: grid;
        place-items: center;
        color: #fff;
        font-weight: 700;
        font-size: 1rem;
        overflow: hidden;

        img {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }
      }

      .body {
        flex: 1 1 auto;
        min-width: 0;
      }

      .title-row {
        display: flex;
        align-items: center;
        gap: 6px;

        h2 {
          margin: 0;
          font-size: 1rem;
          font-weight: 650;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          color: var(--ion-text-color);
        }

        ion-icon {
          font-size: 0.85rem;
          color: var(--ion-color-medium);
        }
      }

      .meta {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 10px;
        margin-top: 3px;
        font-size: 0.8rem;
        color: var(--ion-color-medium);

        span:not(:last-child)::after {
          content: '·';
          margin-left: 10px;
        }
      }

      .tags {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 8px;

        ion-badge {
          font-size: 0.65rem;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }
      }

      ion-button {
        flex: 0 0 auto;
        margin: 0 8px 0 0;
      }

      .chevron {
        flex: 0 0 auto;
        color: var(--ion-color-medium);
        font-size: 1.1rem;
        transition: transform 0.25s var(--fm-ease-out);
      }

      .shortcuts {
        position: relative;
        z-index: 1;
        flex: 1 1 100%;
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: -2px 14px 12px;
      }

      .shortcuts button {
        min-height: 30px;
        padding: 0 11px;
        border: 1px solid var(--ion-color-step-150, #e3e6eb);
        border-radius: 999px;
        background: var(--ion-background-color, #fff);
        color: var(--ion-text-color);
        font: inherit;
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
      }

      .live-row {
        position: relative;
        z-index: 1;
        flex: 1 1 100%;
        display: grid;
        gap: 6px;
        margin: -4px 14px 12px;
      }

      .live-game {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        padding: 8px 10px;
        border: 1px solid rgba(var(--ion-color-danger-rgb), 0.35);
        border-radius: 12px;
        background: rgba(var(--ion-color-danger-rgb), 0.08);
        color: var(--ion-text-color);
        font: inherit;
        text-align: left;
        cursor: pointer;
      }

      .live-game .teams {
        flex: 1 1 auto;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        font-size: 0.86rem;
      }

      .live-game .teams span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 8.5em;
      }

      .live-game strong {
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .live-game ion-icon {
        flex: 0 0 auto;
        color: var(--ion-color-medium);
      }

      .live-pill {
        flex: 0 0 auto;
        padding: 2px 7px;
        border-radius: 999px;
        background: var(--ion-color-danger);
        color: #fff;
        font-size: 0.62rem;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
      }

      .promo {
        position: relative;
        z-index: 1;
        flex: 1 1 100%;
        display: flex;
        align-items: baseline;
        gap: 8px;
        margin: -4px 14px 12px;
        padding: 8px 10px;
        border: 0;
        border-radius: 10px;
        background: var(--fm-chip-bg);
        color: var(--fm-ink);
        font: inherit;
        text-align: left;
        cursor: pointer;
      }

      .promo span {
        font-size: 0.66rem;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--ion-color-medium);
      }

      .promo strong {
        font-size: 0.8rem;
        font-weight: 650;
      }

      .promo[data-kind='corporate'] {
        background: #ccfbf1;
        color: var(--fm-on-light);
      }

      .promo[data-kind='government'] {
        background: #1e3a5f;
        color: var(--fm-on-fill);
      }

      .promo[data-kind='government'] span {
        color: #94a3b8;
      }

      .promo[data-kind='competition'],
      .promo[data-kind='featured'] {
        background: #ffedd5;
        color: var(--fm-on-light);
      }

      .follow {
        flex-shrink: 0;
        margin: 0 10px 0 0;
        --padding-start: 12px;
        --padding-end: 12px;
        font-weight: 700;
        text-transform: none;
      }

      .card.has-banner .follow:not(.following) {
        --border-color: rgb(255 255 255 / 55%);
        --color: #fff;
        --background: transparent;
        --background-activated: rgb(255 255 255 / 14%);
      }

      .card.has-banner .follow.following {
        --background: #fff;
        --color: #0b1220;
        --border-color: #fff;
      }

      .comp-card {
        --comp-a: #073f3b;
        --comp-b: #0f766e;
        --comp-accent: #a7f3d0;
        --comp-bg: var(--ion-card-background, #fff);
        --comp-ink: var(--fm-ink, #0f172a);
        --comp-muted: #64748b;
        --comp-line: var(--fm-line, #e2e8f0);
        --comp-soft: #f5f7f7;
        --comp-primary: #0f766e;
        position: relative;
        box-sizing: border-box;
        width: 100%;
        overflow: hidden;
        border: 1px solid var(--comp-line);
        border-radius: 22px;
        background: var(--comp-bg);
        color: var(--comp-ink);
        box-shadow: 0 2px 4px rgb(15 23 42 / 4%), 0 12px 30px rgb(15 23 42 / 8%);
        transition: transform 0.2s ease, box-shadow 0.2s ease;
      }

      .comp-card[data-theme='rugby'] {
        --comp-a: #102a43;
        --comp-b: #1d4e89;
        --comp-accent: #fde68a;
        --comp-primary: #1d4e89;
      }
      .comp-card[data-theme='basketball'] {
        --comp-a: #431407;
        --comp-b: #c2410c;
        --comp-accent: #fed7aa;
        --comp-primary: #c2410c;
      }
      .comp-card[data-theme='work'] {
        --comp-a: #1e1b4b;
        --comp-b: #4338ca;
        --comp-accent: #c7d2fe;
        --comp-primary: #4338ca;
      }
      .comp-card[data-theme='other'] {
        --comp-a: #172554;
        --comp-b: #0369a1;
        --comp-accent: #bae6fd;
        --comp-primary: #0369a1;
      }

      .comp-card button {
        font-family: inherit;
        cursor: pointer;
      }

      .comp-card button:focus-visible {
        outline: 3px solid var(--comp-primary);
        outline-offset: -3px;
      }

      .comp-card .comp-cover {
        position: relative;
        isolation: isolate;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 28px;
        width: 100%;
        min-height: 190px;
        padding: 18px 22px 22px;
        overflow: hidden;
        border: 0;
        text-align: left;
        color: #fff;
        background:
          radial-gradient(circle at 85% 15%, rgb(255 255 255 / 16%), transparent 38%),
          repeating-linear-gradient(115deg, rgb(255 255 255 / 3%) 0 28px, transparent 28px 56px),
          linear-gradient(120deg, var(--comp-a), var(--comp-b));
      }

      .comp-banner {
        position: absolute;
        inset: 0;
        z-index: -3;
        width: 100%;
        height: 100%;
        object-fit: cover;
        transition: transform 0.4s ease;
      }

      .comp-banner + .comp-shade {
        position: absolute;
        inset: 0;
        z-index: -2;
        background: linear-gradient(90deg, rgb(4 15 25 / 92%), rgb(4 15 25 / 78%) 60%, rgb(4 15 25 / 55%));
      }

      .comp-pitch {
        position: absolute;
        z-index: -1;
        top: -30%;
        right: -8%;
        width: 48%;
        height: 160%;
        border: 1px solid rgb(255 255 255 / 18%);
        border-radius: 50%;
        transform: rotate(-25deg);
        pointer-events: none;
      }
      .comp-pitch::before,
      .comp-pitch::after {
        content: '';
        position: absolute;
        inset: 18%;
        border: 1px solid rgb(255 255 255 / 14%);
        border-radius: 50%;
      }
      .comp-pitch::after {
        inset: 36%;
      }

      .comp-watermark {
        position: absolute;
        z-index: -1;
        right: 30px;
        bottom: -12px;
        font-size: 142px;
        color: var(--comp-accent);
        opacity: 0.25;
        transform: rotate(-15deg);
        pointer-events: none;
      }

      .comp-cover-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        width: 100%;
      }

      .comp-sport,
      .comp-status {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 10px;
        border: 1px solid rgb(255 255 255 / 20%);
        border-radius: 999px;
        background: rgb(5 15 25 / 28%);
        color: #fff;
        font-size: 12px;
        font-weight: 650;
        line-height: 16px;
        backdrop-filter: blur(8px);
      }

      .comp-sport {
        text-transform: uppercase;
        letter-spacing: 0.06em;
        font-size: 11px;
      }
      .comp-sport ion-icon {
        font-size: 15px;
        color: var(--comp-accent);
      }
      .comp-status i {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #cbd5e1;
      }
      .comp-status[data-status='active'] i {
        background: #4ade80;
        box-shadow: 0 0 0 3px rgb(74 222 128 / 20%);
      }
      .comp-status[data-status='draft'] i {
        background: #fcd34d;
      }
      .comp-status.live {
        background: #dc2626;
        border-color: transparent;
      }
      .comp-status.live i {
        background: #fff;
      }

      .comp-identity {
        display: flex;
        align-items: center;
        gap: 14px;
        width: 100%;
        min-width: 0;
      }

      .comp-crest {
        display: grid;
        place-items: center;
        flex: 0 0 58px;
        width: 58px;
        height: 58px;
        overflow: hidden;
        border: 1px solid rgb(255 255 255 / 45%);
        border-radius: 18px 18px 18px 6px;
        background: rgb(255 255 255 / 14%);
        box-shadow: 0 8px 20px rgb(0 0 0 / 15%);
        backdrop-filter: blur(10px);
        color: #fff;
        font-size: 20px;
        font-weight: 800;
        letter-spacing: -0.03em;
      }
      .comp-crest img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }

      .comp-heading {
        display: grid;
        gap: 5px;
        min-width: 0;
      }
      .comp-kicker {
        display: flex;
        align-items: center;
        gap: 5px;
        color: rgb(255 255 255 / 85%);
        font-size: 12px;
        font-weight: 500;
      }
      .comp-title {
        color: #fff;
        font-size: clamp(23px, 3vw, 30px);
        font-weight: 800;
        line-height: 1.12;
        letter-spacing: -0.035em;
        overflow-wrap: anywhere;
      }

      .comp-content {
        padding: 16px 18px 0;
      }
      .comp-description {
        margin: 0 0 14px;
        color: var(--comp-muted);
        font-size: 14px;
        line-height: 1.55;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        overflow: hidden;
      }

      .comp-stats {
        display: grid;
        grid-template-columns: 0.65fr 1fr 1.15fr;
        padding: 13px 0;
        border-radius: 14px;
        background: var(--comp-soft);
      }
      .comp-stat {
        display: flex;
        flex-direction: column;
        gap: 5px;
        min-width: 0;
        padding: 0 14px;
      }
      .comp-stat + .comp-stat {
        border-left: 1px solid var(--comp-line);
      }
      .comp-stat-label {
        display: flex;
        align-items: center;
        gap: 5px;
        color: var(--comp-muted);
        font-size: 11px;
        font-weight: 650;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .comp-stat-label ion-icon {
        font-size: 14px;
        color: var(--comp-primary);
      }
      .comp-stat strong {
        font-size: 22px;
        line-height: 1.2;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
        overflow-wrap: anywhere;
      }
      .comp-stat .comp-format {
        font-size: 14px;
        font-weight: 700;
        line-height: 1.35;
      }
      .comp-stat .comp-date {
        display: grid;
        font-size: 13px;
        font-weight: 700;
        line-height: 1.35;
      }
      .comp-date-end {
        color: var(--comp-muted);
        font-size: 12px;
        font-weight: 500;
      }

      .comp-live {
        display: grid;
        gap: 8px;
        margin-top: 12px;
      }
      .comp-card .comp-match {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        padding: 12px;
        border: 0;
        border-radius: 12px;
        background: #0f172a;
        color: #fff;
      }
      .comp-match-live {
        flex: none;
        padding: 3px 7px;
        border-radius: 5px;
        background: #dc2626;
        font-size: 10px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.06em;
      }
      .comp-scoreboard {
        display: flex;
        align-items: center;
        gap: 10px;
        flex: 1;
        min-width: 0;
        font-size: 13px;
        font-weight: 600;
      }
      .comp-team {
        flex: 1;
        min-width: 0;
        text-align: right;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .comp-team.away {
        text-align: left;
      }
      .comp-scoreboard strong {
        flex: none;
        font-size: 18px;
        font-variant-numeric: tabular-nums;
      }

      .comp-details {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 10px;
        padding: 14px 0;
      }
      .comp-tags {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .comp-tags span {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px 8px;
        border: 1px solid var(--comp-line);
        border-radius: 8px;
        color: var(--comp-muted);
        font-size: 11px;
        font-weight: 650;
      }
      .comp-primary-actions {
        display: flex;
        gap: 8px;
        margin-left: auto;
      }
      .comp-card .comp-follow,
      .comp-card .comp-open {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 38px;
        padding: 0 14px;
        border-radius: 10px;
        font-size: 13px;
        font-weight: 700;
        white-space: nowrap;
      }
      .comp-card .comp-follow {
        border: 1px solid var(--comp-line);
        background: var(--comp-bg);
        color: var(--comp-ink);
      }
      .comp-card .comp-follow:hover {
        background: var(--comp-soft);
      }
      .comp-card .comp-follow:disabled {
        opacity: 0.6;
        cursor: default;
      }
      .comp-card .comp-open {
        border: 1px solid transparent;
        background: var(--comp-a);
        color: #fff;
      }
      .comp-card .comp-open:hover {
        background: var(--comp-b);
      }

      .comp-card .comp-promo {
        display: flex;
        align-items: center;
        gap: 7px;
        width: 100%;
        margin-bottom: 14px;
        padding: 8px 10px;
        border: 0;
        border-radius: 9px;
        background: var(--comp-soft);
        color: var(--comp-muted);
        text-align: left;
        font-size: 12px;
      }
      .comp-promo ion-icon {
        flex: none;
        font-size: 15px;
      }
      .comp-promo span {
        flex: none;
      }
      .comp-promo strong {
        flex: 1;
        min-width: 0;
        color: var(--comp-ink);
        font-weight: 600;
        overflow-wrap: anywhere;
      }

      .comp-actions {
        display: flex;
        border-top: 1px solid var(--comp-line);
        padding: 5px 10px;
      }
      .comp-card .comp-actions button {
        flex: 1 1 0;
        min-width: 0;
        min-height: 40px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 4px;
        border: 0;
        border-radius: 9px;
        background: transparent;
        color: var(--comp-muted);
        font-size: 13px;
        font-weight: 650;
      }
      .comp-actions ion-icon {
        font-size: 17px;
      }
      .comp-card .comp-actions button:hover {
        background: var(--comp-soft);
        color: var(--comp-primary);
      }

      @media (hover: hover) {
        .comp-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 8px rgb(15 23 42 / 5%), 0 18px 36px rgb(15 23 42 / 12%);
        }
        .comp-card:hover .comp-banner {
          transform: scale(1.03);
        }
      }

      @media (prefers-color-scheme: dark) {
        .comp-card {
          --comp-muted: #a8b3c5;
          --comp-soft: #1b2638;
        }
        .comp-card[data-theme] .comp-stat-label ion-icon,
        .comp-card[data-theme] .comp-actions button:hover {
          color: var(--comp-accent);
        }
        .comp-card .comp-open {
          background: var(--comp-b);
        }
      }

      @media (max-width: 599px) {
        .comp-card {
          border-radius: 16px;
        }
        .comp-card .comp-cover {
          min-height: 164px;
          gap: 22px;
          padding: 14px 16px 18px;
        }
        .comp-crest {
          flex-basis: 46px;
          width: 46px;
          height: 46px;
          border-radius: 14px 14px 14px 5px;
          font-size: 16px;
        }
        .comp-watermark {
          right: 8px;
          font-size: 104px;
        }
        .comp-content {
          padding: 12px 12px 0;
        }
        .comp-stats {
          grid-template-columns: 0.7fr 1fr 1.15fr;
          padding: 11px 0;
        }
        .comp-stat {
          padding: 0 8px;
        }
        .comp-stat-label {
          font-size: 10px;
          letter-spacing: 0.02em;
        }
        .comp-stat .comp-format {
          font-size: 12px;
        }
        .comp-stat .comp-date {
          font-size: 12px;
        }
        .comp-date-end {
          font-size: 11px;
        }
        .comp-primary-actions {
          width: 100%;
        }
        .comp-card .comp-follow {
          flex: 1;
        }
        .comp-card .comp-open {
          flex: 1.5;
        }
        .comp-promo span {
          flex: 0 1 auto;
        }
        .comp-card .comp-actions button {
          font-size: 12px;
          gap: 4px;
        }
      }


      .comp-content-wrap {
        display: contents;
      }
      .comp-content-wrap[hidden] {
        display: none;
      }

      .comp-card.comp-expandable {
        border-radius: 16px;
      }
      .comp-card.comp-expandable:not(.comp-expanded) {
        display: flex;
        flex-direction: column;
        min-height: 135px;
      }
      .comp-card.comp-expandable:not(.comp-expanded) .comp-cover {
        flex: 1;
        min-height: 0;
        gap: 8px;
        padding: 12px 14px;
      }
      .comp-card.comp-expandable:not(.comp-expanded) .comp-crest {
        flex-basis: 36px;
        width: 36px;
        height: 36px;
        border-radius: 11px 11px 11px 4px;
        font-size: 13px;
        box-shadow: none;
      }
      .comp-card.comp-expandable:not(.comp-expanded) .comp-identity {
        gap: 10px;
      }
      .comp-card.comp-expandable:not(.comp-expanded) .comp-kicker {
        display: none;
      }
      .comp-card.comp-expandable:not(.comp-expanded) .comp-title {
        font-size: 18px;
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        overflow: hidden;
      }
      .comp-card.comp-expandable:not(.comp-expanded) .comp-sport,
      .comp-card.comp-expandable:not(.comp-expanded) .comp-status {
        padding: 2px 7px;
        font-size: 10px;
        line-height: 15px;
      }
      .comp-card.comp-expandable .comp-watermark {
        right: 8px;
        font-size: 88px;
      }
      .comp-card.comp-expandable.comp-expanded .comp-cover {
        min-height: 0;
        gap: 14px;
        padding: 16px;
      }
      .comp-card.comp-expandable .comp-title {
        font-size: 20px;
      }
      .comp-card.comp-expandable:not(.comp-expanded) .comp-title {
        font-size: 18px;
      }
      .comp-card.comp-expandable .comp-content {
        padding: 12px 12px 0;
      }
      .comp-card.comp-expandable .comp-stats {
        grid-template-columns: minmax(0, 0.7fr) minmax(0, 1fr) minmax(0, 1.15fr);
        padding: 10px 0;
      }
      .comp-card.comp-expandable .comp-stat {
        padding: 0 7px;
      }
      .comp-card.comp-expandable .comp-stat-label {
        flex-wrap: wrap;
        gap: 3px;
        font-size: 10px;
        letter-spacing: 0;
      }
      .comp-card.comp-expandable .comp-stat-label ion-icon {
        display: none;
      }
      .comp-card.comp-expandable .comp-stat .comp-format,
      .comp-card.comp-expandable .comp-stat .comp-date {
        font-size: 12px;
      }
      .comp-card.comp-expandable .comp-primary-actions {
        width: 100%;
      }
      .comp-card.comp-expandable .comp-open {
        flex: 1;
        white-space: normal;
        padding: 6px 10px;
      }
      .comp-card.comp-expandable .comp-open:disabled {
        opacity: 0.6;
        cursor: wait;
      }
      .comp-card .comp-toggle {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        width: 100%;
        min-height: 36px;
        padding: 6px 12px;
        border: 0;
        border-top: 1px solid var(--comp-line);
        background: var(--comp-bg);
        color: var(--comp-primary);
        font-size: 12px;
        font-weight: 700;
      }
      .comp-card .comp-toggle:hover {
        background: var(--comp-soft);
      }
      .comp-card .comp-toggle.has-menu {
        padding-right: 44px;
        padding-left: 44px;
      }
      .comp-card .comp-social-menu {
        position: absolute;
        right: 4px;
        bottom: 1px;
        z-index: 2;
        display: grid;
        place-items: center;
        width: 36px;
        height: 35px;
        margin: 0;
        padding: 0;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--comp-muted);
        font-size: 20px;
      }
      .comp-card .comp-social-menu:hover {
        background: var(--comp-soft);
        color: var(--comp-ink);
      }
      .comp-toggle ion-icon.down {
        transform: rotate(180deg);
      }
      @media (prefers-color-scheme: dark) {
        .comp-card.comp-expandable .comp-toggle {
          color: var(--comp-accent);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .comp-card,
        .comp-banner {
          transition: none;
        }
      }
    `,
  ],
})
export class CompetitionCardComponent {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);

  readonly competition = input.required<Competition>();
  readonly social = input(false, { transform: booleanAttribute });
  /** Landing page: start compact and reveal the full Discover-style card on demand. */
  readonly expandable = input(false, { transform: booleanAttribute });
  readonly demoCard = input(false, { transform: booleanAttribute });
  readonly actionLabel = input('');
  readonly actionBusy = input(false);
  readonly actionDisabled = input(false);
  readonly expanded = signal(false);
  readonly detailsId = `fm-competition-details-${++nextCardId}`;

  toggleExpanded(): void {
    this.expanded.update((value) => !value);
  }
  readonly size = input<'default' | 'large'>('default');
  /** My leagues: Share, Settings, and Delete live in this menu, not on the card face. */
  readonly showMenu = input(false);
  /** Discover: jump straight into fixtures, table, cup, feed, or a live match. */
  readonly shortcuts = input(false, { transform: booleanAttribute });
  /** Discover: follow a public competition for feed updates. */
  readonly showFollow = input(false, { transform: booleanAttribute });
  readonly promo = input<CompetitionCardPromo | null>(null);
  readonly open = output<void>();
  readonly promoClick = output<void>();
  readonly menuClick = output<void>();
  /** Parent lists can patch `my_role` without a full reload. */
  readonly roleChange = output<{ id: string; my_role: Role | null }>();

  readonly followBusy = signal(false);

  constructor() {
    addIcons({ arrowForwardOutline });
  }

  liveMatches(): LiveMatchSummary[] {
    return this.competition().live_matches ?? [];
  }

  showsFixtures(): boolean {
    return this.competition().scoring_basis !== 'criteria';
  }

  showsTable(): boolean {
    return this.competition().format !== 'knockout';
  }

  showsCup(): boolean {
    return competitionShowsCup(this.competition());
  }

  goTab(tab: CompetitionCardTab, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    const commands = competitionTabCommands(this.competition().id, tab);
    void this.router.navigate(commands);
  }

  goLive(match: LiveMatchSummary, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    void this.router.navigate([
      '/tabs/competitions',
      this.competition().id,
      'fixtures',
      match.id,
    ]);
  }

  sideName(match: LiveMatchSummary, index: number): string {
    const side = [...match.sides].sort((a, b) => a.position - b.position)[index];
    return side?.short_name || side?.name || 'TBC';
  }

  sideScore(match: LiveMatchSummary, index: number): string {
    const side = [...match.sides].sort((a, b) => a.position - b.position)[index];
    const value = Number(side?.score ?? 0);
    return Number.isFinite(value) ? String(value) : String(side?.score ?? '0');
  }

  onPromo(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.promoClick.emit();
  }

  onMenu(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.menuClick.emit();
  }

  canFollow(): boolean {
    const competition = this.competition();
    return !competition.is_private && !competition.my_role;
  }

  isFollowing(): boolean {
    return this.competition().my_role === 'viewer';
  }

  onFollow(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.followBusy() || !this.canFollow()) return;
    if (!this.auth.isAuthenticated()) {
      void this.router.navigate(['/login'], {
        queryParams: { next: this.router.url },
      });
      return;
    }
    const id = this.competition().id;
    this.followBusy.set(true);
    this.api.followCompetition(id).subscribe({
      next: async () => {
        this.followBusy.set(false);
        this.roleChange.emit({ id, my_role: 'viewer' });
        const toast = await this.toasts.create({
          message: 'Following for updates.',
          duration: 1800,
          color: 'success',
        });
        await toast.present();
      },
      error: async (err: unknown) => {
        this.followBusy.set(false);
        const toast = await this.toasts.create({
          message: extractErrorMessage(err, 'Could not follow this competition.'),
          duration: 2400,
          color: 'danger',
        });
        await toast.present();
      },
    });
  }

  onUnfollow(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.followBusy() || !this.isFollowing()) return;
    const id = this.competition().id;
    this.followBusy.set(true);
    this.api.unfollowCompetition(id).subscribe({
      next: async () => {
        this.followBusy.set(false);
        this.roleChange.emit({ id, my_role: null });
        const toast = await this.toasts.create({
          message: 'Unfollowed.',
          duration: 1600,
          color: 'medium',
        });
        await toast.present();
      },
      error: async (err: unknown) => {
        this.followBusy.set(false);
        const toast = await this.toasts.create({
          message: extractErrorMessage(err, 'Could not unfollow this competition.'),
          duration: 2400,
          color: 'danger',
        });
        await toast.present();
      },
    });
  }

  competitionTheme(): string {
    const sport = (this.competition().sport || '').toLowerCase();
    if (/rugby/.test(sport)) return 'rugby';
    if (/soccer|football/.test(sport)) return 'football';
    if (/basketball/.test(sport)) return 'basketball';
    if (/work|kpi|business/.test(sport)) return 'work';
    return 'other';
  }

  competitionIcon(): string {
    const sport = (this.competition().sport || '').toLowerCase();
    if (/rugby|american football/.test(sport)) return 'american-football-outline';
    if (/soccer|football/.test(sport)) return 'football-outline';
    if (/basketball/.test(sport)) return 'basketball-outline';
    if (/tennis/.test(sport)) return 'tennisball-outline';
    if (/golf/.test(sport)) return 'golf-outline';
    if (/baseball/.test(sport)) return 'baseball-outline';
    if (/work|kpi|business/.test(sport)) return 'stats-chart-outline';
    return 'trophy-outline';
  }

  competitionStatusLabel(): string {
    switch (this.competition().status) {
      case 'active': return 'In play';
      case 'completed': return 'Completed';
      case 'archived': return 'Archived';
      case 'draft': return 'Draft';
      default: return this.competition().status;
    }
  }

  competitionFormatLabel(): string {
    const label = this.formatLabel();
    if (label === 'league_knockout') return 'League + knockout';
    return label;
  }

  initials(): string {
    return this.competition()
      .name.split(/\s+/)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join('');
  }

  /** A stable colour per competition so cards stay recognisable between visits. */
  crestColour(): string {
    const name = this.competition().name;
    let hash = 0;
    for (let index = 0; index < name.length; index += 1) {
      hash = name.charCodeAt(index) + ((hash << 5) - hash);
    }
    const hue = Math.abs(hash) % 360;
    return `linear-gradient(135deg, hsl(${hue} 55% 42%), hsl(${(hue + 40) % 360} 60% 52%))`;
  }

  statusColour(): string {
    switch (this.competition().status) {
      case 'active':
        return 'success';
      case 'completed':
        return 'medium';
      case 'archived':
        return 'medium';
      default:
        return 'warning';
    }
  }

  /** Prefer the preset's family label over the raw sport slug (e.g. rugby, not soccer). */
  sportLabel(): string {
    const competition = this.competition();
    const settings = competition.settings_json ?? {};
    for (const key of ['family_label', 'variant_label'] as const) {
      const value = settings[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    const sport = (competition.sport || '').trim();
    if (!sport) return '';
    const mapped: Record<string, string> = {
      soccer: 'Football (Soccer)',
      football: 'Football (Soccer)',
      'rugby union': 'Rugby union',
      'rugby league': 'Rugby league',
      rugby: 'Rugby',
    };
    return mapped[sport.toLowerCase()] ?? sport;
  }

  formatLabel(): string {
    const competition = this.competition();
    const basis =
      competition.scoring_basis ??
      (competition.settings_json?.['scoring_basis'] as string | undefined) ??
      (competition.settings_json?.['table_mode'] === 'points' ? 'criteria' : undefined);
    if (basis === 'criteria') return 'Points accumulation';
    if (basis === 'results' && (competition.format === 'league' || competition.format === 'freeform')) {
      return 'Versus league';
    }
    const labels: Record<string, string> = {
      league: 'League',
      knockout: 'Knockout',
      group_knockout: 'Groups + knockout',
      ladder: 'Ladder',
      freeform: 'Freeform',
    };
    return labels[competition.format] ?? competition.format;
  }
}
