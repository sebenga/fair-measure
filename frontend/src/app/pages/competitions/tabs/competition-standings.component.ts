import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth.service';
import { debounceTime } from 'rxjs';
import {
  AlertController,
  IonButton,
  IonIcon,
  IonSelect,
  IonSelectOption,
  ToastController,
} from '@ionic/angular/standalone';

import { ApiService } from '../../../core/api.service';
import { extractErrorMessage } from '../../../core/error-message';
import type {
  CompetitionDetail,
  CriterionBreakdown,
  Fixture,
  PlayerStatsTable,
  StandingRow,
} from '../../../core/models';
import { formatPoints } from '../../../core/grammar';
import {
  accumulatesAsVoteCount,
  competitionMeasureGroups,
  isKpiBoard,
  isPointsTable,
  kpiGroupLabel,
  usesMeasureGroups,
  pointsMilestones,
  reachedMilestones,
  tableBonusEnabled,
  tableBonusOf,
  type KpiGroupShare,
  type KpiTimelineEntry,
  type ReachedMilestone,
} from '../../../core/models';
import { KnockoutTreeComponent } from './knockout-tree.component';
import { RealtimeService } from '../../../core/realtime.service';
import type { CombinationStatRow } from '../../../core/results.models';
import { ResultsService } from '../../../core/results.service';
import { currentSeason, seasonsOf } from '../../../core/seasons';
import { SeasonPickerComponent } from '../../../shared/season-picker.component';

