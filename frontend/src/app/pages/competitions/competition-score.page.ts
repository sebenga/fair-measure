import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { debounceTime, forkJoin } from 'rxjs';

import { competitionTabCommands } from '../../core/competition-id.guard';
import { AlertController, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonList, IonNote, IonSelect, IonSelectOption, IonSpinner, IonTextarea, IonTitle, IonToolbar, ToastController, IonLabel, IonBackButton } from '@ionic/angular/standalone';
import {
  CompetitionNavComponent,
  type CompetitionNavTab,
} from './competition-nav.component';
import type { CompetitionTab } from '../../core/competition-id.guard';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';
import { formatPoints } from '../../core/grammar';
import { UploadService } from '../../core/upload.service';
import { entryType, showsContest } from '../../core/contest';
import type {
  CompetitionDetail,
  ContestEntry,
  ScoringStage,
  PointsMilestoneHit,
  ScoreAssistEntry,
  ScoringCategory,
  StandingRow,
  VotingRound,
} from '../../core/models';
import { RealtimeService } from '../../core/realtime.service';
import { BackHrefPipe } from '../../shared/back-href.pipe';
import {
  CelebrateOverlayComponent,
  buildCelebrateMoment,
  type CelebrateMoment,
} from '../../shared/celebrate-overlay.component';
import {
  accumulatesAsVoteCount,
  competitionMeasureGroups,
  isKpiBoard,
  isPointsTable,
  kpiGroupLabel,
  maxPointsPerAward,
  pointsByVoting,
  scoresAllOnCriterion,
  usesMeasureGroups,
  votesPerMember,
  votingVisibility,
} from '../../core/models';
import { ScrabbleWordsScorerComponent } from './scrabble-words-scorer.component';