@Component({
  selector: 'fm-competition-standings',
  standalone: true,
  imports: [
    DatePipe,
    RouterLink,
    IonIcon,
    IonButton,
    IonSelect,
    IonSelectOption,
    KnockoutTreeComponent,
    SeasonPickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (kpiPeriodBanner(); as period) {
      <p class="period-banner" role="status">{{ period }}</p>
    }
    @if (pointsTable() && scoringGuide().length) {
      <details class="scoring-guide fm-card" [attr.open]="scoringGuideOpen() ? '' : null">
        <summary (click)="toggleScoringGuide($event)">
          {{ voteCountTable() ? 'How votes are earned' : 'How points are earned' }}
          <span>{{ scoringGuideOpen() ? 'Hide' : 'Show' }}</span>
        </summary>
        @if (scoringGuideOpen()) {
          <ul>
            @for (category of scoringGuide(); track category.id) {
              <li>
                <strong>
                  @if (voteCountTable()) {
                    {{ category.name }}: 1 vote each
                  } @else {
                    {{ category.name }}: {{ formatPointsLabel(category.points) }}
                  }
                </strong>
                @if (category.description) {
                  <p>{{ category.description }}</p>
                }
              </li>
            }
          </ul>
          @if (milestones().length) {
            <p class="milestone-note">
              Milestones:
              @for (item of milestones(); track item.id; let last = $last) {
                {{ item.name }} every {{ item.interval }}@if (!last) { · }
              }
            </p>
          }
        }
      </details>
    } @else if (!pointsTable() && !seriesTable() && (leagueGuide() || bonusGuide())) {
      <section class="scoring-guide fm-card">
        <h3>How points work</h3>
        <p>
          Match score is goals, tries and other scoring actions in the game. League points
          are what the table uses
          @if (leagueGuide(); as league) {
            ({{ league }})
          }
          .
          @if (bonusGuide(); as bonus) {
            Bonus: {{ bonus }}.
          }
        </p>
      </section>
    }

    @if (seasons().length > 1) {
      <fm-season-picker [seasons]="seasons()" [selected]="stageId()" [allowAll]="true" (choose)="selectStage($event)" />
      @if (shownSeason(); as season) {
        @if (season.champion) {
          <p class="champions">
            <span aria-hidden="true">🏆</span>
            <span>
              <strong>{{ season.name }} champions: {{ season.champion }}</strong>
              @if (season.starts_on && season.ends_on) {
                <small>
                  {{ season.starts_on | date: 'd MMM y' }} – {{ season.ends_on | date: 'd MMM y' }} · final table
                </small>
              } @else {
                <small>Final table</small>
              }
            </span>
          </p>
        }
      } @else {
        <p class="season-note">Every season added together.</p>
      }
    } @else if (competition().format !== 'knockout' && competition().stages.length > 1) {
      <div class="stage-picker">
        <ion-select
          label="Stage"
          labelPlacement="stacked"
          interface="popover"
          [value]="stageId()"
          (ionChange)="selectStage($any($event).detail.value)"
        >
          <ion-select-option [value]="null">All stages</ion-select-option>
          @for (stage of competition().stages; track stage.id) {
            <ion-select-option [value]="stage.id">{{ stage.name }}</ion-select-option>
          }
        </ion-select>
      </div>
    }

    @if (competition().format === 'knockout') {
      <fm-knockout-tree [competitionId]="competition().id" (select)="openFixture($event)" />
    } @else if (loading()) {
      <div class="table-wrap fm-card" aria-busy="true" aria-label="Loading the table">
        @for (n of skeletonRows; track n) {
          <span class="fm-skeleton skeleton-row" [style.width.%]="100 - n * 6"></span>
        }
      </div>
    } @else if (error()) {
      <div class="fm-empty">
        <ion-icon name="alert-circle-outline" aria-hidden="true" />
        <h3>Table unavailable</h3>
        <p>{{ error() }}</p>
        <ion-button fill="clear" (click)="load()">Try again</ion-button>
      </div>
    } @else if (rows().length === 0) {
      <div class="fm-empty">
        <ion-icon name="podium-outline" aria-hidden="true" />
        <h3>No results yet</h3>
        <p>
          @if (pointsTable()) {
            The table fills in as scoring criteria are logged.
          } @else {
            The table fills in as fixtures are completed.
          }
        </p>
      </div>
    } @else {
      @if (teamAccessSummary(); as summary) {
        <p class="team-access-summary">{{ summary }}</p>
      }
      <div class="table-wrap fm-card">
        <table>
          <thead>
            <tr>
              <th class="pos">#</th>
              <th class="team fm-wrap">{{ pointsTable() ? 'Name' : seriesTable() ? 'Entrant' : 'Team' }}</th>
              <th>{{ pointsTable() ? 'E' : seriesTable() ? 'St' : 'P' }}</th>
              @if (seriesTable()) {
                <th>1st</th>
                <th>2nd</th>
                <th>3rd</th>
              } @else if (!pointsTable()) {
                <th>W</th>
                <th>D</th>
                <th>L</th>
                <th>F</th>
                <th>A</th>
                <th>+/-</th>
                @if (headStartTable()) {
                  <th title="Goal difference without handicap goals">Net</th>
                }
                @if (showsBonus()) {
                  <th title="Bonus points">B</th>
                }
              }
              <th class="pts">{{ voteCountTable() ? 'Votes' : 'Pts' }}</th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track row.participant.id) {
              <tr
                class="row-in"
                [style.--i]="$index"
                [class.promoted]="row.position <= advancesCount()"
                [class.expandable]="pointsTable()"
                [class.team-manageable]="canOpenTeam(row.participant.id)"
                [class.fm-flash]="!!changes()[row.participant.id]"
                [class.leader]="row.position === 1"
                (click)="onRowClick(row.participant.id)"
              >
                <td class="pos">
                  <span class="badge" [class]="'badge place-' + (row.position <= 3 && seasonStarted() ? row.position : 'n')">
                    {{ row.position }}
                  </span>
                  @if (changes()[row.participant.id]?.delta; as delta) {
                    <i class="move" [class.up]="delta > 0" [class.down]="delta < 0" aria-hidden="true">
                      {{ delta > 0 ? '▲' : '▼' }}
                    </i>
                  }
                </td>
                <td class="team fm-wrap">
                  <span class="name-row">
                    @if (canOpenTeam(row.participant.id)) {
                      <a
                        class="team-setup-link"
                        [routerLink]="['/tabs/competitions', competition().id, 'teams', row.participant.id]"
                        [attr.aria-label]="(canManageTeam(row.participant.id) ? 'Manage ' : 'Open ') + row.participant.name"
                        [title]="(canManageTeam(row.participant.id) ? 'Manage ' : 'Open ') + row.participant.name"
                        (click)="$event.stopPropagation()"
                      >
                        <span class="name">{{ row.participant.short_name || row.participant.name }}</span>
                      </a>
                    } @else {
                      <span class="name">{{ row.participant.short_name || row.participant.name }}</span>
                    }
                    @for (mark of reachedFor(row); track mark.id) {
                      <span
                        class="ms-badge"
                        [title]="mark.name + ' every ' + mark.interval + ' pts · latest ' + mark.latest"
                      >
                        {{ mark.name }}
                        @if (mark.count > 1) {
                          <em>×{{ mark.count }}</em>
                        }
                      </span>
                    }
                  </span>
                  @if (teamAccessLabel(row.participant.id); as access) {
                    <span class="team-access-badge" [title]="'You can manage ' + row.participant.name">
                      {{ access }} · Manage
                    </span>
                  }
                  @if (pointsTable()) {
                    <span class="form">{{
                      expanded() === row.participant.id
                        ? 'Hide'
                        : measureAnalysis()
                          ? 'Analysis'
                          : 'How'
                    }}</span>
                  } @else if (row.form.length) {
                    <span class="form">
                      @for (result of row.form; track $index) {
                        <i [class]="'dot ' + result.toLowerCase()" [title]="result">{{ result }}</i>
                      }
                    </span>
                  }
                </td>
                <td>{{ row.played }}</td>
                @if (seriesTable()) {
                  <td>{{ row.wins }}</td>
                  <td>{{ row.detail?.seconds ?? 0 }}</td>
                  <td>{{ row.detail?.thirds ?? 0 }}</td>
                } @else if (!pointsTable()) {
                  <td>{{ row.wins }}</td>
                  <td>{{ row.draws }}</td>
                  <td>{{ row.losses }}</td>
                  <td>{{ trim(row.score_for) }}</td>
                  <td>{{ trim(row.score_against) }}</td>
                  <td [class.negative]="isNegative(row.score_difference)">
                    {{ signed(row.score_difference) }}
                  </td>
                  @if (headStartTable()) {
                    <td [class.negative]="isNegative(netDifference(row))">{{ signed(netDifference(row)) }}</td>
                  }
                  @if (showsBonus()) {
                    <td>{{ trim(row.bonus_points) }}</td>
                  }
                }
                <td class="pts">
                  <span [class.fm-bump]="changes()[row.participant.id]?.points">{{ trim(row.points) }}</span>
                </td>
              </tr>
              @if (pointsTable() && expanded() === row.participant.id) {
                <tr class="breakdown" (click)="$event.stopPropagation()">
                  <td class="pos"></td>
                  <td class="detail" colspan="3">
                    @if (measureAnalysis()) {
                      <section class="kpi-analysis">
                        <header class="kpi-total">
                          <div>
                            <p class="eyebrow">
                              {{ kpiBoard() ? 'Development analysis' : 'Points analysis' }}
                            </p>
                            <h3>{{ row.participant.name }}</h3>
                          </div>
                          <div class="total-chip">
                            <span>Total</span>
                            <strong>{{ formatPointsLabel(row.points) }}</strong>
                          </div>
                        </header>

                        @if (groupShares(row.participant.id); as groups) {
                          @if (groups.length) {
                            <div class="kpi-groups">
                              <h4>Where points come from</h4>
                              <p class="insight">{{ developmentInsight(groups) }}</p>
                              <ul class="group-bars" aria-label="Points by measure group">
                                @for (group of groups; track group.key) {
                                  <li>
                                    <div class="bar-meta">
                                      <strong>{{ group.label }}</strong>
                                      <span>{{ formatPointsLabel(group.points) }} · {{ group.pct }}%</span>
                                    </div>
                                    <div class="bar-track" aria-hidden="true">
                                      <i [style.width.%]="group.pct"></i>
                                    </div>
                                  </li>
                                }
                              </ul>
                            </div>
                          }
                        }

                        @if (timelineFor(row.participant.id); as timeline) {
                          @if (timeline.length) {
                            <div class="kpi-timeline">
                              <h4>When and why</h4>
                              <ol>
                                @for (entry of timeline; track entry.id) {
                                  <li>
                                    @if (entry.at) {
                                      <time [attr.datetime]="entry.at">
                                        {{ entry.at | date: 'd MMM y, HH:mm' }}
                                      </time>
                                    } @else {
                                      <span class="muted">Score total</span>
                                    }
                                    <div>
                                      <strong>{{ entry.criterion }}</strong>
                                      @if (entry.groupLabel && entry.groupLabel !== 'Other') {
                                        <span class="muted"> · {{ entry.groupLabel }}</span>
                                      }
                                      <p>
                                        @if (entry.at || !isZero(entry.awarded)) {
                                          @if (isScrabbleBoard()) {
                                            {{ formatPointsLabel(entry.awarded) }}.
                                          } @else {
                                            {{ trim(entry.quantity) }} × {{ trim(entry.pointsEach) }}
                                            = {{ formatPointsLabel(entry.awarded) }}.
                                          }
                                        }
                                        {{ entry.note || 'No reason noted.' }}
                                        @if (entry.evidenceUrl) {
                                          <a [href]="entry.evidenceUrl" target="_blank" rel="noopener"
                                            >Evidence</a
                                          >
                                        }
                                      </p>
                                    </div>
                                    @if (canScore() && entry.id && entry.fixtureId) {
                                      <button
                                        type="button"
                                        class="entry-delete"
                                        [disabled]="deleting()"
                                        (click)="
                                          confirmDeleteTimelineEntry(row.participant.name, entry)
                                        "
                                        [attr.aria-label]="'Delete this ' + entry.criterion + ' entry'"
                                      >
                                        <ion-icon name="trash-outline" aria-hidden="true" />
                                      </button>
                                    }
                                  </li>
                                }
                              </ol>
                            </div>
                          } @else {
                            <p class="entry">No scoring logged yet for this person.</p>
                          }
                        }
                      </section>
                    } @else {
                      @if (reachedFor(row); as reached) {
                        @if (reached.length) {
                          <div class="criterion milestones">
                            <strong>Milestones</strong>
                            <span>{{ reached.length }} type{{ reached.length === 1 ? '' : 's' }}</span>
                            @for (mark of reached; track mark.id) {
                              <p class="entry">
                                <strong>{{ mark.name }}</strong>
                                — every {{ mark.interval }} pts · hit
                                {{ mark.marks.join(', ') }}
                                ({{ mark.count }}× · latest {{ mark.latest }})
                              </p>
                            }
                          </div>
                        }
                      }
                      @for (criterion of breakdownFor(row.participant.id); track criterion.id) {
                        <div class="criterion">
                          <strong>{{ criterion.name }}</strong>
                          <span>
                            {{ trim(criterion.total) }}
                            {{ voteCountTable() ? 'votes' : 'pts' }}
                          </span>
                          <p>
                            {{
                              criterion.description ||
                                (voteCountTable()
                                  ? 'No description for this vote criterion yet.'
                                  : 'No description for these points yet.')
                            }}
                          </p>
                          @for (entry of criterion.entries; track $index) {
                            <p class="entry">
                              @if (voteCountTable()) {
                                {{ trim(entry.quantity) }}
                                {{ isOne(entry.quantity) ? 'vote' : 'votes' }}
                                = {{ trim(entry.awarded) }}.
                              } @else {
                                {{ trim(entry.quantity) }} × {{ trim(criterion.points_each) }}
                                = {{ trim(entry.awarded) }}.
                              }
                              {{ entry.note || 'No note on how this was accumulated.' }}
                              @if (canScore() && entry.id) {
                                <button
                                  type="button"
                                  class="entry-delete"
                                  [disabled]="deleting()"
                                  (click)="
                                    $event.stopPropagation();
                                    confirmDeleteEntry(row.participant.name, criterion, entry)
                                  "
                                  [attr.aria-label]="'Delete this ' + criterion.name + ' entry'"
                                >
                                  <ion-icon name="trash-outline" aria-hidden="true" />
                                </button>
                              }
                            </p>
                          }
                        </div>
                      } @empty {
                        @if (!reachedFor(row).length) {
                          <p class="entry">No scoring criteria logged yet.</p>
                        }
                      }
                    }
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>

      @if (combinations()) {
        <section class="combo-stats">
          <div class="combo-tabs" role="tablist">
            @for (option of statOptions(); track option.key) {
              <button type="button" role="tab" [attr.aria-selected]="statsBy() === option.key" [class.on]="statsBy() === option.key" (click)="loadStats(option.key)">
                {{ option.label }}
              </button>
            }
          </div>
          <div class="table-wrap fm-card">
            <table>
              <thead>
                <tr>
                  <th class="team fm-wrap">{{ statLabel() }}</th>
                  <th>St</th>
                  <th>1st</th>
                  <th>2nd</th>
                  <th>3rd</th>
                  <th class="pts">Pts</th>
                  @if (showsPrize()) {
                    <th>Prize</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of stats(); track row.key) {
                  <tr>
                    <td class="team fm-wrap"><span class="name">{{ row.name }}</span></td>
                    <td>{{ row.starts }}</td>
                    <td>{{ row.wins }}</td>
                    <td>{{ row.seconds }}</td>
                    <td>{{ row.thirds }}</td>
                    <td class="pts">{{ trim(row.points) }}</td>
                    @if (showsPrize()) {
                      <td>{{ row.prize ?? '' }}</td>
                    }
                  </tr>
                } @empty {
                  <tr><td colspan="6" class="empty-cell">No confirmed results yet.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }

      @if (playerStats(); as table) {
        @if (table.rows.length) {
          <section class="combo-stats">
            <h3 class="fm-section-title">Players</h3>
            <div class="table-wrap fm-card">
              <table>
                <thead>
                  <tr>
                    <th class="team fm-wrap">Player</th>
                    @for (column of table.columns; track column.key) {
                      <th>{{ column.label }}</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (row of table.rows; track row.player_id) {
                    <tr>
                      <td class="team fm-wrap">
                        <span class="name">{{ row.name }}</span>
                        <span class="form">{{ row.team }}</span>
                      </td>
                      @for (column of table.columns; track column.key) {
                        <td>{{ row.values[column.key] }}</td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }
      }

      <p class="legend">
        @if (seriesTable()) {
          {{ seriesBlurb() }}
          Ties: {{ tiebreakerLabels() }}.
        } @else if (pointsTable()) {
          @if (voteCountTable()) {
            Tap a name to see each voting criterion and how votes were accumulated.
          } @else {
            Tap a name to see each scoring criterion, what the points mean, and how they were accumulated.
          }
          @if (milestones().length) {
            Milestone badges next to a name show which named goals they have reached.
          }
        } @else {
          @if (leagueGuide(); as league) {
            League: {{ league }}.
          }
          Tie-breakers in order: {{ tiebreakerLabels() }}.
          @if (bonusGuide(); as bonus) {
            Bonus: {{ bonus }}.
          }
        }
      </p>
    }

    @if (showsRounds()) {
      <fm-knockout-tree
        [competitionId]="competition().id"
        layout="rounds"
        (select)="openFixture($event)"
      />
    }
  `,
  styles: [
    `
      .period-banner {
        margin: 8px 16px 0;
        font-size: 0.85rem;
        color: var(--ion-color-medium-shade, #6b7280);
      }

      .scoring-guide {
        margin: 12px 16px;
        padding: 12px 16px;
        overflow-x: auto;
      }

      .scoring-guide summary {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        cursor: pointer;
        list-style: none;
        font-weight: 600;
        font-size: 0.95rem;
      }

      .scoring-guide summary::-webkit-details-marker {
        display: none;
      }

      .scoring-guide summary span {
        font-weight: 500;
        font-size: 0.8rem;
        color: var(--ion-color-primary, #3880ff);
      }

      .scoring-guide summary + ul {
        margin-top: 8px;
      }

      .scoring-guide ul {
        display: grid;
        grid-template-columns: repeat(5, minmax(140px, 1fr));
        gap: 10px 12px;
        margin: 0;
        padding: 0;
        list-style: none;
        min-width: min(100%, 720px);
      }

      .scoring-guide li {
        min-width: 0;
        margin: 0;
      }

      .scoring-guide li strong {
        display: block;
        font-size: 0.8rem;
        line-height: 1.3;
      }

      .scoring-guide p {
        margin: 4px 0 0;
        color: var(--ion-color-medium);
        font-size: 0.74rem;
        line-height: 1.35;
      }

      .scoring-guide .milestone-note {
        margin: 10px 0 0;
        font-weight: 600;
        color: var(--ion-color-primary);
      }

      .stage-picker {
        margin: 12px 16px 0;
      }

      .champions {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 10px 16px 0;
        padding: 10px 14px;
        border-radius: 14px;
        background: color-mix(in srgb, #f59e0b 14%, var(--fm-surface, #fff));
        font-size: 1.3rem;
      }

      .champions span:last-child {
        display: grid;
        gap: 1px;
        font-size: 0.86rem;
      }

      .champions small {
        color: var(--ion-color-medium);
        font-size: 0.74rem;
      }

      .season-note {
        margin: 8px 16px 0;
        color: var(--ion-color-medium);
        font-size: 0.8rem;
      }

      .centered {
        display: grid;
        place-items: center;
        padding: 64px 0;
      }

      .table-wrap {
        padding: 4px 0;
        overflow-x: auto;
      }

      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.82rem;
        font-variant-numeric: tabular-nums;
      }

      th {
        padding: 10px 6px;
        font-weight: 600;
        font-size: 0.7rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--ion-color-medium);
        text-align: center;
        border-bottom: 1px solid var(--ion-color-step-100, #eee);
      }

      td {
        padding: 11px 6px;
        text-align: center;
        border-bottom: 1px solid var(--ion-color-step-50, #f5f5f5);
      }

      tbody tr:last-child td {
        border-bottom: none;
      }

      .pos {
        width: 34px;
        color: var(--ion-color-medium);
      }

      .team {
        text-align: left;
        padding-left: 4px;
        min-width: 140px;

        .name {
          display: block;
          font-weight: 600;
          color: var(--ion-text-color);
        }
      }

      .form {
        display: inline-flex;
        gap: 3px;
        margin-top: 4px;

        .dot {
          width: 15px;
          height: 15px;
          border-radius: 50%;
          display: grid;
          place-items: center;
          font-size: 0.58rem;
          font-style: normal;
          font-weight: 700;
          color: #fff;
        }

        .dot.w {
          background: var(--ion-color-success);
        }
        .dot.d {
          background: var(--ion-color-medium);
        }
        .dot.l {
          background: var(--ion-color-danger);
        }
      }

      .pts {
        font-weight: 700;
        color: var(--ion-text-color);
      }

      .negative {
        color: var(--ion-color-danger);
      }

      .skeleton-row {
        height: 20px;
        margin: 14px 16px;
      }

      tr.row-in {
        animation: fm-slide-in 0.45s var(--fm-ease-out) both;
        animation-delay: calc(min(var(--i, 0), 14) * 45ms);
        transition: background-color 0.2s ease;
      }

      tr.expandable:hover,
      tr.expandable:active,
      tr.team-manageable:hover,
      tr.team-manageable:active {
        background: var(--ion-color-step-50, #f7f8fa);
      }

      tr.team-manageable:not(.expandable) {
        cursor: pointer;
      }

      .team-setup-link {
        display: inline-block;
        color: inherit;
        text-decoration: none;
        cursor: pointer;
        border-radius: 4px;
      }

      .team-setup-link .name,
      .team-setup-link:hover .name {
        text-decoration: none;
      }

      .team-access-summary {
        margin: 12px 16px 8px;
        padding: 10px 12px;
        border-radius: 10px;
        background: color-mix(in srgb, var(--ion-color-primary) 8%, var(--ion-background-color, #fff));
        color: var(--ion-text-color, #0f172a);
        font-size: 0.82rem;
        line-height: 1.4;
      }

      .team-access-badge {
        display: table;
        max-width: 100%;
        margin-top: 4px;
        padding: 2px 6px;
        border-radius: 6px;
        background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
        color: var(--ion-text-color, #0f172a);
        font-size: 0.68rem;
        font-weight: 600;
        line-height: 1.3;
        text-decoration: none;
      }

      .team-setup-link:focus-visible {
        outline: 2px solid var(--ion-color-primary);
        outline-offset: 2px;
      }

      .badge {
        display: inline-grid;
        place-items: center;
        min-width: 24px;
        height: 24px;
        border-radius: 50%;
        font-weight: 700;
        font-size: 0.75rem;
      }

      .badge.place-1 {
        background: linear-gradient(135deg, #fde68a, #f59e0b);
        color: #4a3200;
      }

      .badge.place-2 {
        background: linear-gradient(135deg, #f1f5f9, #94a3b8);
        color: #1e293b;
      }

      .badge.place-3 {
        background: linear-gradient(135deg, #fed7aa, #c2410c);
        color: #fff;
      }

      tr.leader .name {
        background: linear-gradient(90deg, var(--ion-color-primary), var(--ion-color-tertiary, #6a64f1));
        -webkit-background-clip: text;
        background-clip: text;
        color: transparent;
      }

      .move {
        display: block;
        font-style: normal;
        font-size: 0.55rem;
        line-height: 1;
        animation: fm-rise 0.4s var(--fm-ease-out) both;
      }

      .move.up {
        color: var(--ion-color-success);
      }

      .move.down {
        color: var(--ion-color-danger);
      }

      .promoted .pos {
        position: relative;
        font-weight: 700;
        color: var(--ion-color-success);
      }

      .legend {
        margin: 14px 20px 32px;
        font-size: 0.74rem;
        color: var(--ion-color-medium);
        line-height: 1.5;
      }

      tr.expandable {
        cursor: pointer;
      }

      tr.breakdown td {
        background: var(--ion-color-step-50, #f7f8fa);
        text-align: left;
      }

      tr.breakdown td.detail {
        padding: 8px 12px 12px 4px;
      }

      .name-row {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 6px;
      }

      .ms-badge {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        max-width: 9.5rem;
        padding: 1px 7px;
        border-radius: 999px;
        font-size: 0.68rem;
        font-weight: 700;
        line-height: 1.35;
        color: #0f766e;
        background: color-mix(in srgb, #14b8a6 16%, #fff);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;

        em {
          font-style: normal;
          opacity: 0.75;
        }
      }

      .criterion {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 2px 8px;
        padding: 8px 0;
        border-top: 1px solid var(--ion-color-step-100, #e6e9ee);
        font-size: 0.8rem;
      }

      .criterion.milestones {
        border-top: none;
        padding-top: 4px;

        strong {
          color: #0f766e;
        }
      }

      .combo-stats {
        margin-top: 18px;
      }

      .combo-tabs {
        display: flex;
        gap: 6px;
        margin: 0 16px 8px;

        button {
          min-height: 36px;
          padding: 6px 14px;
          border: 1.5px solid var(--ion-color-step-150, #dfe2e6);
          border-radius: 999px;
          background: var(--ion-background-color, #fff);
          color: var(--ion-text-color);
          font: inherit;
          font-size: 0.85rem;
          cursor: pointer;

          &.on {
            border-color: var(--ion-color-primary);
            background: color-mix(in srgb, var(--ion-color-primary) 12%, transparent);
            color: var(--ion-color-primary);
            font-weight: 700;
          }
        }
      }

      .empty-cell {
        color: var(--ion-color-medium);
        text-align: center;
      }

      .criterion p,
      .entry {
        grid-column: 1 / -1;
        margin: 0;
        color: var(--ion-color-medium);
        text-align: left;
      }

      .entry-delete {
        margin-left: 6px;
        padding: 2px 4px;
        border: none;
        background: transparent;
        color: var(--ion-color-danger);
        vertical-align: middle;
        cursor: pointer;
      }

      .kpi-analysis {
        display: grid;
        gap: 16px;
        padding: 4px 0 8px;
        text-align: left;
      }

      .kpi-total {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        justify-content: space-between;
        gap: 10px;
      }

      .kpi-total .eyebrow {
        margin: 0;
        font-size: 0.68rem;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--ion-color-medium);
      }

      .kpi-total h3 {
        margin: 2px 0 0;
        font-size: 1.05rem;
      }

      .total-chip {
        display: grid;
        gap: 2px;
        padding: 8px 12px;
        border-radius: 12px;
        background: color-mix(in srgb, var(--ion-color-primary) 12%, #fff);
        text-align: right;
      }

      .total-chip span {
        font-size: 0.68rem;
        color: var(--ion-color-medium);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }

      .total-chip strong {
        font-size: 1.1rem;
      }

      .kpi-groups h4,
      .kpi-timeline h4 {
        margin: 0 0 6px;
        font-size: 0.86rem;
      }

      .kpi-groups .insight {
        margin: 0 0 10px;
        color: var(--ion-color-medium);
        font-size: 0.8rem;
        line-height: 1.45;
      }

      .group-bars {
        margin: 0;
        padding: 0;
        list-style: none;
        display: grid;
        gap: 10px;
      }

      .group-bars .bar-meta {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 4px;
        font-size: 0.78rem;
      }

      .group-bars .bar-meta span {
        color: var(--ion-color-medium);
        white-space: nowrap;
      }

      .group-bars .bar-track {
        height: 8px;
        border-radius: 999px;
        background: var(--ion-color-step-100, #e8ebef);
        overflow: hidden;
      }

      .group-bars .bar-track i {
        display: block;
        height: 100%;
        border-radius: inherit;
        background: linear-gradient(
          90deg,
          var(--ion-color-primary),
          color-mix(in srgb, var(--ion-color-primary) 55%, #0f766e)
        );
        min-width: 2px;
      }

      .kpi-timeline ol {
        margin: 0;
        padding: 0;
        list-style: none;
        display: grid;
        gap: 0;
      }

      .kpi-timeline li {
        display: grid;
        grid-template-columns: minmax(7.5rem, auto) 1fr auto;
        gap: 8px 10px;
        align-items: start;
        padding: 10px 0;
        border-top: 1px solid var(--ion-color-step-100, #e6e9ee);
        font-size: 0.8rem;
      }

      .kpi-timeline time {
        color: var(--ion-color-medium);
        font-size: 0.72rem;
        white-space: nowrap;
      }

      .kpi-timeline .muted {
        color: var(--ion-color-medium);
        font-weight: 500;
      }

      .kpi-timeline p {
        margin: 2px 0 0;
        color: var(--ion-color-medium);
        line-height: 1.4;
      }

      @media (max-width: 520px) {
        .kpi-timeline li {
          grid-template-columns: 1fr auto;
        }

        .kpi-timeline time {
          grid-column: 1 / -1;
        }
      }
    `,
  ],
})
export class CompetitionStandingsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly results = inject(ResultsService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  readonly deleting = signal(false);

  canScore(): boolean {
    const role = this.competition().my_role;
    return role === 'owner' || role === 'admin' || role === 'scorer';
  }

  canManageTeam(participantId: string): boolean {
    if (!this.auth.isAuthenticated()) return false;
    const competition = this.competition();
    const team = (competition.participants ?? []).find((item) => item.id === participantId);
    if (!team || team.kind !== 'team') return false;
    if (competition.my_role === 'owner' || competition.my_role === 'admin') return true;
    const me = this.auth.user()?.id;
    if (!me) return false;
    return (team.admins ?? []).some((admin) => admin.id === me) || team.managed_by === me;
  }

  teamAccessLabel(participantId: string): string {
    if (!this.canManageTeam(participantId)) return '';
    const role = this.competition().my_role;
    if (role === 'owner') return 'Owner';
    if (role === 'admin') return 'Competition admin';
    return 'Team admin';
  }

  teamAccessSummary(): string {
    if (!this.auth.isAuthenticated()) return '';
    const competition = this.competition();
    const hasTeams = this.rows().some((row) => this.canOpenTeam(row.participant.id));
    if (!hasTeams) return '';
    if (competition.my_role === 'owner') {
      return 'You are the owner of this competition. You can manage every team and add players.';
    }
    if (competition.my_role === 'admin') {
      return 'You are a competition admin. You can manage every team and add players.';
    }
    if (this.rows().some((row) => this.canManageTeam(row.participant.id))) {
      return 'You are a team admin. You can manage the teams marked Team admin and add players to them.';
    }
    return '';
  }

  canOpenTeam(participantId: string): boolean {
    if (!this.auth.isAuthenticated()) return false;
    const team = (this.competition().participants ?? []).find((item) => item.id === participantId);
    return team?.kind === 'team';
  }

  onRowClick(participantId: string): void {
    if (this.pointsTable()) {
      this.toggle(participantId);
      return;
    }
    if (this.canOpenTeam(participantId)) {
      void this.router.navigate(['/tabs/competitions', this.competition().id, 'teams', participantId]);
    }
  }

  openFixture(fixture: Fixture): void {
    void this.router.navigate(['/tabs/competitions', this.competition().id, 'fixtures', fixture.id]);
  }

  /** Delete one logged entry after a confirmation; the table is worked out again. */
  async confirmDeleteEntry(
    who: string,
    criterion: CriterionBreakdown,
    entry: CriterionBreakdown['entries'][number],
  ): Promise<void> {
    await this.deleteScoreEntry(
      who,
      criterion.name,
      entry.awarded,
      entry.note,
      entry.fixture_id,
      entry.id,
    );
  }

  async confirmDeleteTimelineEntry(who: string, entry: KpiTimelineEntry): Promise<void> {
    await this.deleteScoreEntry(
      who,
      entry.criterion,
      entry.awarded,
      entry.note,
      entry.fixtureId,
      entry.id,
    );
  }

  private async deleteScoreEntry(
    who: string,
    criterionName: string,
    awarded: string,
    note: string,
    fixtureId: string,
    entryId: string,
  ): Promise<void> {
    const official = this.competition().settings_json?.['official_results'] === true;
    const alert = await this.alerts.create({
      header: 'Delete this score?',
      message: `${who} · ${criterionName}: ${this.trim(awarded)} pts${note ? ' (' + note + ')' : ''}. The table is worked out again.`,
      inputs: official
        ? [{ name: 'reason', type: 'textarea', placeholder: 'Why is it being removed? This is logged.' }]
        : [],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: (values: { reason?: string } | undefined) => {
            const reason = (values?.reason ?? '').trim();
            if (official && !reason) {
              void this.notify('Give a reason; changes to an official result are logged.', 'danger');
              return false;
            }
            this.deleting.set(true);
            this.api.deleteEvent(fixtureId, entryId, reason || undefined).subscribe({
              next: () => {
                this.deleting.set(false);
                void this.notify('Score deleted. The table is updated.', 'success');
                this.load(false);
              },
              error: (err: unknown) => {
                this.deleting.set(false);
                void this.notify(extractErrorMessage(err, 'Could not delete that score.'), 'danger');
              },
            });
            return true;
          },
        },
      ],
    });
    await alert.present();
  }

  private async notify(message: string, color: string): Promise<void> {
    const toast = await this.toasts.create({ message, color, duration: 2200, position: 'bottom' });
    await toast.present();
  }

  readonly competition = input.required<CompetitionDetail>();
  readonly statOptions = computed(() => {
    const roles =
      (this.competition().settings_json?.['result_config'] as { roles?: Record<string, string> } | undefined)
        ?.roles ?? {};
    return [
      { key: 'horse' as const, label: roles['horse'] ?? 'Horses' },
      { key: 'rider' as const, label: roles['rider'] ?? 'Riders' },
      { key: 'trainer' as const, label: roles['trainer'] ?? 'Trainers' },
    ];
  });
  readonly statsBy = signal<'horse' | 'rider' | 'trainer'>('horse');
  readonly stats = signal<CombinationStatRow[]>([]);

  readonly rows = signal<StandingRow[]>([]);
  readonly breakdown = signal<Record<string, CriterionBreakdown[]>>({});
  readonly expanded = signal<string | null>(null);
  /** Collapsed by default so the leaderboard stays above the fold on KPI boards. */
  readonly scoringGuideOpen = signal(false);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly stageId = signal<string | null>(null);
  readonly seasons = computed(() => seasonsOf(this.competition()));
  /** Medals wait for the first result, or a new season would crown the alphabet. */
  readonly seasonStarted = computed(() => this.rows().some((row) => Number(row.played) > 0));
  readonly shownSeason = computed(() => this.seasons().find((season) => season.id === this.stageId()) ?? null);
  /** Once someone picks a season, a new one starting does not move them. */
  private chosenSeason = false;

  /** Who just moved or scored, so the table can flash and show an arrow for a moment. */
  readonly changes = signal<Record<string, { delta: number; points: boolean }>>({});
  readonly skeletonRows = [0, 1, 2, 3, 4];
  private previous = new Map<string, { position: number; points: string }>();
  private clearTimer: ReturnType<typeof setTimeout> | undefined;

  readonly scoringGuide = computed(() =>
    this.competition().scoring_categories.filter((category) => category.affects_score),
  );

  readonly milestones = computed(() =>
    this.pointsTable() ? pointsMilestones(this.competition()) : [],
  );

  reachedFor(row: StandingRow): ReachedMilestone[] {
    if (!this.pointsTable()) return [];
    return reachedMilestones(row.points, this.milestones());
  }

  constructor() {
    effect(() => {
      const current = currentSeason(this.competition())?.id ?? null;
      untracked(() => {
        if (this.chosenSeason || !current || current === this.stageId()) return;
        this.stageId.set(current);
        this.previous.clear();
        this.load();
      });
    });
  }

  ngOnInit(): void {
    this.stageId.set(currentSeason(this.competition())?.id ?? null);
    this.load();

    // Standings are recomputed by a worker, so the table can lag a completed
    // fixture by a moment. Debounce so a burst of events causes one refetch.
    this.realtime
      .onAny(['standings.updated', 'standings.stale'])
      .pipe(debounceTime(400), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load(false));
  }

  load(showSpinner = true): void {
    if (showSpinner) this.loading.set(true);
    this.error.set(null);

    this.api
      .getStandings(this.competition().id, {
        // null means the UI "All seasons" chip → explicit combined table.
        stage: this.stageId() ?? 'all',
        refresh: !this.shownSeason()?.finished,
      })
      .subscribe({
        next: (response) => {
          this.noteChanges(response.rows);
          this.rows.set(response.rows);
          if (this.combinations()) this.loadStats();
          if (this.keepsPlayerStats()) this.loadPlayerStats();
          this.breakdown.set(response.breakdown ?? {});
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(extractErrorMessage(err));
          this.loading.set(false);
        },
      });
  }

  private noteChanges(next: StandingRow[]): void {
    const changed: Record<string, { delta: number; points: boolean }> = {};
    if (this.previous.size) {
      for (const row of next) {
        const before = this.previous.get(row.participant.id);
        if (!before) continue;
        const delta = before.position - row.position;
        const points = before.points !== row.points;
        if (delta !== 0 || points) changed[row.participant.id] = { delta, points };
      }
    }
    this.previous = new Map(
      next.map((row) => [row.participant.id, { position: row.position, points: row.points }]),
    );
    clearTimeout(this.clearTimer);
    this.changes.set(changed);
    if (Object.keys(changed).length) {
      this.clearTimer = setTimeout(() => this.changes.set({}), 3500);
    }
  }

  selectStage(value: string | null): void {
    this.chosenSeason = true;
    this.stageId.set(value ?? null);
    this.previous.clear();
    this.load();
  }

  advancesCount(): number {
    const stage = this.competition().stages.find((candidate) => candidate.id === this.stageId());
    return stage?.advances_count ?? 0;
  }

  pointsTable(): boolean {
    return !this.seriesTable() && isPointsTable(this.competition());
  }

  kpiBoard(): boolean {
    return isKpiBoard(this.competition());
  }

  /** Rich turn timeline for every points board (KPI groups and Scrabble word plays). */
  measureAnalysis(): boolean {
    return this.pointsTable() && (usesMeasureGroups(this.competition()) || this.isScrabbleBoard());
  }

  isScrabbleBoard(): boolean {
    const preset = String(this.competition().settings_json?.['preset'] ?? '');
    return preset === 'scrabble' || preset === 'scrabble_words';
  }

  formatPointsLabel(count: number | string | null | undefined): string {
    return formatPoints(count);
  }

  toggleScoringGuide(event: Event): void {
    event.preventDefault();
    this.scoringGuideOpen.update((open) => !open);
  }

  kpiPeriodBanner(): string | null {
    const competition = this.competition();
    if (!isKpiBoard(competition) || !this.pointsTable()) return null;
    const starts = competition.starts_on;
    const ends = competition.ends_on;
    if (!starts) return null;
    const settings = competition.settings_json ?? {};
    const period = String(settings['kpi_period'] ?? 'quarter');
    const label =
      period === 'semester' ? 'Semester' : period === 'year' ? 'Year' : 'Quarter';
    const startLabel = this.shortDate(starts);
    const endLabel = ends ? this.shortDate(ends) : '';
    return endLabel ? `${label}: ${startLabel} – ${endLabel}` : `${label} from ${startLabel}`;
  }

  private shortDate(iso: string): string {
    const date = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  voteCountTable(): boolean {
    return this.pointsTable() && accumulatesAsVoteCount(this.competition());
  }

  /** Share of points by measure group for the expanded analysis diagram. */
  groupShares(participantId: string): KpiGroupShare[] {
    const criteria = this.breakdownFor(participantId);
    const totals = new Map<string, number>();
    for (const criterion of criteria) {
      const key = (criterion.measure_group || '').trim();
      if (!key) continue;
      totals.set(key, (totals.get(key) ?? 0) + Number(criterion.total || 0));
    }
    const groupOrder = competitionMeasureGroups(this.competition());
    if (!totals.size && this.measureAnalysis()) {
      for (const group of groupOrder) totals.set(group.key, 0);
    }
    if (!totals.size) return [];

    const sum = [...totals.values()].reduce((acc, value) => acc + value, 0);
    const order = new Map(groupOrder.map((group, index) => [group.key, index]));
    return [...totals.entries()]
      .map(([key, points]) => ({
        key,
        label: kpiGroupLabel(key),
        points,
        pct: sum > 0 ? Math.round((points / sum) * 100) : 0,
      }))
      .sort((a, b) => {
        if (b.points !== a.points) return b.points - a.points;
        return (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99);
      });
  }

  developmentInsight(groups: KpiGroupShare[]): string {
    if (!groups.length) return 'No scored measures yet — once points land, this shows where strength sits.';
    const scored = groups.filter((group) => group.points > 0);
    if (!scored.length) {
      return 'No points on the board yet. When clean-ups are verified, these bars show where the score comes from.';
    }
    const top = scored[0];
    if (scored.length === 1) {
      return `All scored points sit in ${top.label}. Use that as a base, then stretch into other groups.`;
    }
    const second = scored[1];
    if (top.pct >= 50) {
      return `Most points (${top.pct}%) come from ${top.label}. Next focus: grow ${second.label} (${second.pct}%).`;
    }
    return `Points are spread across groups. Strongest: ${top.label} (${top.pct}%), then ${second.label} (${second.pct}%).`;
  }

  /** Newest-first timeline of when/why each score landed. */
  timelineFor(participantId: string): KpiTimelineEntry[] {
    const entries: KpiTimelineEntry[] = [];
    for (const criterion of this.breakdownFor(participantId)) {
      const group = criterion.measure_group || '';
      for (const entry of criterion.entries) {
        const raw = entry.occurred_at || entry.created_at || '';
        const at = raw && Number.isFinite(Date.parse(raw)) ? raw : '';
        entries.push({
          id: entry.id,
          fixtureId: entry.fixture_id,
          criterionId: criterion.id,
          criterion: criterion.name,
          group,
          groupLabel: kpiGroupLabel(group),
          quantity: entry.quantity,
          pointsEach: criterion.points_each,
          awarded: entry.awarded,
          note: entry.note,
          at,
          evidenceUrl: entry.evidence_media_url || entry.evidence_url || '',
        });
      }
    }
    return entries.sort((a, b) => {
      const aTime = a.at ? Date.parse(a.at) : 0;
      const bTime = b.at ? Date.parse(b.at) : 0;
      if (bTime !== aTime) return bTime - aTime;
      return Number(b.awarded) - Number(a.awarded);
    });
  }

  showsRounds(): boolean {
    if (this.pointsTable() || this.seriesTable()) return false;
    const format = this.competition().format;
    return format === 'league' || format === 'ladder' || format === 'group_knockout' || format === 'league_knockout';
  }

  showsBonus(): boolean {
    return tableBonusEnabled(this.competition()) || this.rows().some((row) => Number(row.bonus_points) !== 0);
  }

  leagueGuide(): string {
    const raw = this.competition().settings_json?.['league_points'];
    if (!raw || typeof raw !== 'object') return '';
    const points = raw as Record<string, number>;
    const parts: string[] = [];
    if (points['win'] != null) parts.push(`win ${points['win']}`);
    if (points['draw'] != null) parts.push(`draw ${points['draw']}`);
    if (points['loss'] != null) parts.push(`loss ${points['loss']}`);
    if (points['extra_time_win'] != null) parts.push(`extra-time win ${points['extra_time_win']}`);
    if (points['penalty_win'] != null) parts.push(`penalty win ${points['penalty_win']}`);
    return parts.join(', ');
  }

  bonusGuide(): string {
    const bonus = tableBonusOf(this.competition());
    if (!bonus?.enabled) return '';
    const parts: string[] = [];
    if (bonus.scoring_threshold) {
      const codes = bonus.scoring_codes?.length ? bonus.scoring_codes : bonus.scoring_code ? [bonus.scoring_code] : [];
      const names = codes
        .map((code) => this.competition().scoring_categories.find((item) => item.code === code)?.name || code)
        .filter(Boolean);
      const of = names.join(' / ') || 'match score';
      parts.push(`+${bonus.scoring_points ?? 0} for ${bonus.scoring_threshold}+ ${of}`);
    }
    if (bonus.win_margin) {
      parts.push(`+${bonus.win_points ?? 0} for winning by ${bonus.win_margin}`);
    }
    if (bonus.loss_margin) {
      parts.push(`+${bonus.loss_points ?? 0} for losing by ${bonus.loss_margin} or fewer`);
    }
    return parts.join(', ');
  }

  /** Competitions ranked per event (races, classes, rides) show a series table. */
  seriesTable(): boolean {
    return Boolean(this.competition().settings_json?.['result_type']);
  }

  combinations(): boolean {
    return this.competition().settings_json?.['participant_type'] === 'combination';
  }

  statLabel(): string {
    return this.statOptions().find((option) => option.key === this.statsBy())?.label.replace(/s$/, '') ?? '';
  }

  readonly playerStats = signal<PlayerStatsTable | null>(null);

  keepsPlayerStats(): boolean {
    const columns = this.competition().settings_json?.['player_stats'];
    return Array.isArray(columns) && columns.length > 0;
  }

  private loadPlayerStats(): void {
    this.api.playerStats(this.competition().id).subscribe({
      next: (table) => this.playerStats.set(table),
      error: () => this.playerStats.set(null),
    });
  }

  headStartTable(): boolean {
    const source = this.competition().settings_json?.['head_start'];
    return !!source && typeof source === 'object' && Object.keys(source).length > 0;
  }

  netDifference(row: StandingRow): string {
    const value = (row.detail as Record<string, unknown> | undefined)?.['net_score_difference'];
    return value === undefined || value === null ? row.score_difference : String(value);
  }

  showsPrize(): boolean {
    return this.stats().some((row) => row.prize !== undefined);
  }

  seriesBlurb(): string {
    const tiebreakers = this.competition().points_policy?.tiebreakers ?? [];
    if (tiebreakers[0] === 'wins') {
      return 'A championship table: ranked by wins, then seconds, then thirds. Entrants that do not finish never score.';
    }
    return 'A series table: each confirmed event awards placing points. Eliminations and withdrawals never score.';
  }

  loadStats(by: 'horse' | 'rider' | 'trainer' = this.statsBy()): void {
    this.statsBy.set(by);
    this.results.stats(this.competition().id, by).subscribe({
      next: (response) => this.stats.set(response.rows),
      error: () => this.stats.set([]),
    });
  }

  toggle(participantId: string): void {
    this.expanded.update((current) => (current === participantId ? null : participantId));
  }

  breakdownFor(participantId: string): CriterionBreakdown[] {
    return this.breakdown()[participantId] ?? [];
  }

  tiebreakerLabels(): string {
    const labels: Record<string, string> = {
      points: 'points',
      score_difference: 'score difference',
      score_for: 'score for',
      wins: 'wins',
      head_to_head: 'head-to-head',
      played: 'fewest played',
      name: 'name',
      placings: 'most wins, then seconds, then thirds',
      seconds: 'second places',
      thirds: 'third places',
      net_score_difference: 'goal difference without handicap goals',
    };
    return this.competition()
      .points_policy.tiebreakers.map((key) => labels[key] ?? key)
      .join(', ');
  }

  /** Decimals arrive as strings so precision survives; most are whole numbers. */
  isOne(value: string | number | null | undefined): boolean {
    return Number(value) === 1;
  }

  isZero(value: string | number | null | undefined): boolean {
    return Number(value) === 0;
  }

  trim(value: string | number): string {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? String(parsed) : String(value);
  }

  signed(value: string): string {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return value;
    return parsed > 0 ? `+${parsed}` : String(parsed);
  }

  isNegative(value: string): boolean {
    return Number(value) < 0;
  }
}