@Component({
  selector: 'fm-competition-score',
  standalone: true,
  imports: [BackHrefPipe, IonBackButton, CelebrateOverlayComponent,
    FormsModule,
    ScrabbleWordsScorerComponent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons, IonContent,
    IonList,
    IonItem,
    IonInput,
    IonTextarea,
    IonSelect,
    IonSelectOption,
    IonLabel,
    IonButton,
    IonIcon,
    IonNote,
    IonSpinner,
    CompetitionNavComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header class="ion-no-border comp-sticky-header">
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="(backHref()) | backHref" />
        </ion-buttons>
        <ion-title>
          {{
            voteCountTable()
              ? 'Vote'
              : votingOn()
                ? 'Vote & points'
                : criteriaLeague()
                  ? 'Add points'
                  : 'Score'
          }}
        </ion-title>
        <ion-buttons slot="end">
          <ion-button fill="clear" (click)="goToTable()">Back to table</ion-button>
        </ion-buttons>
      </ion-toolbar>
      <fm-competition-nav
        [competition]="competition()"
        active="standings"
        [canManage]="canManageNav()"
        (selected)="onCompetitionNav($event)"
      />
    </ion-header>

    <fm-celebrate-overlay [moment]="celebration()" />

    <ion-content>
      @if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (competition(); as comp) {
        <div class="score-shell has-side">
          <aside class="score-side" aria-label="League table">
            <div class="side-head">
              <h2>Table</h2>
              @if (tableLoading()) {
                <ion-spinner name="crescent" />
              }
            </div>
            <button type="button" class="side-back" (click)="goToTable()">Back to table</button>
            @if (standings().length === 0) {
              <p class="side-empty">No scores on the table yet.</p>
            } @else {
              <table class="side-table">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Player</th>
                    <th scope="col" class="num">Pts</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of standings(); track row.participant.id) {
                    <tr>
                      <td>{{ row.position }}</td>
                      <td>{{ row.participant.name }}</td>
                      <td class="num">{{ trim(row.points) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </aside>
          <div class="score-main">
        @if (votingOn()) {
          <h3 class="fm-section-title">{{ voteCountTable() ? 'Vote only' : 'Member voting' }}</h3>
          <p class="hint">
            @if (voteCountTable()) {
              @if (memberVoteBudget() <= 1) {
                One vote for the whole competition — pick one entrant. Your ballot locks after you cast it; you cannot vote again.
              } @else {
                You have {{ memberVoteBudget() }} votes for this competition. Allocate all of them once across entrants, then your ballot locks and you cannot vote again.
              }
              Closing a round adds those votes to the table (1 vote = 1 on the standings).
            } @else if (memberVoteBudget() <= 1) {
              One vote each per round — pick one entrant. Your ballot locks after you cast it.
            } @else {
              Each voter has {{ memberVoteBudget() }} votes per round to split across entrants. Saving locks the ballot.
            }
            Default for new rounds is
            {{ ballotVisibility() === 'visible' ? 'live tallies' : 'hidden until an admin closes the round' }}.
            @if (!voteCountTable()) {
              Closing awards one criterion unit per vote to the table.
            }
          </p>

          @if (canManageVotes()) {
            <ion-list inset="true">
              @if (openVoteStages().length) {
                <ion-item>
                  <ion-select label="Contest stage" labelPlacement="stacked" [(ngModel)]="voteStageId" name="vote-stage">
                    <ion-select-option value="">Not part of a stage</ion-select-option>
                    @for (stage of openVoteStages(); track stage.id) {
                      <ion-select-option [value]="stage.id">{{ stage.name }}</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
              }
              <ion-item>
                <ion-select
                  [label]="voteStageId ? 'Criterion (optional)' : 'Criterion'"
                  labelPlacement="stacked"
                  [(ngModel)]="voteCategoryId"
                  name="vote-criterion"
                >
                  @if (voteStageId) {
                    <ion-select-option value="">Stage votes only</ion-select-option>
                  }
                  @for (category of comp.scoring_categories; track category.id) {
                    <ion-select-option [value]="category.id">
                      @if (voteCountTable()) {
                        {{ category.name }} · 1 per vote
                      } @else {
                        {{ category.name }} · {{ trim(category.points) }} per vote
                      }
                    </ion-select-option>
                  }
                </ion-select>
              </ion-item>
              <ion-item>
                <ion-input
                  label="Round title (optional)"
                  labelPlacement="stacked"
                  [(ngModel)]="voteTitle"
                  name="vote-title"
                  maxlength="200"
                  placeholder="e.g. Week 3 popular pick"
                />
              </ion-item>
              <ion-item>
                <ion-select
                  label="This round"
                  labelPlacement="stacked"
                  [(ngModel)]="voteRoundVisibility"
                  name="vote-visibility"
                >
                  <ion-select-option value="secret">Private — hide tallies until close</ion-select-option>
                  <ion-select-option value="visible">Public — show live tallies</ion-select-option>
                </ion-select>
              </ion-item>
            </ion-list>
            <ion-button expand="block" class="submit" [disabled]="voteBusy() || (!voteCategoryId && !voteStageId)" (click)="openRound()">
              @if (voteBusy()) {
                <ion-spinner name="crescent" />
              } @else {
                Open voting round
              }
            </ion-button>
          }

          @if (voteError()) {
            <p class="fm-form-error" role="alert">{{ voteError() }}</p>
          }

          @if (!rounds().length) {
            <ion-note class="footnote">No voting rounds yet.</ion-note>
          } @else {
            @for (round of rounds(); track round.id) {
              <section class="vote-round">
                <div class="vote-head">
                  <div>
                    <strong>{{ round.title }}</strong>
                    <small>
                      @if (round.scoring_stage_name) {
                        {{ round.scoring_stage_name }} ·
                      }
                      {{ round.category_name }} · {{ round.status }}
                      · {{ round.visibility === 'visible' ? 'public' : 'private' }}
                      · {{ round.vote_count }} vote{{ round.vote_count === 1 ? '' : 's' }}
                    </small>
                  </div>
                  @if (canManageVotes() && round.status === 'open') {
                    <ion-button size="small" fill="outline" [disabled]="voteBusy()" (click)="closeRound(round)">
                      Close &amp; award
                    </ion-button>
                  }
                </div>

                @if (round.status === 'open' && canVote()) {
                  @if (hasCastBallot(round)) {
                    <ion-note class="footnote" role="status">
                      Ballot locked.
                      @if (round.my_vote) {
                        You voted for {{ round.my_vote.participant_name }}.
                      } @else if (round.my_votes?.length) {
                        Saved:
                        @for (row of round.my_votes; track (row.entry_id || row.participant_id); let last = $last) {
                          {{ row.votes }} for {{ row.entry_title || row.participant_name }}{{ last ? '.' : ', ' }}
                        }
                      }
                      @if (voteCountTable() || round.vote_only) {
                        You cannot vote again in this competition.
                      } @else {
                        You cannot vote again in this round.
                      }
                    </ion-note>
                  } @else if ((round.votes_per_member ?? memberVoteBudget()) <= 1) {
                    <ion-list inset="true">
                      <ion-item>
                        <ion-select
                          label="Your vote"
                          labelPlacement="stacked"
                          [ngModel]="round.my_vote?.participant_id || ''"
                          (ngModelChange)="castFor(round, $event)"
                          [name]="'vote-' + round.id"
                          [disabled]="voteBusy()"
                        >
                          @for (option of ballotOptions(round); track option.id) {
                            <ion-select-option [value]="option.id">{{ option.name }}</ion-select-option>
                          }
                        </ion-select>
                      </ion-item>
                    </ion-list>
                  } @else {
                    <ion-note class="footnote">
                      {{ draftUsed(round) }} of {{ round.votes_per_member ?? memberVoteBudget() }} used ·
                      {{ draftRemaining(round) }} left
                      @if (voteCountTable() || round.vote_only) {
                        · allocate all votes, then cast once
                      } @else {
                        · save once to lock your ballot
                      }
                    </ion-note>
                    <ion-list inset="true">
                      @for (participant of ballotOptions(round); track participant.id) {
                        <ion-item>
                          <ion-label>{{ participant.name }}</ion-label>
                          <div class="vote-stepper" slot="end">
                            <ion-button
                              size="small"
                              fill="clear"
                              [disabled]="voteBusy() || draftFor(round, participant.id) <= 0"
                              (click)="nudgeAllocation(round, participant.id, -1)"
                            >
                              −
                            </ion-button>
                            <strong>{{ draftFor(round, participant.id) }}</strong>
                            <ion-button
                              size="small"
                              fill="clear"
                              [disabled]="voteBusy() || draftRemaining(round) <= 0"
                              (click)="nudgeAllocation(round, participant.id, 1)"
                            >
                              +
                            </ion-button>
                          </div>
                        </ion-item>
                      }
                    </ion-list>
                    <ion-button
                      expand="block"
                      class="submit"
                      [disabled]="voteBusy() || !canSubmitBallot(round)"
                      (click)="submitAllocations(round)"
                    >
                      @if (voteBusy()) {
                        <ion-spinner name="crescent" />
                      } @else {
                        Cast my ballot
                      }
                    </ion-button>
                  }
                }

                @if (round.tallies_hidden) {
                  <ion-note class="footnote">Tallies are private until this round closes.</ion-note>
                } @else if (round.tallies?.length) {
                  <ul class="tallies">
                    @for (row of round.tallies; track row.participant_id) {
                      <li>
                        <span>{{ row.participant_name }}</span>
                        <strong>{{ row.votes }}</strong>
                      </li>
                      @for (entry of row.entries ?? []; track entry.entry_id) {
                        <li class="tally-entry">
                          <span>{{ entry.title || entry.label }}</span>
                          <strong>{{ entry.votes }}</strong>
                        </li>
                      }
                    }
                  </ul>
                } @else if (round.status === 'closed') {
                  <ion-note class="footnote">No votes were cast.</ion-note>
                }
              </section>
            }
          }
        }

        @if (canScoreAdmin() && isScrabbleWordsBoard()) {
          <h3 class="fm-section-title">Word play</h3>
          @if (comp.participants.length === 0) {
            <ion-note class="footnote">Add entrants in setup, then submit words here.</ion-note>
          } @else {
            <fm-scrabble-words-scorer
              [competitionId]="comp.id"
              [participants]="comp.participants"
              [dictionary]="scrabbleDictionary()"
              (recorded)="onWordRecorded()"
            />
          }

          <h3 class="fm-section-title">Recent entries</h3>
          @if (entries().length === 0) {
            <ion-note class="footnote">Nothing logged yet.</ion-note>
          } @else {
            <ion-list inset="true">
              @for (entry of entries(); track entry.id) {
                <ion-item>
                  <div class="entry">
                    <strong>{{ entry.participant_name }} · {{ entry.criterion }}</strong>
                    <p>
                      @if (isScrabbleWordsBoard()) {
                        {{ formatPointsLabel(entry.awarded) }}
                        @if (entry.note) {
                          · {{ entry.note }}
                        }
                      } @else {
                        {{ formatPointsLabel(entry.awarded) }} from {{ trim(entry.quantity) }}
                        @if (entry.review_status === 'pending') {
                          · pending approval
                        }
                        @if (entry.note) {
                          · {{ entry.note }}
                        }
                      }
                    </p>
                    @if (entry.evidence_media_url || entry.evidence_url) {
                      <p>
                        <a
                          [href]="entry.evidence_media_url || entry.evidence_url"
                          target="_blank"
                          rel="noopener"
                          >Evidence</a
                        >
                      </p>
                    }
                  </div>
                  <ion-button
                    slot="end"
                    fill="clear"
                    color="danger"
                    size="small"
                    [disabled]="busy()"
                    (click)="confirmDelete(entry)"
                    [attr.aria-label]="'Delete ' + entry.criterion + ' for ' + entry.participant_name"
                  >
                    <ion-icon slot="icon-only" name="trash-outline" aria-hidden="true" />
                  </ion-button>
                </ion-item>
              }
            </ion-list>
          }
        } @else if (canScoreAdmin()) {
        <h3 class="fm-section-title">{{ votingOn() ? 'Admin award' : 'Record a score' }}</h3>
        <p class="hint">
          {{
            isKpi()
              ? 'Tap staff to select them, raise units on each criterion card, then add the note and submit.'
              : criteriaLeague()
                ? allOnCriterion()
                  ? 'Pick one criterion and enter what every entrant achieved in this round. Leave a blank for anyone with nothing to add.'
                  : 'Award a scoring criterion. The table adds what was achieved, and the note explains how those points were accumulated.'
                : 'Record a finished fixture as a win, draw, or loss. Scoring criteria still describe what a point means.'
          }}
        </p>

        @if (comp.scoring_categories.length === 0) {
          <ion-note class="footnote">Define scoring criteria in setup before recording scores.</ion-note>
        } @else if (criteriaLeague() && comp.participants.length === 0) {
          <ion-note class="footnote">Add entrants in setup, then award their points here.</ion-note>
        } @else if (criteriaLeague() && isKpi()) {
          <div class="kpi-who">
            <span class="kpi-who-label">Who</span>
            <div class="player-cards" role="group" aria-label="Who">
              @for (participant of comp.participants; track participant.id) {
                <button
                  type="button"
                  class="player-card"
                  [class.on]="isKpiSelected(participant.id)"
                  [attr.aria-pressed]="isKpiSelected(participant.id)"
                  (click)="toggleKpiParticipant(participant.id)"
                >
                  <span class="player-initial" aria-hidden="true">{{ initial(participant.name) }}</span>
                  <span class="player-name">{{ participant.name }}</span>
                </button>
              }
            </div>
            @if (kpiSelectedCount() === 0) {
              <ion-note class="footnote">Select at least one person.</ion-note>
            } @else {
              <ion-note class="footnote">
                {{ kpiSelectedCount() === 1 ? '1 person selected' : kpiSelectedCount() + ' people selected' }}
              </ion-note>
            }
          </div>
          <div class="kpi-who">
            <span class="kpi-who-label">Criterion</span>
            @for (group of kpiCriterionGroups(); track group.key) {
              <div class="kpi-criterion-group">
                @if (group.label) {
                  <h4 class="kpi-group-title">{{ group.label }}</h4>
                }
                <div class="player-cards" role="group" [attr.aria-label]="group.label || 'Criterion'">
                  @for (category of group.categories; track category.id) {
                    <div class="player-card" [class.on]="isKpiCriterionSelected(category.id)">
                      <button
                        type="button"
                        class="player-pick"
                        [attr.aria-pressed]="isKpiCriterionSelected(category.id)"
                        (click)="toggleKpiCriterion(category.id)"
                      >
                        <span class="player-initial" aria-hidden="true">{{ initial(category.name) }}</span>
                        <span class="player-name">{{ category.name }}</span>
                        <span class="player-meta">
                          {{ trim(category.points) }} per unit
                          @if (awardCeilingFor(category); as ceiling) {
                            · out of {{ ceiling }}
                          }
                        </span>
                      </button>
                      <div
                        class="unit-stepper"
                        role="group"
                        [attr.aria-label]="'Units for ' + category.name"
                      >
                        <button
                          type="button"
                          class="unit-btn"
                          [disabled]="busy() || kpiCriterionQuantity(category.id) <= 0"
                          (click)="nudgeKpiCriterionQuantity(category, -1)"
                          aria-label="Decrease units"
                        >
                          −
                        </button>
                        <strong class="unit-value">{{ kpiCriterionQuantity(category.id) }}</strong>
                        <button
                          type="button"
                          class="unit-btn"
                          [disabled]="busy() || kpiCriterionQuantity(category.id) >= kpiMaxUnitsFor(category)"
                          (click)="nudgeKpiCriterionQuantity(category, 1)"
                          aria-label="Increase units"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  }
                </div>
              </div>
            }
            @if (kpiSelectedCategoryCount() === 0) {
              <ion-note class="footnote">Select at least one criterion and set its units.</ion-note>
            } @else {
              <ion-note class="footnote">
                {{
                  kpiSelectedCategoryCount() === 1
                    ? '1 criterion selected'
                    : kpiSelectedCategoryCount() + ' criteria selected'
                }}
                · units apply to everyone selected
              </ion-note>
            }
          </div>
          <ion-list inset="true">
            <ion-item>
              <ion-textarea
                label="How these points were accumulated (required)"
                labelPlacement="stacked"
                [(ngModel)]="note"
                name="note"
                autoGrow="true"
                rows="3"
                maxlength="280"
                placeholder="e.g. Three enterprise deals closed this week."
              />
            </ion-item>
            @if (isKpi()) {
              <ion-item>
                <ion-label>
                  <h2>Evidence (optional)</h2>
                  <p>Screenshot, photo or file that backs up these points.</p>
                  @if (evidenceName()) {
                    <p>{{ evidenceName() }}</p>
                  }
                </ion-label>
                <input
                  #evidenceInput
                  type="file"
                  accept="image/*,.pdf,.png,.jpg,.jpeg"
                  hidden
                  (change)="onEvidenceSelected($event)"
                />
                <ion-button
                  slot="end"
                  size="small"
                  fill="outline"
                  [disabled]="busy() || evidenceBusy()"
                  (click)="evidenceInput.click()"
                >
                  {{ evidenceMediaId() ? 'Replace' : 'Attach' }}
                </ion-button>
              </ion-item>
            }
          </ion-list>
          @if (kpiSelectedCategoryCount() === 1) {
            @if (selectedCategory(); as category) {
              <ion-note class="footnote">{{ category.description || 'This criterion has no description yet.' }}</ion-note>
            }
          }
        } @else if (criteriaLeague()) {
          @if (allOnCriterion()) {
            <ion-list inset="true">
              <ion-item>
                <ion-select label="Criterion" labelPlacement="stacked" [(ngModel)]="categoryId" name="criterion">
                  @for (category of comp.scoring_categories; track category.id) {
                    <ion-select-option [value]="category.id">
                      {{ category.name }} · {{ trim(category.points) }} per unit
                      @if (awardCeilingFor(category); as ceiling) {
                        · out of {{ ceiling }}
                      }
                    </ion-select-option>
                  }
                </ion-select>
              </ion-item>
              <ion-item>
                <ion-textarea
                  label="How these points were accumulated (required)"
                  labelPlacement="stacked"
                  [(ngModel)]="note"
                  name="note"
                  autoGrow="true"
                  rows="3"
                  maxlength="280"
                  placeholder="e.g. Week 4 sales board."
                />
              </ion-item>
              @for (participant of comp.participants; track participant.id) {
                <ion-item>
                  <ion-input
                    [label]="participant.name"
                    labelPlacement="stacked"
                    type="number"
                    inputmode="decimal"
                    [ngModel]="roundQuantities[participant.id] ?? ''"
                    (ngModelChange)="setRoundQuantity(participant.id, $event)"
                    [name]="'qty-' + participant.id"
                    placeholder="0"
                  />
                </ion-item>
              }
            </ion-list>
            @if (awardCeiling(); as ceiling) {
              <ion-note class="footnote">
                Out of {{ ceiling }}
                @if (selectedCategory(); as category) {
                  · up to {{ maxQuantityForCategory(category) }} units each
                }
              </ion-note>
            }
          } @else {
            <ion-list inset="true">
              <ion-item>
                <ion-select label="Who" labelPlacement="stacked" [(ngModel)]="participantId" name="who">
                  @for (participant of comp.participants; track participant.id) {
                    <ion-select-option [value]="participant.id">{{ participant.name }}</ion-select-option>
                  }
                </ion-select>
              </ion-item>
              <ion-item>
                <ion-select label="Criterion" labelPlacement="stacked" [(ngModel)]="categoryId" name="criterion">
                  @for (category of comp.scoring_categories; track category.id) {
                    <ion-select-option [value]="category.id">
                      {{ category.name }} · {{ trim(category.points) }} per unit
                      @if (awardCeilingFor(category); as ceiling) {
                        · out of {{ ceiling }}
                      }
                    </ion-select-option>
                  }
                </ion-select>
              </ion-item>
              <ion-item>
                <ion-input
                  label="What they achieved"
                  labelPlacement="stacked"
                  type="number"
                  inputmode="decimal"
                  [(ngModel)]="quantity"
                  name="quantity"
                />
              </ion-item>
              <ion-item>
                <ion-textarea
                  label="How these points were accumulated (required)"
                  labelPlacement="stacked"
                  [(ngModel)]="note"
                  name="note"
                  autoGrow="true"
                  rows="3"
                  maxlength="280"
                  placeholder="e.g. Three enterprise deals closed this week."
                />
              </ion-item>
            </ion-list>
          }
          @if (awardCeiling(); as ceiling) {
            <ion-note class="footnote">
              Out of {{ ceiling }}
              @if (selectedCategory(); as category) {
                · this criterion is {{ trim(category.points) }} per unit
                @if (maxQuantityForCategory(category); as maxQty) {
                  (up to {{ maxQty }} units)
                }
              }
            </ion-note>
          }
          @if (selectedCategory(); as category) {
            <ion-note class="footnote">{{ category.description || 'This criterion has no description yet.' }}</ion-note>
          }
        } @else {
          <ion-list inset="true">
            <ion-item>
              <ion-select label="Home" labelPlacement="stacked" [(ngModel)]="homeId" name="home">
                @for (participant of comp.participants; track participant.id) {
                  <ion-select-option [value]="participant.id">{{ participant.name }}</ion-select-option>
                }
              </ion-select>
            </ion-item>
            <ion-item>
              <ion-select label="Away" labelPlacement="stacked" [(ngModel)]="awayId" name="away">
                @for (participant of comp.participants; track participant.id) {
                  <ion-select-option [value]="participant.id">{{ participant.name }}</ion-select-option>
                }
              </ion-select>
            </ion-item>
            <ion-item>
              <ion-select label="Result" labelPlacement="stacked" [(ngModel)]="outcome" name="outcome">
                <ion-select-option value="home">Home win</ion-select-option>
                <ion-select-option value="draw">Draw</ion-select-option>
                <ion-select-option value="away">Away win</ion-select-option>
              </ion-select>
            </ion-item>
            <ion-item>
              <ion-textarea
                label="Note"
                labelPlacement="stacked"
                [(ngModel)]="note"
                name="note"
                autoGrow="true"
                rows="2"
                maxlength="280"
                placeholder="Optional. What decided the result?"
              />
            </ion-item>
          </ion-list>
        }

        @if (error()) {
          <p class="fm-form-error" role="alert">{{ error() }}</p>
        }

        <ion-button expand="block" class="submit" [disabled]="busy() || !canSubmit()" (click)="submit()">
          @if (busy()) {
            <ion-spinner name="crescent" />
          } @else {
            {{ criteriaLeague() ? 'Add to the table' : 'Record result' }}
          }
        </ion-button>

        <h3 class="fm-section-title">Recent entries</h3>
        @if (entries().length === 0) {
          <ion-note class="footnote">Nothing logged yet.</ion-note>
        } @else {
          <ion-list inset="true">
            @for (entry of entries(); track entry.id) {
              <ion-item>
                <div class="entry">
                  <strong>{{ entry.participant_name }} · {{ entry.criterion }}</strong>
                  <p>
                    @if (isScrabbleWordsBoard()) {
                      {{ formatPointsLabel(entry.awarded) }}
                      @if (entry.note) {
                        · {{ entry.note }}
                      }
                    } @else {
                      {{ formatPointsLabel(entry.awarded) }} from {{ trim(entry.quantity) }}
                      @if (entry.note) {
                        · {{ entry.note }}
                      }
                    }
                  </p>
                  @if (entry.description) {
                    <p class="quiet">{{ entry.description }}</p>
                  }
                </div>
                <ion-button
                  slot="end"
                  fill="clear"
                  color="danger"
                  size="small"
                  [disabled]="busy()"
                  (click)="confirmDelete(entry)"
                  [attr.aria-label]="'Delete ' + entry.criterion + ' for ' + entry.participant_name"
                >
                  <ion-icon slot="icon-only" name="trash-outline" aria-hidden="true" />
                </ion-button>
              </ion-item>
            }
          </ion-list>
        }
        }
          </div>
        </div>
      }
    </ion-content>
  `,
  styles: [
    `
      .comp-sticky-header {
        position: sticky;
        top: 0;
        z-index: 30;
      }

      .centered {
        display: grid;
        place-items: center;
        padding: 64px 0;
      }
      .score-shell.has-side {
        display: flex;
        align-items: stretch;
        gap: 0;
        min-height: 100%;
      }
      .score-side {
        flex: none;
        width: 240px;
        padding: 12px 12px 24px 16px;
        border-right: 1px solid var(--ion-color-step-150, #e4e6ea);
        position: sticky;
        top: 0;
        align-self: flex-start;
        max-height: calc(100vh - 100px);
        overflow: auto;
        background: var(--ion-background-color, #fff);
      }
      .side-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 10px;
      }
      .side-head h2 {
        margin: 0;
        font-size: 1rem;
      }
      .side-head ion-spinner {
        width: 18px;
        height: 18px;
      }
      .side-back {
        display: block;
        width: 100%;
        margin: 0 0 12px;
        padding: 10px 12px;
        border: 1px solid var(--ion-color-step-200, #d7d8da);
        border-radius: 10px;
        background: color-mix(in srgb, var(--ion-color-primary) 10%, transparent);
        color: var(--ion-color-primary);
        font: inherit;
        font-weight: 700;
        font-size: 0.9rem;
        text-align: center;
        cursor: pointer;
      }
      .side-empty {
        margin: 0;
        color: var(--ion-color-medium);
        font-size: 0.85rem;
        line-height: 1.4;
      }
      .side-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.88rem;
      }
      .side-table th,
      .side-table td {
        padding: 6px 4px;
        text-align: left;
        border-bottom: 1px solid var(--ion-color-step-100, #eceef1);
        vertical-align: top;
      }
      .side-table th {
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        color: var(--ion-color-medium);
      }
      .side-table .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
        font-weight: 700;
        white-space: nowrap;
      }
      .score-main {
        flex: 1;
        min-width: 0;
      }
      @media (max-width: 900px) {
        .score-shell.has-side {
          flex-direction: column;
        }
        .score-side {
          width: 100%;
          max-height: none;
          position: sticky;
          top: 0;
          z-index: 3;
          border-right: 0;
          border-bottom: 1px solid var(--ion-color-step-150, #e4e6ea);
          padding: 10px 16px 12px;
        }
        .side-table {
          display: block;
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
        }
      }
      .fm-section-title {
        margin-left: 32px;
        margin-right: 32px;
      }
      .hint {
        margin: 0 32px 12px;
        font-size: 0.9rem;
        line-height: 1.5;
        text-align: left;
        color: var(--ion-color-medium);
      }
      .submit {
        margin: 16px;
      }
      .footnote {
        display: block;
        margin: 0 32px 12px;
        text-align: left;
      }
      .entry p {
        margin: 2px 0 0;
        color: var(--ion-color-medium);
        font-size: 0.82rem;
      }
      .quiet {
        font-style: italic;
      }
      .vote-round {
        margin: 0 16px 18px;
        padding: 12px 14px;
        border-radius: 12px;
        border: 1px solid var(--ion-color-step-150, #e6e8eb);
      }
      .vote-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 8px;
      }
      .vote-head strong {
        display: block;
      }
      .vote-stepper {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .vote-stepper strong {
        min-width: 1.5rem;
        text-align: center;
      }
      .vote-head small {
        color: var(--ion-color-medium);
        font-size: 0.78rem;
      }
      .tallies {
        list-style: none;
        margin: 8px 0 0;
        padding: 0;
        display: grid;
        gap: 6px;
      }
      .tallies li {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        font-size: 0.9rem;
      }
      .tallies li.tally-entry {
        padding-left: 14px;
        font-size: 0.82rem;
        color: var(--ion-color-medium-shade, #6b7280);
      }
      .kpi-who {
        display: grid;
        gap: 8px;
        margin: 0 16px 14px;
      }
      .kpi-who-label {
        font-weight: 700;
        color: var(--ion-text-color, inherit);
      }
      .player-cards {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
        gap: 10px;
      }
      .player-card {
        display: grid;
        justify-items: center;
        align-content: center;
        gap: 8px;
        min-height: 96px;
        padding: 14px 12px;
        border: 2px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
        border-radius: 14px;
        background: var(--ion-item-background, var(--ion-background-color, #fff));
        color: var(--ion-text-color, #111);
        font: inherit;
        text-align: center;
        cursor: pointer;
      }
      .player-card.on {
        border-color: var(--ion-color-primary);
        background: color-mix(in srgb, var(--ion-color-primary) 14%, var(--ion-background-color, #fff));
      }
      .player-pick {
        display: grid;
        justify-items: center;
        gap: 8px;
        width: 100%;
        padding: 0;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: center;
        cursor: pointer;
      }
      .player-initial {
        display: grid;
        place-items: center;
        width: 40px;
        height: 40px;
        border-radius: 999px;
        background: color-mix(in srgb, var(--ion-color-primary) 18%, transparent);
        color: var(--ion-color-primary);
        font-weight: 800;
        font-size: 1rem;
      }
      .player-name {
        font-size: 0.9rem;
        font-weight: 700;
        line-height: 1.3;
        word-break: break-word;
      }
      .player-meta {
        font-size: 0.75rem;
        font-weight: 600;
        line-height: 1.3;
        color: var(--ion-color-medium);
      }
      .unit-stepper {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-top: 2px;
      }
      .unit-btn {
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        padding: 0;
        border: 1px solid var(--fm-line, var(--ion-color-step-200, #d7dde5));
        border-radius: 10px;
        background: var(--ion-background-color, #fff);
        color: var(--ion-text-color, #111);
        font: inherit;
        font-size: 1.1rem;
        font-weight: 700;
        line-height: 1;
        cursor: pointer;
      }
      .unit-btn:disabled {
        opacity: 0.4;
        cursor: default;
      }
      .unit-value {
        min-width: 1.5rem;
        text-align: center;
        font-variant-numeric: tabular-nums;
      }
      .kpi-criterion-group {
        display: grid;
        gap: 8px;
      }
      .kpi-group-title {
        margin: 4px 0 0;
        font-size: 0.82rem;
        font-weight: 700;
        letter-spacing: 0.02em;
        text-transform: uppercase;
        color: var(--ion-color-medium);
      }
    `],
})
export class CompetitionScorePage implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly uploads = inject(UploadService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);
  private readonly alerts = inject(AlertController);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  private competitionId = '';
  private celebrationTimer: ReturnType<typeof setTimeout> | null = null;

  readonly evidenceMediaId = signal<string | null>(null);
  readonly evidenceName = signal('');
  readonly evidenceBusy = signal(false);

  readonly competition = signal<CompetitionDetail | null>(null);
  readonly entries = signal<ScoreAssistEntry[]>([]);
  readonly rounds = signal<VotingRound[]>([]);
  readonly standings = signal<StandingRow[]>([]);
  readonly loading = signal(true);
  readonly tableLoading = signal(false);
  readonly busy = signal(false);
  readonly voteBusy = signal(false);
  readonly error = signal<string | null>(null);
  readonly voteError = signal<string | null>(null);
  readonly celebration = signal<CelebrateMoment | null>(null);

  participantId = '';
  categoryId = '';
  voteCategoryId = '';
  voteStageId = '';
  voteTitle = '';
  readonly voteStages = signal<ScoringStage[]>([]);
  readonly contestEntries = signal<ContestEntry[]>([]);
  readonly openVoteStages = computed(() =>
    this.voteStages().filter((stage) => stage.status === 'open'),
  );
  /** Per-round override; defaults to the competition setting when the board loads. */
  voteRoundVisibility: 'secret' | 'visible' = 'secret';
  quantity = '1';
  homeId = '';
  awayId = '';
  outcome = 'home';
  note = '';
  roundQuantities: Record<string, string> = {};

  readonly criteriaLeague = computed(() => {
    const competition = this.competition();
    return competition ? isPointsTable(competition) : false;
  });

  readonly isKpi = computed(() => isKpiBoard(this.competition()));

  /** KPI multi-select: people whose icons are currently selected for scoring. */
  readonly kpiSelectedIds = signal<ReadonlySet<string>>(new Set());

  readonly kpiSelectedCount = computed(() => this.kpiSelectedIds().size);

  /** Per-criterion units on KPI criterion cards. */
  readonly kpiCriterionQuantities = signal<Record<string, number>>({});

  /** KPI multi-select: criteria currently selected for scoring. */
  readonly kpiSelectedCategoryIds = signal<ReadonlySet<string>>(new Set());

  readonly kpiSelectedCategoryCount = computed(() => this.kpiSelectedCategoryIds().size);

  readonly kpiSelectedCategories = computed(() => {
    const ids = this.kpiSelectedCategoryIds();
    return (this.competition()?.scoring_categories ?? []).filter((row) => ids.has(row.id));
  });

  /** Criteria under their measure-group headings (or a single flat list). */
  readonly kpiCriterionGroups = computed(() => {
    const competition = this.competition();
    const categories = competition?.scoring_categories ?? [];
    if (!categories.length) return [] as Array<{ key: string; label: string; categories: ScoringCategory[] }>;
    if (!usesMeasureGroups(competition)) {
      return [{ key: '', label: '', categories }];
    }
    const known = new Map(
      competitionMeasureGroups(competition).map((row) => [row.key, row]),
    );
    const byKey = new Map<string, ScoringCategory[]>();
    for (const category of categories) {
      const key = (category.measure_group || '').trim() || 'other';
      if (key !== 'other' && !known.has(key)) {
        known.set(key, { key, label: kpiGroupLabel(key) });
      }
      byKey.set(key, [...(byKey.get(key) ?? []), category]);
    }
    const ordered: Array<{ key: string; label: string; categories: ScoringCategory[] }> = [];
    for (const group of known.values()) {
      const rows = byKey.get(group.key);
      if (rows?.length) {
        ordered.push({ key: group.key, label: group.label, categories: rows });
        byKey.delete(group.key);
      }
    }
    for (const [key, rows] of byKey) {
      ordered.push({
        key,
        label: kpiGroupLabel(key === 'other' ? '' : key),
        categories: rows,
      });
    }
    return ordered;
  });

  readonly allOnCriterion = computed(() => {
    const competition = this.competition();
    return competition ? scoresAllOnCriterion(competition) : false;
  });

  isKpiSelected(id: string): boolean {
    return this.kpiSelectedIds().has(id);
  }

  toggleKpiParticipant(id: string): void {
    const next = new Set(this.kpiSelectedIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.kpiSelectedIds.set(next);
  }

  isKpiCriterionSelected(id: string): boolean {
    return this.kpiSelectedCategoryIds().has(id);
  }

  kpiCriterionQuantity(id: string): number {
    return this.kpiCriterionQuantities()[id] ?? 0;
  }

  kpiMaxUnitsFor(
    category: {
      points: string | number;
      affects_score?: boolean;
      max_points_per_award?: string | number | null;
    } | null,
  ): number {
    if (!category) return 10;
    const limit = this.maxQuantityForCategory(category);
    if (limit != null && limit > 0) return Math.max(1, Math.floor(limit));
    return 10;
  }

  toggleKpiCriterion(id: string): void {
    const next = new Set(this.kpiSelectedCategoryIds());
    const quantities = { ...this.kpiCriterionQuantities() };
    if (next.has(id)) {
      next.delete(id);
      delete quantities[id];
    } else {
      next.add(id);
      quantities[id] = Math.max(1, quantities[id] ?? 1);
    }
    this.kpiSelectedCategoryIds.set(next);
    this.kpiCriterionQuantities.set(quantities);
    this.categoryId = [...next][0] ?? '';
  }

  nudgeKpiCriterionQuantity(
    category: ScoringCategory,
    delta: number,
  ): void {
    const max = this.kpiMaxUnitsFor(category);
    const current = this.kpiCriterionQuantity(category.id);
    const nextQty = Math.max(0, Math.min(max, current + delta));
    const quantities = { ...this.kpiCriterionQuantities() };
    const selected = new Set(this.kpiSelectedCategoryIds());
    if (nextQty <= 0) {
      delete quantities[category.id];
      selected.delete(category.id);
    } else {
      quantities[category.id] = nextQty;
      selected.add(category.id);
    }
    this.kpiCriterionQuantities.set(quantities);
    this.kpiSelectedCategoryIds.set(selected);
    this.categoryId = [...selected][0] ?? '';
  }

  initial(name: string): string {
    const trimmed = name.trim();
    return trimmed ? trimmed.charAt(0).toUpperCase() : '?';
  }

  readonly votingOn = computed(() => {
    const competition = this.competition();
    return competition ? pointsByVoting(competition) || this.voteStages().length > 0 : false;
  });

  readonly ballotVisibility = computed(() => {
    const competition = this.competition();
    return competition ? votingVisibility(competition) : 'secret';
  });

  readonly memberVoteBudget = computed(() => {
    const competition = this.competition();
    return competition ? votesPerMember(competition) : 1;
  });

  awardCeilingFor(
    category: {
      max_points_per_award?: string | number | null;
      points?: string | number;
      affects_score?: boolean;
    } | null,
  ): number | null {
    const competition = this.competition();
    if (!competition || !category) return null;
    return maxPointsPerAward(competition, category);
  }

  /** Ceiling for the currently selected criterion, if any. */
  awardCeiling(): number | null {
    return this.awardCeilingFor(this.selectedCategory());
  }

  readonly voteCountTable = computed(() => {
    const competition = this.competition();
    return competition ? accumulatesAsVoteCount(competition) : false;
  });

  /** Local draft allocations per open round (participant id → votes). */
  readonly allocationDrafts = signal<Record<string, Record<string, number>>>({});

  readonly roundMode = computed(() => this.criteriaLeague() && this.allOnCriterion());

  canVote(): boolean {
    return Boolean(this.competition()?.my_role);
  }

  canManageVotes(): boolean {
    const role = this.competition()?.my_role;
    return role === 'owner' || role === 'admin';
  }

  canScoreAdmin(): boolean {
    // Vote-only boards are scored solely by ballots — no manual admin awards.
    if (this.voteCountTable()) return false;
    const role = this.competition()?.my_role;
    return role === 'owner' || role === 'admin' || role === 'scorer';
  }

  isScrabbleWordsBoard(): boolean {
    const preset = String(this.competition()?.settings_json?.['preset'] ?? '');
    return preset === 'scrabble' || preset === 'scrabble_words';
  }

  formatPointsLabel(count: number | string | null | undefined): string {
    return formatPoints(count);
  }

  onEvidenceSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.evidenceBusy.set(true);
    this.uploads.upload({ file, competitionId: this.competitionId }).subscribe({
      next: (asset) => {
        this.evidenceBusy.set(false);
        this.evidenceMediaId.set(asset.id);
        this.evidenceName.set(file.name);
      },
      error: async (err: unknown) => {
        this.evidenceBusy.set(false);
        const toast = await this.toasts.create({
          message: extractErrorMessage(err, 'Could not upload evidence.'),
          duration: 2200,
          position: 'bottom',
          color: 'danger',
        });
        await toast.present();
      },
    });
  }

  private clearEvidence(): void {
    this.evidenceMediaId.set(null);
    this.evidenceName.set('');
  }

  private evidencePayload(): { evidence_media?: string } {
    const id = this.evidenceMediaId();
    return id ? { evidence_media: id } : {};
  }

  scrabbleDictionary(): string {
    const value = String(this.competition()?.settings_json?.['scrabble_dictionary'] ?? 'csw')
      .trim()
      .toLowerCase();
    return value === 'twl' ? 'twl' : 'csw';
  }

  onWordRecorded(): void {
    this.loadEntries();
    this.loadStandings(false);
  }

  selectedCategory() {
    const competition = this.competition();
    return competition?.scoring_categories.find((category) => category.id === this.categoryId) ?? null;
  }

  maxQuantityForCategory(category: {
    points: string | number;
    affects_score?: boolean;
    max_points_per_award?: string | number | null;
  }): number | null {
    const ceiling = this.awardCeilingFor(category);
    if (ceiling === null) return null;
    if (category.affects_score === false) return null;
    const points = Number(category.points);
    if (!Number.isFinite(points) || points <= 0) return null;
    return Math.floor((ceiling / points) * 1000) / 1000;
  }

  awardWithinCeiling(
    quantity: number,
    category: {
      points: string | number;
      affects_score?: boolean;
      max_points_per_award?: string | number | null;
    } | null,
  ): boolean {
    const ceiling = this.awardCeilingFor(category);
    if (ceiling === null || !category || category.affects_score === false) return true;
    const points = Number(category.points);
    if (!Number.isFinite(points)) return true;
    return quantity * points <= ceiling + 1e-9;
  }

  setRoundQuantity(participantId: string, value: string | number | null | undefined): void {
    this.roundQuantities = { ...this.roundQuantities, [participantId]: String(value ?? '') };
  }

  ngOnInit(): void {
    this.competitionId = this.route.snapshot.paramMap.get('id') ?? '';
    this.load();
    this.realtime
      .onAny(['standings.updated', 'standings.stale'])
      .pipe(debounceTime(400), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadStandings(false));
  }

  backHref(): string {
    return `/tabs/competitions/${this.competitionId}`;
  }

  goToTable(): void {
    void this.router.navigate(competitionTabCommands(this.competitionId, 'standings'));
  }

  canManageNav(): boolean {
    const role = this.competition()?.my_role;
    return role === 'owner' || role === 'admin';
  }

  onCompetitionNav(tab: CompetitionNavTab): void {
    if (tab === 'setup') {
      void this.router.navigate(['/tabs/competitions', this.competitionId, 'setup']);
      return;
    }
    void this.router.navigate(competitionTabCommands(this.competitionId, tab as CompetitionTab));
  }

  load(): void {
    this.loading.set(true);
    this.api.getCompetition(this.competitionId).subscribe({
      next: (competition) => {
        this.competition.set(competition);
        this.participantId = competition.participants[0]?.id ?? '';
        if (isKpiBoard(competition)) {
          this.categoryId = '';
          this.kpiSelectedCategoryIds.set(new Set());
          this.kpiSelectedIds.set(new Set());
          this.kpiCriterionQuantities.set({});
        } else {
          this.categoryId = competition.scoring_categories[0]?.id ?? '';
        }
        this.voteCategoryId = competition.scoring_categories[0]?.id ?? '';
        this.voteRoundVisibility = votingVisibility(competition);
        this.homeId = competition.participants[0]?.id ?? '';
        this.awayId = competition.participants[1]?.id ?? '';
        this.roundQuantities = Object.fromEntries(
          competition.participants.map((participant) => [participant.id, '']),
        );
        this.loading.set(false);
        this.loadStandings(false);
        if (this.canScoreAdmin()) this.loadEntries();
        if (pointsByVoting(competition)) this.loadRounds();
        if (showsContest(competition)) this.loadContest(competition);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(extractErrorMessage(err));
      },
    });
  }

  loadStandings(showSpinner = true): void {
    if (!this.competitionId) return;
    if (showSpinner) this.tableLoading.set(true);
    this.api.getStandings(this.competitionId, { stage: 'all', refresh: true }).subscribe({
      next: (response) => {
        this.standings.set(response.rows);
        this.tableLoading.set(false);
      },
      error: () => {
        this.standings.set([]);
        this.tableLoading.set(false);
      },
    });
  }

  loadEntries(): void {
    this.api.listScoreAssist(this.competitionId).subscribe({
      next: (entries) => this.entries.set(entries),
      error: () => this.entries.set([]),
    });
  }

  private loadContest(competition: CompetitionDetail): void {
    this.api.listScoringStages(this.competitionId).subscribe({
      next: (stages) => {
        const votes = stages.filter((stage) => stage.mode === 'vote');
        this.voteStages.set(votes);
        if (votes.length && !pointsByVoting(competition)) this.loadRounds();
      },
      error: () => this.voteStages.set([]),
    });
    if (entryType(competition) !== 'none') {
      this.api.listEntries(this.competitionId).subscribe({
        next: (rows) => this.contestEntries.set(rows.filter((row) => row.status === 'approved')),
        error: () => this.contestEntries.set([]),
      });
    }
  }

  /** What a ballot offers: approved entries for entry stages, otherwise the eligible entrants. */
  ballotOptions(round: VotingRound): Array<{ id: string; name: string }> {
    const eligible = round.eligible_participant_ids ? new Set(round.eligible_participant_ids) : null;
    if (round.targets === 'entries') {
      return this.contestEntries()
        .filter((entry) => !eligible || (entry.participant && eligible.has(entry.participant)))
        .map((entry) => ({
          id: entry.id,
          name: entry.participant_name ? `${entry.title} · ${entry.participant_name}` : entry.title,
        }));
    }
    const participants = this.competition()?.participants ?? [];
    return participants
      .filter((participant) => !eligible || eligible.has(participant.id))
      .map((participant) => ({ id: participant.id, name: participant.name }));
  }

  loadRounds(): void {
    this.api.listVotingRounds(this.competitionId).subscribe({
      next: (rounds) => {
        this.rounds.set(rounds);
        for (const round of rounds) {
          this.seedDraft(round);
        }
      },
      error: () => this.rounds.set([]),
    });
  }

  private draftFromRound(round: VotingRound): Record<string, number> {
    return Object.fromEntries(
      (round.my_votes ?? []).map((row) => [row.entry_id || row.participant_id, row.votes]),
    );
  }

  private seedDraft(round: VotingRound, force = false): void {
    if (!force && this.allocationDrafts()[round.id]) return;
    this.allocationDrafts.update((all) => ({ ...all, [round.id]: this.draftFromRound(round) }));
  }

  private draftMap(round: VotingRound): Record<string, number> {
    return this.allocationDrafts()[round.id] ?? this.draftFromRound(round);
  }

  draftFor(round: VotingRound, participantId: string): number {
    return this.draftMap(round)[participantId] ?? 0;
  }

  draftUsed(round: VotingRound): number {
    return Object.values(this.draftMap(round)).reduce((sum, n) => sum + n, 0);
  }

  draftRemaining(round: VotingRound): number {
    return Math.max(0, (round.votes_per_member ?? this.memberVoteBudget()) - this.draftUsed(round));
  }

  allocationDirty(round: VotingRound): boolean {
    const saved = new Map(
      (round.my_votes ?? []).map((row) => [row.entry_id || row.participant_id, row.votes]),
    );
    const draft = this.draftMap(round);
    const ids = new Set([...saved.keys(), ...Object.keys(draft)]);
    for (const id of ids) {
      if ((saved.get(id) ?? 0) !== (draft[id] ?? 0)) return true;
    }
    return false;
  }

  nudgeAllocation(round: VotingRound, participantId: string, delta: number): void {
    if (round.status !== 'open' || this.voteBusy()) return;
    const draft = { ...this.draftMap(round) };
    const current = draft[participantId] ?? 0;
    const next = current + delta;
    if (next < 0) return;
    if (delta > 0 && this.draftRemaining(round) < delta) return;
    if (next === 0) delete draft[participantId];
    else draft[participantId] = next;
    this.allocationDrafts.update((all) => ({ ...all, [round.id]: draft }));
  }

  submitAllocations(round: VotingRound): void {
    if (this.voteBusy() || round.status !== 'open') return;
    if (this.hasCastBallot(round)) {
      this.voteError.set(
        this.voteCountTable()
          ? 'You already cast your ballot in this competition.'
          : 'You already cast your ballot in this round.',
      );
      return;
    }
    if (!this.canSubmitBallot(round)) {
      const budget = round.votes_per_member ?? this.memberVoteBudget();
      this.voteError.set(`Allocate all ${budget} votes before casting your ballot.`);
      return;
    }
    const entries = round.targets === 'entries';
    const allocations = Object.entries(this.draftMap(round))
      .filter(([, votes]) => votes > 0)
      .map(([id, votes]) => (entries ? { entry: id, votes } : { participant: id, votes }));
    if (!allocations.length) return;
    this.voteBusy.set(true);
    this.voteError.set(null);
    this.api.castVote(this.competitionId, round.id, { allocations }).subscribe({
      next: (res) => {
        this.seedDraft(res.round, true);
        this.rounds.update((rows) => rows.map((row) => (row.id === round.id ? res.round : row)));
        this.voteBusy.set(false);
        void this.notify('Ballot cast and locked.', 'success');
      },
      error: (err: unknown) => {
        this.voteBusy.set(false);
        this.voteError.set(extractErrorMessage(err, 'Could not save those votes.'));
      },
    });
  }

  openRound(): void {
    if (this.voteBusy() || (!this.voteCategoryId && !this.voteStageId)) return;
    this.voteBusy.set(true);
    this.voteError.set(null);
    this.api
      .openVotingRound(this.competitionId, {
        ...(this.voteCategoryId ? { scoring_category: this.voteCategoryId } : {}),
        ...(this.voteStageId ? { scoring_stage: this.voteStageId } : {}),
        title: this.voteTitle.trim(),
        visibility: this.voteRoundVisibility,
      })
      .subscribe({
        next: (round) => {
          this.seedDraft(round, true);
          this.rounds.update((rows) => [round, ...rows]);
          this.voteTitle = '';
          this.voteBusy.set(false);
          void this.notify('Voting round opened.', 'success');
        },
        error: (err: unknown) => {
          this.voteBusy.set(false);
          this.voteError.set(extractErrorMessage(err, 'Could not open a voting round.'));
        },
      });
  }

  hasCastBallot(round: VotingRound): boolean {
    if (round.ballot_locked || round.competition_ballot_cast) return true;
    if (this.voteCountTable() || round.vote_only) {
      return this.rounds().some(
        (row) =>
          row.competition_ballot_cast ||
          (row.votes_used ?? 0) > 0 ||
          !!row.my_vote ||
          (row.my_votes?.length ?? 0) > 0,
      );
    }
    return (round.votes_used ?? 0) > 0 || !!round.my_vote || (round.my_votes?.length ?? 0) > 0;
  }

  canSubmitBallot(round: VotingRound): boolean {
    const budget = round.votes_per_member ?? this.memberVoteBudget();
    const used = this.draftUsed(round);
    if (used < 1) return false;
    if (this.voteCountTable() || round.vote_only) return used === budget;
    return true;
  }

  castFor(round: VotingRound, participantId: string): void {
    if (!participantId || this.voteBusy() || round.status !== 'open') return;
    if (this.hasCastBallot(round)) {
      this.voteError.set(
        this.voteCountTable()
          ? 'You already cast your ballot in this competition.'
          : 'You already cast your ballot in this round.',
      );
      return;
    }
    this.voteBusy.set(true);
    this.voteError.set(null);
    const body =
      round.targets === 'entries' ? { entry: participantId } : { participant: participantId };
    this.api.castVote(this.competitionId, round.id, body).subscribe({
      next: (res) => {
        this.seedDraft(res.round, true);
        this.rounds.update((rows) => rows.map((row) => (row.id === round.id ? res.round : row)));
        this.voteBusy.set(false);
        const name = res.vote?.participant_name ?? 'entrant';
        void this.notify(`Voted for ${name}. Ballot locked.`, 'success');
      },
      error: (err: unknown) => {
        this.voteBusy.set(false);
        this.voteError.set(extractErrorMessage(err, 'Could not cast that vote.'));
      },
    });
  }

  closeRound(round: VotingRound): void {
    if (this.voteBusy() || round.status !== 'open') return;
    this.voteBusy.set(true);
    this.voteError.set(null);
    this.api.closeVotingRound(this.competitionId, round.id).subscribe({
      next: (updated) => {
        this.rounds.update((rows) => rows.map((row) => (row.id === round.id ? updated : row)));
        this.voteBusy.set(false);
        if (this.canScoreAdmin()) this.loadEntries();
        this.loadStandings(false);
        const hits = updated.milestones ?? [];
        if (hits.length) {
          this.playMilestones(hits);
          void this.notify(this.milestoneMessage(hits), 'success');
          return;
        }
        void this.notify('Round closed. Points added to the table.', 'success');
      },
      error: (err: unknown) => {
        this.voteBusy.set(false);
        this.voteError.set(extractErrorMessage(err, 'Could not close that round.'));
      },
    });
  }

  ngOnDestroy(): void {
    if (this.celebrationTimer) clearTimeout(this.celebrationTimer);
  }

  canSubmit(): boolean {
    if (this.isKpi()) {
      const people = [...this.kpiSelectedIds()];
      const categories = this.kpiSelectedCategories().filter(
        (row) => this.kpiCriterionQuantity(row.id) > 0,
      );
      if (!(people.length && categories.length && this.note.trim())) return false;
      return categories.every((category) =>
        this.awardWithinCeiling(this.kpiCriterionQuantity(category.id), category),
      );
    }
    if (this.roundMode()) {
      const category = this.selectedCategory();
      const scored = Object.entries(this.roundQuantities).some(([, value]) => Number(value));
      if (!(this.categoryId && this.note.trim() && scored)) return false;
      return Object.values(this.roundQuantities).every((value) => {
        const quantity = Number(value);
        if (!quantity) return true;
        return this.awardWithinCeiling(quantity, category);
      });
    }
    if (this.criteriaLeague()) {
      const quantity = Number(this.quantity);
      return Boolean(
        this.participantId &&
          this.categoryId &&
          this.note.trim() &&
          quantity &&
          this.awardWithinCeiling(quantity, this.selectedCategory()),
      );
    }
    return Boolean(this.homeId && this.awayId && this.homeId !== this.awayId && this.outcome);
  }

  submit(): void {
    if (!this.canSubmit() || this.busy()) return;
    const category = this.selectedCategory();
    const kpiMulti = this.isKpi();
    if (this.criteriaLeague()) {
      if (kpiMulti) {
        const over = this.kpiSelectedCategories().find((row) => {
          const quantity = this.kpiCriterionQuantity(row.id);
          return quantity && !this.awardWithinCeiling(quantity, row);
        });
        if (over) {
          const ceiling = this.awardCeilingFor(over);
          this.error.set(
            `An entry is above the Out of ${ceiling} limit for ${over.name}.`,
          );
          return;
        }
      } else if (category && this.roundMode()) {
        const over = Object.entries(this.roundQuantities).find(([, value]) => {
          const quantity = Number(value);
          return quantity && !this.awardWithinCeiling(quantity, category);
        });
        if (over) {
          const ceiling = this.awardCeilingFor(category);
          this.error.set(
            `An entry is above the Out of ${ceiling} limit for ${category.name}.`,
          );
          return;
        }
      } else if (category && !this.awardWithinCeiling(Number(this.quantity), category)) {
        const ceiling = this.awardCeilingFor(category);
        this.error.set(
          `This award is above the Out of ${ceiling} limit for ${category.name}.`,
        );
        return;
      }
    }
    this.busy.set(true);
    this.error.set(null);
    const selectedPeople = [...this.kpiSelectedIds()];
    const selectedCriteria = [...this.kpiSelectedCategoryIds()];

    if (kpiMulti) {
      const note = this.note.trim();
      const criteriaWithUnits = selectedCriteria.filter(
        (id) => this.kpiCriterionQuantity(id) > 0,
      );
      const evidence = this.evidencePayload();
      const requests = criteriaWithUnits.map((scoring_category) =>
        this.api.recordScoreAssist(this.competitionId, {
          kind: 'criterion_round',
          scoring_category,
          note,
          ...evidence,
          entries: selectedPeople.map((participant) => ({
            participant,
            quantity: this.kpiCriterionQuantity(scoring_category),
          })),
        }),
      );
      forkJoin(requests).subscribe({
        next: async (results) => {
          this.busy.set(false);
          this.note = '';
          this.clearEvidence();
          this.quantity = '1';
          this.kpiSelectedIds.set(new Set());
          this.kpiSelectedCategoryIds.set(new Set());
          this.kpiCriterionQuantities.set({});
          this.categoryId = '';
          const hits = results.flatMap((result) => result.milestones ?? []);
          if (hits.length) this.playMilestones(hits);
          const pending = results.some((result) => result.pending);
          const peopleLabel =
            selectedPeople.length === 1 ? '1 person' : `${selectedPeople.length} people`;
          const criteriaLabel =
            criteriaWithUnits.length === 1
              ? '1 criterion'
              : `${criteriaWithUnits.length} criteria`;
          const toast = await this.toasts.create({
            message: hits.length
              ? this.milestoneMessage(hits)
              : pending
                ? `Submitted for approval · ${peopleLabel} · ${criteriaLabel}.`
                : `Points added for ${peopleLabel} · ${criteriaLabel}.`,
            duration: hits.length ? 2800 : 1800,
            position: 'bottom',
            color: hits.length ? 'success' : undefined,
          });
          await toast.present();
          this.loadEntries();
          this.loadStandings(false);
        },
        error: async (err: unknown) => {
          this.busy.set(false);
          const message = extractErrorMessage(err, 'Could not record that score.');
          this.error.set(message);
          const toast = await this.toasts.create({
            message,
            duration: 3200,
            position: 'bottom',
            color: 'danger',
          });
          await toast.present();
        },
      });
      return;
    }

    const evidence = this.evidencePayload();
    const body = this.roundMode()
      ? {
          kind: 'criterion_round',
          scoring_category: this.categoryId,
          note: this.note.trim(),
          ...evidence,
          entries: Object.entries(this.roundQuantities)
            .filter(([, value]) => Number(value))
            .map(([participant, quantity]) => ({
              participant,
              quantity: Number(quantity),
            })),
        }
      : this.criteriaLeague()
        ? {
            kind: 'criterion',
            participant: this.participantId,
            scoring_category: this.categoryId,
            quantity: this.quantity,
            note: this.note.trim(),
            ...evidence,
          }
        : {
            kind: 'result',
            home: this.homeId,
            away: this.awayId,
            outcome: this.outcome,
            note: this.note.trim(),
          };

    this.api.recordScoreAssist(this.competitionId, body).subscribe({
      next: async (result) => {
        this.busy.set(false);
        this.note = '';
        this.clearEvidence();
        if (this.roundMode()) {
          this.roundQuantities = Object.fromEntries(
            Object.keys(this.roundQuantities).map((id) => [id, '']),
          );
        }
        const criteria = this.criteriaLeague();
        const hits = result.milestones ?? [];
        if (hits.length) this.playMilestones(hits);
        const awarded = Number(result.awarded ?? result.count ?? 0);
        if (criteria && !result.pending && !hits.length && !Number.isFinite(awarded)) {
          // Keep going — older responses may omit awarded.
        } else if (criteria && !result.pending && !hits.length && awarded === 0) {
          this.error.set(
            'Nothing was added to the table. Check that the criterion counts toward the table.',
          );
          const warn = await this.toasts.create({
            message: 'Nothing was added to the table.',
            duration: 2800,
            position: 'bottom',
            color: 'warning',
          });
          await warn.present();
          this.loadEntries();
          this.loadStandings(false);
          return;
        }
        const toast = await this.toasts.create({
          message: hits.length
            ? this.milestoneMessage(hits)
            : result.pending
              ? 'Submitted for organiser approval.'
              : criteria
                ? this.roundMode()
                  ? 'Round added to the table.'
                  : Number.isFinite(awarded) && awarded > 0
                    ? `Added ${awarded} points to the table.`
                    : 'Points added to the table.'
                : 'Score recorded.',
          duration: hits.length ? 2800 : 1800,
          position: 'bottom',
          color: hits.length ? 'success' : undefined,
        });
        await toast.present();
        this.loadEntries();
        this.loadStandings(false);
        if (!criteria) {
          const delay = hits.length ? 2200 : 0;
          setTimeout(() => {
            void this.router.navigate(competitionTabCommands(this.competitionId, 'standings'));
          }, delay);
        }
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        const message = extractErrorMessage(err, 'Could not record that score.');
        this.error.set(message);
        const toast = await this.toasts.create({
          message,
          duration: 3200,
          position: 'bottom',
          color: 'danger',
        });
        await toast.present();
      },
    });
  }

  private playMilestones(hits: PointsMilestoneHit[]): void {
    const latest = hits[hits.length - 1];
    const title =
      hits.length === 1
        ? this.milestoneBanner(latest)
        : `${latest.participant_name} · ${hits.length} milestones!`;
    if (this.celebrationTimer) clearTimeout(this.celebrationTimer);
    this.celebration.set(buildCelebrateMoment(title));
    this.celebrationTimer = setTimeout(() => this.celebration.set(null), 2600);
  }

  private milestoneBanner(hit: PointsMilestoneHit): string {
    const name = hit.milestone_name?.trim();
    const points = `${hit.milestone} pts`;
    if (name) return `${hit.participant_name} · ${name} · ${points}!`;
    return `${hit.participant_name} · ${points}!`;
  }

  private milestoneMessage(hits: PointsMilestoneHit[]): string {
    if (hits.length === 1) {
      const hit = hits[0];
      const name = hit.milestone_name?.trim();
      return name
        ? `${hit.participant_name} hit ${name} (${hit.milestone} pts)!`
        : `${hit.participant_name} hit ${hit.milestone} points!`;
    }
    const parts = hits.map((hit) => {
      const name = hit.milestone_name?.trim();
      return name ? `${name} (${hit.milestone})` : `${hit.milestone} pts`;
    });
    return `${hits[0].participant_name}: ${parts.join(' · ')} — fireworks!`;
  }

  /** Delete a logged score after a confirmation; the table is worked out again. */
  async confirmDelete(entry: ScoreAssistEntry): Promise<void> {
    const official = this.competition()?.settings_json?.['official_results'] === true;
    const alert = await this.alerts.create({
      header: 'Delete this score?',
      message: `${entry.participant_name} · ${entry.criterion}: ${this.trim(entry.awarded)} pts. The table is worked out again.`,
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
            this.deleteEntry(entry, reason || undefined);
            return true;
          },
        }],
    });
    await alert.present();
  }

  private deleteEntry(entry: ScoreAssistEntry, reason?: string): void {
    this.busy.set(true);
    this.api.deleteEvent(entry.fixture_id, entry.id, reason).subscribe({
      next: () => {
        this.busy.set(false);
        this.entries.update((rows) => rows.filter((row) => row.id !== entry.id));
        this.loadStandings(false);
        void this.notify('Score deleted. The table is updated.', 'success');
      },
      error: (err: unknown) => {
        this.busy.set(false);
        void this.notify(extractErrorMessage(err, 'Could not delete that score.'), 'danger');
      },
    });
  }

  private async notify(message: string, color: string): Promise<void> {
    const toast = await this.toasts.create({ message, color, duration: 2200, position: 'bottom' });
    await toast.present();
  }

  trim(value: string): string {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? String(parsed) : value;
  }
}
