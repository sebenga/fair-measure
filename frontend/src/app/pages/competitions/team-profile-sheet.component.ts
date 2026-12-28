import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AlertController, IonButton, IonIcon, IonSpinner, ToastController } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { calendarOutline, checkmarkCircle } from 'ionicons/icons';
import { concatMap, of, type Observable } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { extractErrorMessage } from '../../core/error-message';
import type {
  FormationSlot,
  Participant,
  ProfileSheetBody,
  ProfileSheetFixture,
  ProfileTeamSheet,
  RosterMember,
} from '../../core/models';
import { availabilityText, isUnavailable } from '../../core/player-status';
import { MatchDayComponent } from '../fixtures/match-day.component';

const KITS: Array<[string, string]> = [
  ['#c81e1e', '#fff'],
  ['#1d4ed8', '#fff'],
  ['#111827', '#fff'],
  ['#f8fafc', '#111827'],
  ['#15803d', '#fff'],
  ['#eab308', '#111827'],
  ['#7c3aed', '#fff'],
  ['#ea580c', '#fff'],
  ['#0f766e', '#fff'],
  ['#be185d', '#fff'],
];

interface PitchPlace {
  slot: FormationSlot;
  id: string;
  number: string;
}

interface Draft {
  formation: string;
  /** Slot index (or order when there are no slots) to player id. */
  starters: Record<number, string>;
  bench: string[];
  captain: string;
  numbers: Record<string, string>;
}

@Component({
  selector: 'fm-team-profile-sheet',
  standalone: true,
  imports: [DatePipe, RouterLink, IonButton, IonIcon, IonSpinner, MatchDayComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (data()?.enabled) {
      <section aria-label="Team sheet">
        <h3 class="fm-section-title">Team sheet</h3>
        <p class="hint">
          Build {{ team().name }}'s team sheet here with as many substitutes as you need, then link it to a
          fixture.
        </p>

        @if (subFixture(); as target) {
          @if (target.status === 'live' || !data()?.sheet) {
            <div class="sheet live">
              <div class="summary">
                <strong>
                  {{ target.status === 'live' ? 'Live now · ' : 'Next fixture · ' }}{{ fixtureLabel(target) }}
                </strong>
                <a
                  class="link"
                  [routerLink]="['/tabs/competitions', competitionId(), 'fixtures', target.fixture_id]"
                  [queryParams]="{ tab: 'lineups' }"
                >
                  Open fixture
                </a>
              </div>
              @for (key of [target.fixture_id]; track key) {
                <fm-match-day
                  [competitionId]="competitionId()"
                  [fixtureId]="target.fixture_id"
                  [status]="target.status"
                  [onlySide]="target.side_id"
                />
              }
            </div>
          }
        }

        <div class="sheet">
          @if (draft(); as d) {
            @if (formationKeys().length && !numbered()) {
              <label class="field">
                <span>Formation</span>
                <select aria-label="Formation" (change)="setFormation(value($event))">
                  @for (key of formationKeys(); track key) {
                    <option [value]="key" [selected]="d.formation === key">{{ key }}</option>
                  }
                </select>
              </label>
            }

            <h4>Starters ({{ starterIds().length }} of {{ starterLimit() || config()?.starters_required }})</h4>
            <p class="note">Tap a position on the pitch to choose who plays there.</p>
            <div class="pitch" role="group" aria-label="Starting formation">
              @for (row of pitchRows(); track $index) {
                <div class="pitch-row">
                  @for (place of row; track place.slot.index) {
                    <button
                      type="button"
                      class="shirt"
                      [class.picked]="activeSlot()?.index === place.slot.index"
                      [attr.aria-pressed]="activeSlot()?.index === place.slot.index"
                      [attr.aria-label]="
                        slotLabel(place.slot) + ' position ' + (place.slot.index + 1) + ': ' +
                        (place.id ? nameOf(place.id) : 'empty')
                      "
                      (click)="pickedSlot.set(place.slot.index)"
                    >
                      @if (place.id && d.captain === place.id) {
                        <i class="badge" aria-hidden="true">C</i>
                      }
                      <span
                        class="kit"
                        [class.hollow]="!place.id"
                        [style.--kit]="kit()[0]"
                        [style.--kit-ink]="kit()[1]"
                      >
                        {{ place.id ? place.number : '+' }}
                      </span>
                      <span class="tag">
                        <b>{{ place.id ? shortName(nameOf(place.id)) : 'Pick' }}</b>
                        <small>{{ slotLabel(place.slot) }}</small>
                      </span>
                    </button>
                  }
                </div>
              }
            </div>
            @if (activeSlot(); as slot) {
              @let id = d.starters[slot.index] || '';
              <div class="row picker">
                <span class="pos">{{ slotLabel(slot) }}</span>
                <select
                  [attr.aria-label]="'Starter ' + (slot.index + 1)"
                  (change)="setStarter(slot, value($event))"
                >
                  <option value="" [selected]="!id">Pick a player</option>
                  @for (player of starterChoices(id); track player.id) {
                    <option [value]="player.id" [selected]="id === player.id">{{ player.name }}</option>
                  }
                </select>
                @if (id) {
                  <input
                    class="num"
                    type="number"
                    min="0"
                    inputmode="numeric"
                    [attr.aria-label]="'Shirt number for ' + nameOf(id)"
                    [value]="d.numbers[id] ?? ''"
                    [disabled]="slot.number != null"
                    (input)="setNumber(id, value($event))"
                  />
                }
              </div>
            }
            @if (!slots().length && !starterLimit()) {
              <button type="button" class="link" (click)="addPosition()">Add starter position</button>
            }

            <h4>Substitutes ({{ d.bench.length }})</h4>
            <p class="note">No limit on substitutes.</p>
            <div class="rows subs">
              @for (id of d.bench; track id) {
                <div class="row">
                  <span class="pos">SUB</span>
                  <span class="who">{{ nameOf(id) }}</span>
                  <input
                    class="num"
                    type="number"
                    min="0"
                    inputmode="numeric"
                    [attr.aria-label]="'Shirt number for ' + nameOf(id)"
                    [value]="d.numbers[id] ?? ''"
                    (input)="setNumber(id, value($event))"
                  />
                  <button
                    type="button"
                    class="link danger"
                    [attr.aria-label]="'Remove ' + nameOf(id) + ' from substitutes'"
                    (click)="removeSub(id)"
                  >
                    Remove
                  </button>
                </div>
              }
            </div>
            @if (unpicked().length) {
              <div class="add-sub">
                <select aria-label="Add a substitute" (change)="addSub($event)">
                  <option value="" selected>Add a substitute</option>
                  @for (player of unpicked(); track player.id) {
                    <option [value]="player.id">{{ player.name }}</option>
                  }
                </select>
                @if (unpicked().length > 1) {
                  <button type="button" class="link" (click)="addAllSubs()">
                    Add all {{ unpicked().length }} remaining
                  </button>
                }
              </div>
            }

            @if (unavailable().length) {
              <ul class="out">
                @for (player of unavailable(); track player.id) {
                  <li>{{ player.name }} · {{ statusOf(player) }}</li>
                }
              </ul>
            }

            <label class="field">
              <span>Captain</span>
              <select aria-label="Captain" (change)="patch({ captain: value($event) })">
                <option value="" [selected]="!d.captain">No captain</option>
                @for (id of starterIds(); track id) {
                  <option [value]="id" [selected]="d.captain === id">{{ nameOf(id) }}</option>
                }
              </select>
            </label>

            <div class="actions">
              <ion-button size="small" fill="outline" [disabled]="busy()" (click)="autoFill()">Auto-fill</ion-button>
              <ion-button size="small" fill="clear" [disabled]="busy()" (click)="draft.set(null)">Cancel</ion-button>
              <ion-button size="small" [disabled]="busy()" (click)="save()">Save team sheet</ion-button>
            </div>
          } @else if (data()?.sheet; as sheet) {
            <div class="summary">
              <div>
                <strong>
                  {{ sheet.starters.length }} starters · {{ sheet.bench.length }}
                  {{ sheet.bench.length === 1 ? 'substitute' : 'substitutes' }}
                </strong>
                <small>
                  @if (sheet.formation && sheet.formation !== 'numbers') {
                    {{ sheet.formation }} ·
                  }
                  @if (sheet.captain) {
                    Captain {{ nameOf(sheet.captain) }} ·
                  }
                  Saved {{ sheet.updated_at | date: 'd MMM, HH:mm' }}
                </small>
              </div>
              <ion-button size="small" fill="outline" [disabled]="busy()" (click)="edit()">Edit</ion-button>
            </div>
            @if (subFixture(); as target) {
              <label class="field">
                <span>Substitutions for</span>
                <select aria-label="Fixture for substitutions" (change)="subFixtureId.set(value($event))">
                  @for (fixture of subFixtures(); track fixture.fixture_id) {
                    <option [value]="fixture.fixture_id" [selected]="fixture.fixture_id === target.fixture_id">
                      {{ fixture.status === 'live' ? 'Live · ' : '' }}{{ fixtureLabel(fixture) }}
                    </option>
                  }
                </select>
              </label>
              <p class="note">Tap a player to request a substitution. The referee approves it on the fixture.</p>
              @if (target.status !== 'live') {
                @for (key of [target.fixture_id]; track key) {
                  <fm-match-day
                    class="requests"
                    [competitionId]="competitionId()"
                    [fixtureId]="target.fixture_id"
                    [status]="target.status"
                    [onlySide]="target.side_id"
                    [requestsOnly]="true"
                  />
                }
              }
            } @else {
              <p class="note">Link this team sheet to a fixture to request substitutions from here.</p>
            }
            <div class="pitch" role="group" [attr.aria-label]="team().name + ' formation'">
              @for (row of pitchRows(); track $index) {
                <div class="pitch-row">
                  @for (place of row; track place.slot.index) {
                    <button
                      type="button"
                      class="shirt"
                      [disabled]="!place.id"
                      [title]="place.id ? nameOf(place.id) : 'Empty'"
                      [attr.aria-label]="place.id ? 'Substitution for ' + nameOf(place.id) : 'Empty position'"
                      (click)="substitute(place.id)"
                    >
                      @if (place.id && sheet.captain === place.id) {
                        <i class="badge" aria-label="Captain">C</i>
                      }
                      <span
                        class="kit"
                        [class.hollow]="!place.id"
                        [style.--kit]="kit()[0]"
                        [style.--kit-ink]="kit()[1]"
                      >
                        {{ place.id ? place.number : '–' }}
                      </span>
                      <span class="tag">
                        <b>{{ place.id ? shortName(nameOf(place.id)) : 'Empty' }}</b>
                        <small>{{ slotLabel(place.slot) }}</small>
                      </span>
                    </button>
                  }
                </div>
              }
            </div>
            <h4>Substitutes</h4>
            <div class="bench-row">
              @for (row of sheet.bench; track row.player) {
                <button
                  type="button"
                  class="shirt bench-shirt"
                  [title]="nameOf(row.player)"
                  [attr.aria-label]="'Substitution for ' + nameOf(row.player)"
                  (click)="substitute(row.player)"
                >
                  <span class="kit slim" [style.--kit]="kit()[0]" [style.--kit-ink]="kit()[1]">{{ row.number }}</span>
                  <span class="tag"><b>{{ shortName(nameOf(row.player)) }}</b></span>
                </button>
              } @empty {
                <p class="note">No substitutes named.</p>
              }
            </div>
          } @else {
            <div class="summary">
              <span class="note">
                @if (available().length) {
                  No team sheet yet.
                } @else {
                  Add players to this team to build a team sheet.
                }
              </span>
              <ion-button size="small" [disabled]="!available().length" (click)="edit()">Create team sheet</ion-button>
            </div>
          }

          @if (readiness(); as message) {
            <p class="warn">{{ message }}</p>
          }
          @for (warning of data()?.warnings ?? []; track warning) {
            <p class="warn">{{ warning }}</p>
          }

          <div class="fixtures">
            <h4>Link to a fixture</h4>
            @if (fixtures().length) {
              <p class="note">Pick one of {{ team().name }}'s fixtures to link this team sheet.</p>
              <div class="fixture-grid" role="group" aria-label="Team fixtures">
                @for (fixture of fixtures(); track fixture.fixture_id) {
                  <button
                    type="button"
                    class="fixture-tile"
                    [class.linked-tile]="fixture.linked"
                    [class.picked]="pickedFixture() === fixture.fixture_id"
                    [attr.aria-pressed]="pickedFixture() === fixture.fixture_id"
                    [attr.aria-label]="fixtureLabel(fixture) + (fixture.linked ? ', linked' : '')"
                    [title]="fixtureLabel(fixture)"
                    (click)="pickFixture(fixture.fixture_id)"
                  >
                    <span class="fixture-icon">
                      <ion-icon
                        [name]="fixture.linked ? 'checkmark-circle' : 'calendar-outline'"
                        aria-hidden="true"
                      />
                      <b>{{ opponentInitials(fixture) }}</b>
                    </span>
                    <span class="fixture-date">
                      @if (fixture.scheduled_at) {
                        {{ fixture.scheduled_at | date: 'd MMM' }}
                      } @else if (fixture.round_number) {
                        R{{ fixture.round_number }}
                      } @else {
                        TBD
                      }
                    </span>
                  </button>
                }
              </div>
              @if (selectedFixture(); as fixture) {
                <div class="linked">
                  <div class="fixture-detail">
                    <a
                      [routerLink]="['/tabs/competitions', competitionId(), 'fixtures', fixture.fixture_id]"
                      [queryParams]="{ tab: 'lineups' }"
                    >
                      {{ fixtureLabel(fixture) }}
                    </a>
                    <small>
                      @if (fixture.linked) {
                        Linked to this team sheet
                      } @else if (fixture.has_lineup) {
                        Already has a team sheet
                      } @else {
                        No team sheet yet
                      }
                    </small>
                  </div>
                  @if (fixture.linked) {
                    <button type="button" class="link danger" [disabled]="busy()" (click)="unlink(fixture)">
                      Unlink
                    </button>
                  } @else if (fixture.can_link) {
                    <ion-button size="small" [disabled]="busy() || !(draft() || data()?.sheet)" (click)="link()">
                      {{ draft() ? 'Save and link' : 'Link' }}
                    </ion-button>
                  }
                </div>
                @if (!fixture.linked && !draft() && !data()?.sheet) {
                  <p class="note">Create a team sheet before linking it to this fixture.</p>
                }
              }
              @if (linked().length) {
                <p class="note">
                  {{ linked().length }} linked. Saving changes updates linked fixtures that have not kicked off.
                </p>
              }
            } @else {
              <p class="note">{{ team().name }} has no upcoming fixtures to link.</p>
            }
          </div>
          @if (busy()) {
            <ion-spinner name="crescent" class="spinner" />
          }
        </div>
      </section>
    }
  `,
  styles: `
    .hint {
      margin: 0 32px 12px;
      font-size: 0.85rem;
      line-height: 1.45;
      color: var(--ion-color-medium);
    }
    .sheet {
      position: relative;
      display: grid;
      gap: 10px;
      margin: 0 16px 16px;
      padding: 12px;
      border: 1px solid var(--ion-color-step-150, #e4e6ea);
      border-radius: 12px;
      background: var(--fm-surface, var(--ion-background-color, #fff));
      font-size: 0.86rem;
    }
    h4 {
      margin: 4px 0 0;
      font-size: 0.8rem;
      font-weight: 700;
    }
    .note {
      margin: 0;
      color: var(--ion-color-medium);
      font-size: 0.78rem;
    }
    .warn {
      margin: 0;
      color: var(--ion-color-warning-shade, #a16207);
      font-size: 0.78rem;
    }
    .field {
      display: grid;
      gap: 4px;
      font-size: 0.78rem;
      font-weight: 650;
      color: var(--ion-color-medium);
    }
    select,
    input {
      min-width: 0;
      min-height: 32px;
      padding: 4px 8px;
      border: 1px solid var(--ion-color-step-200, #d7d8da);
      border-radius: 8px;
      background: var(--ion-background-color, #fff);
      color: var(--ion-text-color);
      font: inherit;
      font-size: 0.84rem;
      font-weight: 500;
    }
    .rows {
      display: grid;
      gap: 4px;
    }
    .subs {
      max-height: 220px;
      overflow: auto;
      padding-right: 8px;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .row select,
    .who,
    .add-sub select {
      flex: 1 1 auto;
      min-width: 0;
    }
    .who {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pos {
      flex: 0 0 34px;
      color: var(--ion-color-medium);
      font-size: 0.7rem;
      font-weight: 700;
    }
    .num {
      flex: 0 0 56px;
      width: 56px;
    }
    .add-sub,
    .summary,
    .linked {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .add-sub select {
      flex-basis: 160px;
    }
    .summary small {
      display: block;
      margin-top: 2px;
      color: var(--ion-color-medium);
      font-size: 0.75rem;
    }
    .link {
      justify-self: start;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--ion-color-primary);
      font: inherit;
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;
    }
    .link.danger {
      color: var(--ion-color-danger);
    }
    .link:disabled {
      opacity: 0.45;
    }
    .out {
      margin: 0;
      padding-left: 16px;
      color: var(--ion-color-danger);
      font-size: 0.75rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 4px;
    }
    ion-button {
      margin: 0;
    }
    a.link {
      text-decoration: none;
    }
    .requests {
      display: contents;
    }
    button.shirt:disabled {
      cursor: default;
      opacity: 1;
    }
    .pitch {
      display: grid;
      gap: 12px;
      padding: 16px 8px 18px;
      border-radius: 18px;
      background:
        radial-gradient(circle at 50% 50%, rgb(255 255 255 / 10%) 0 18%, transparent 19%),
        linear-gradient(#2f8f46, #1f6b34 48%, #2f8f46);
      box-shadow: inset 0 0 0 3px rgb(255 255 255 / 18%);
      color: #fff;
    }
    .pitch-row {
      display: flex;
      justify-content: center;
      align-items: flex-start;
      gap: 6px;
    }
    .shirt {
      position: relative;
      display: grid;
      justify-items: center;
      gap: 4px;
      flex: 0 1 76px;
      min-width: 0;
      padding: 0;
      border: 0;
      background: none;
      color: #fff;
      font: inherit;
    }
    button.shirt {
      cursor: pointer;
    }
    .kit {
      display: grid;
      place-items: center;
      width: min(48px, 100%);
      height: 52px;
      border-radius: 10px 10px 14px 14px;
      background: var(--kit, #1d4ed8);
      color: var(--kit-ink, #fff);
      font-size: 0.95rem;
      font-weight: 800;
      line-height: 1;
      box-shadow: 0 6px 14px rgb(0 0 0 / 25%);
    }
    .kit.slim {
      width: 40px;
      height: 44px;
      font-size: 0.85rem;
    }
    .kit.hollow {
      background: transparent;
      color: #fff;
      border: 2px dashed rgb(255 255 255 / 70%);
      box-shadow: none;
    }
    .shirt.picked .kit {
      outline: 3px solid #f5c400;
      outline-offset: 2px;
    }
    .tag {
      display: grid;
      width: 100%;
      min-width: 0;
      padding: 3px 4px 4px;
      border-radius: 8px;
      background: rgb(15 23 42 / 82%);
      color: #fff;
      text-align: center;
    }
    .tag b,
    .tag small {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      line-height: 1.2;
    }
    .tag b {
      font-size: 0.68rem;
    }
    .tag small {
      font-size: 0.58rem;
      opacity: 0.85;
    }
    .badge {
      position: absolute;
      top: -4px;
      right: 6px;
      display: grid;
      place-items: center;
      width: 18px;
      height: 18px;
      border-radius: 999px;
      background: #f5c400;
      color: #111;
      font-size: 0.62rem;
      font-weight: 800;
      font-style: normal;
    }
    .picker {
      padding: 8px;
      border-radius: 10px;
      background: var(--ion-color-step-50, #f5f6f8);
    }
    .bench-row {
      display: flex;
      gap: 8px;
      overflow-x: auto;
      padding: 4px 0 8px;
    }
    .bench-shirt {
      flex: 0 0 84px;
    }
    @media (max-width: 560px) {
      .pitch {
        gap: 10px;
        padding: 12px 4px 14px;
      }
      .pitch-row {
        gap: 3px;
      }
      .kit {
        width: min(38px, 100%);
        height: 42px;
        font-size: 0.82rem;
      }
      .tag {
        padding: 2px;
      }
      .tag b {
        font-size: 0.58rem;
      }
      .badge {
        right: 0;
        width: 15px;
        height: 15px;
      }
    }
    .fixtures {
      display: grid;
      gap: 6px;
      padding-top: 8px;
      border-top: 1px solid var(--ion-color-step-100, #eef0f3);
    }
    .linked a {
      color: var(--ion-color-primary);
      font-weight: 600;
      text-decoration: none;
    }
    .fixture-grid {
      display: grid;
      grid-template-columns: repeat(10, minmax(0, 1fr));
      gap: 8px 6px;
    }
    .fixture-tile {
      display: grid;
      justify-items: center;
      gap: 2px;
      min-width: 0;
      padding: 0;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .fixture-icon {
      position: relative;
      display: grid;
      place-items: center;
      width: 100%;
      max-width: 52px;
      aspect-ratio: 1;
      border: 1.5px solid var(--ion-color-step-150, #e4e6ea);
      border-radius: 12px;
      background: var(--ion-color-step-50, #f5f6f8);
      color: var(--ion-color-primary);
    }
    .fixture-icon ion-icon {
      margin-bottom: 7px;
      font-size: clamp(12px, 2vw, 18px);
    }
    .fixture-icon b {
      position: absolute;
      bottom: 2px;
      font-size: 0.55rem;
      line-height: 1;
    }
    .fixture-date {
      max-width: 100%;
      overflow: hidden;
      color: var(--ion-color-medium);
      font-size: 0.62rem;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .linked-tile .fixture-icon {
      border-color: var(--ion-color-success, #2dd36f);
      background: color-mix(in srgb, var(--ion-color-success, #2dd36f) 14%, transparent);
      color: var(--ion-color-success-shade, #1f8a4c);
    }
    .fixture-tile.picked .fixture-icon {
      border-color: var(--ion-color-primary);
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--ion-color-primary) 30%, transparent);
    }
    .fixture-detail small {
      display: block;
      color: var(--ion-color-medium);
      font-size: 0.75rem;
    }
    @media (max-width: 560px) {
      .fixture-grid {
        gap: 6px 3px;
      }
      .fixture-icon {
        border-radius: 8px;
      }
      .fixture-icon ion-icon {
        margin-bottom: 0;
        font-size: 14px;
      }
      .fixture-icon b {
        display: none;
      }
      .fixture-date {
        font-size: 0.5rem;
        line-height: 1.1;
        text-align: center;
        white-space: normal;
      }
    }
    .spinner {
      position: absolute;
      top: 8px;
      right: 8px;
      width: 18px;
      height: 18px;
    }
  `,
})
export class TeamProfileSheetComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  readonly competitionId = input.required<string>();
  readonly team = input.required<Participant>();

  readonly data = signal<ProfileTeamSheet | null>(null);
  readonly draft = signal<Draft | null>(null);
  readonly busy = signal(false);
  readonly pickedFixture = signal('');
  readonly pickedSlot = signal(0);
  readonly kit = computed(() => {
    const id = this.team().id;
    let hash = 0;
    for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
    return KITS[hash % KITS.length];
  });
  private readonly extraPositions = signal(0);
  readonly statusOf = availabilityText;

  readonly config = computed(() => this.data()?.config ?? null);
  readonly numbered = computed(() => !!this.config()?.number_layout);
  readonly formationKeys = computed(() => (this.data()?.formations ?? []).map((item) => item.key));
  readonly starterLimit = computed(() => Number(this.config()?.starters) || 0);

  private readonly roster = computed(() => this.team().roster.filter((member) => member.is_active !== false));
  private readonly byId = computed(() => new Map(this.roster().map((member) => [member.id, member])));
  readonly available = computed(() => this.roster().filter((member) => !isUnavailable(member)));
  readonly unavailable = computed(() => {
    const ok = new Set(this.available().map((member) => member.id));
    return this.roster().filter((member) => !ok.has(member.id));
  });

  readonly slots = computed<FormationSlot[]>(() => {
    const formation = this.draft()?.formation;
    return (this.data()?.formations ?? []).find((item) => item.key === formation)?.slots ?? [];
  });
  readonly positions = computed<FormationSlot[]>(() => {
    if (this.slots().length) return this.slots();
    const used = Object.keys(this.draft()?.starters ?? {}).map(Number);
    const count =
      this.starterLimit() ||
      Math.max(
        this.config()?.starters_required ?? 1,
        this.extraPositions(),
        ...used.map((index) => index + 1),
      );
    return Array.from({ length: count }, (_, index) => ({
      index,
      row: 0,
      column: 0,
      columns: 1,
      label: String(index + 1),
    }));
  });
  readonly activeSlot = computed(() => {
    const positions = this.positions();
    return positions.find((slot) => slot.index === this.pickedSlot()) ?? positions[0] ?? null;
  });
  /** The formation drawn on the pitch, attackers at the top. */
  readonly pitchRows = computed<PitchPlace[][]>(() => {
    const draft = this.draft();
    const sheet = this.data()?.sheet;
    let places: PitchPlace[];
    if (draft) {
      const slots = this.slots().length ? this.slots() : this.layout(this.positions().length);
      places = slots.map((slot) => {
        const id = draft.starters[slot.index] || '';
        return { slot, id, number: id ? (draft.numbers[id] ?? '') : '' };
      });
    } else if (sheet) {
      const shaped = (this.data()?.formations ?? []).find((item) => item.key === sheet.formation)?.slots ?? [];
      const slots = shaped.length ? shaped : this.layout(Math.max(sheet.starters.length, this.starterLimit()));
      const bySlot = new Map<number, (typeof sheet.starters)[number]>();
      const loose: typeof sheet.starters = [];
      for (const row of sheet.starters) {
        if (shaped.length && row.slot != null && slots.some((slot) => slot.index === row.slot)) {
          bySlot.set(row.slot, row);
        } else {
          loose.push(row);
        }
      }
      places = slots.map((slot) => {
        const row = bySlot.get(slot.index) ?? loose.shift();
        return { slot, id: row?.player ?? '', number: row ? String(row.number) : '' };
      });
    } else {
      return [];
    }
    const rows = new Map<number, PitchPlace[]>();
    for (const place of places) rows.set(place.slot.row, [...(rows.get(place.slot.row) ?? []), place]);
    return [...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, row]) => row);
  });
  readonly starterIds = computed(() => {
    const starters = this.draft()?.starters ?? {};
    return Object.keys(starters)
      .map(Number)
      .sort((a, b) => a - b)
      .map((index) => starters[index])
      .filter(Boolean);
  });
  readonly unpicked = computed(() => {
    const taken = new Set([...this.starterIds(), ...(this.draft()?.bench ?? [])]);
    return this.available().filter((member) => !taken.has(member.id));
  });

  readonly linked = computed(() => (this.data()?.fixtures ?? []).filter((fixture) => fixture.linked));
  readonly linkable = computed(() =>
    (this.data()?.fixtures ?? []).filter((fixture) => fixture.can_link && !fixture.linked),
  );

  readonly readiness = computed(() => {
    const config = this.config();
    const sheet = this.data()?.sheet;
    const draft = this.draft();
    if (!config || (!draft && !sheet)) return '';
    const starters = draft ? this.starterIds().length : (sheet?.starters.length ?? 0);
    const bench = draft ? draft.bench.length : (sheet?.bench.length ?? 0);
    if (starters < config.starters_required) {
      return `Name at least ${config.starters_required} starters before linking to a fixture.`;
    }
    if (starters + bench < config.min_personnel) {
      return `Name at least ${config.min_personnel} players before linking to a fixture.`;
    }
    return '';
  });

  readonly fixtures = computed(() =>
    (this.data()?.fixtures ?? []).filter((fixture) => fixture.linked || fixture.can_link),
  );
  readonly selectedFixture = computed(
    () => this.fixtures().find((fixture) => fixture.fixture_id === this.pickedFixture()) ?? null,
  );

  readonly subFixtureId = signal('');
  private readonly matchDay = viewChild(MatchDayComponent);
  readonly subFixtures = computed(() => this.data()?.substitution_fixtures ?? []);
  readonly subFixture = computed(() => {
    const fixtures = this.subFixtures();
    const chosen = this.subFixtureId();
    const picked = this.pickedFixture();
    return (
      fixtures.find((fixture) => fixture.fixture_id === chosen) ??
      fixtures.find((fixture) => fixture.status === 'live') ??
      fixtures.find((fixture) => fixture.fixture_id === picked) ??
      fixtures[0] ??
      null
    );
  });

  substitute(playerId: string): void {
    if (!playerId) return;
    if (!this.subFixture()) {
      void this.toast('Link this team sheet to a fixture before requesting a substitution.', 'warning');
      return;
    }
    this.matchDay()?.requestFor(playerId, this.nameOf(playerId));
  }

  pickFixture(id: string): void {
    this.pickedFixture.set(this.pickedFixture() === id ? '' : id);
  }

  opponentInitials(fixture: ProfileSheetFixture): string {
    const name = fixture.opponent || fixture.label || '?';
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('');
  }

  constructor() {
    addIcons({ calendarOutline, checkmarkCircle });
  }

  ngOnInit(): void {
    this.api.profileTeamSheet(this.competitionId(), this.team().id).subscribe({
      next: (data) => {
        this.data.set(data);
        const requested = this.route.snapshot.queryParamMap.get('sheet');
        if (!requested || !data.enabled) return;
        if (this.fixtures().some((fixture) => fixture.fixture_id === requested)) {
          this.pickedFixture.set(requested);
        }
        if (!data.sheet && this.available().length) this.edit();
        setTimeout(() => this.host.nativeElement.scrollIntoView({ block: 'start', behavior: 'smooth' }), 600);
      },
      error: () => this.data.set(null),
    });
  }

  value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  nameOf(id: string): string {
    return this.byId().get(id)?.name ?? 'Former player';
  }

  shortName(name: string): string {
    const parts = name.trim().split(/\s+/);
    if (parts.length < 2) return name;
    return `${parts[0].charAt(0).toUpperCase()}. ${parts[parts.length - 1]}`;
  }

  /** A simple shape for sheets without a set formation. */
  private layout(count: number): FormationSlot[] {
    const shapes: Record<number, number[]> = {
      5: [2, 2],
      6: [2, 2, 1],
      7: [2, 3, 1],
      8: [3, 3, 1],
      9: [3, 3, 2],
      10: [4, 3, 2],
      11: [4, 3, 3],
    };
    let shape = shapes[count];
    if (!shape) {
      shape = [];
      for (let left = count - 1; left > 0; left -= 4) shape.push(Math.min(4, left));
    }
    const slots: FormationSlot[] = [];
    [count > 0 ? 1 : 0, ...shape].forEach((width, row) => {
      for (let column = 0; column < width; column += 1) {
        const index = slots.length;
        slots.push({ index, row, column, columns: width, label: String(index + 1) });
      }
    });
    return slots;
  }

  slotLabel(slot: FormationSlot): string {
    if (slot.number != null) return `#${slot.number}`;
    return slot.label || String(slot.index + 1);
  }

  fixtureLabel(fixture: ProfileSheetFixture): string {
    const who = fixture.opponent ? `vs ${fixture.opponent}` : fixture.label || 'Fixture';
    const when = fixture.scheduled_at
      ? new Date(fixture.scheduled_at).toLocaleString(undefined, {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })
      : fixture.round_number
        ? `Round ${fixture.round_number}`
        : fixture.label;
    return when && when !== who ? `${who} · ${when}` : who;
  }

  starterChoices(current: string): RosterMember[] {
    const taken = new Set(this.starterIds());
    return this.available().filter((member) => member.id === current || !taken.has(member.id));
  }

  edit(): void {
    const sheet = this.data()?.sheet;
    const ok = new Set(this.available().map((member) => member.id));
    const keys = this.formationKeys();
    const formation = sheet?.formation && keys.includes(sheet.formation) ? sheet.formation : (keys[0] ?? '');
    const starters: Record<number, string> = {};
    const numbers: Record<string, string> = {};
    (sheet?.starters ?? [])
      .filter((row) => ok.has(row.player))
      .forEach((row, index) => {
        starters[row.slot ?? index] = row.player;
        numbers[row.player] = String(row.number);
      });
    const bench = (sheet?.bench ?? []).filter((row) => ok.has(row.player)).map((row) => {
      numbers[row.player] = String(row.number);
      return row.player;
    });
    const captain = sheet?.captain && Object.values(starters).includes(sheet.captain) ? sheet.captain : '';
    this.extraPositions.set(0);
    this.pickedSlot.set(0);
    this.draft.set({ formation, starters, bench, captain, numbers });
  }

  patch(change: Partial<Draft>): void {
    const draft = this.draft();
    if (!draft) return;
    const next = { ...draft, ...change };
    if (next.captain && !Object.values(next.starters).includes(next.captain)) next.captain = '';
    this.draft.set(next);
  }

  setFormation(formation: string): void {
    const ids = this.starterIds();
    const starters: Record<number, string> = {};
    ids.forEach((id, index) => (starters[index] = id));
    this.patch({ formation, starters });
  }

  addPosition(): void {
    this.extraPositions.set(this.positions().length + 1);
  }

  setStarter(slot: FormationSlot, id: string): void {
    const draft = this.draft();
    if (!draft) return;
    const starters = { ...draft.starters };
    const numbers = { ...draft.numbers };
    const previous = starters[slot.index];
    if (previous) delete numbers[previous];
    if (!id) {
      delete starters[slot.index];
      this.patch({ starters, numbers });
      return;
    }
    starters[slot.index] = id;
    const kept = numbers[id];
    delete numbers[id];
    numbers[id] = String(slot.number ?? (kept || this.freeNumber(numbers, id)));
    this.patch({ starters, numbers, bench: draft.bench.filter((item) => item !== id) });
  }

  addSub(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const id = select.value;
    select.value = '';
    if (id) this.pushSubs([id]);
  }

  addAllSubs(): void {
    this.pushSubs(this.unpicked().map((member) => member.id));
  }

  private pushSubs(ids: string[]): void {
    const draft = this.draft();
    if (!draft) return;
    const numbers = { ...draft.numbers };
    for (const id of ids) numbers[id] = String(this.freeNumber(numbers, id, true));
    this.patch({ bench: [...draft.bench, ...ids], numbers });
  }

  removeSub(id: string): void {
    const draft = this.draft();
    if (!draft) return;
    const numbers = { ...draft.numbers };
    delete numbers[id];
    this.patch({ bench: draft.bench.filter((item) => item !== id), numbers });
  }

  setNumber(id: string, number: string): void {
    const draft = this.draft();
    if (draft) this.patch({ numbers: { ...draft.numbers, [id]: number } });
  }

  private freeNumber(numbers: Record<string, string>, id: string, sub = false): number {
    const taken = new Set(Object.values(numbers).filter((value) => value.trim()).map(Number));
    const reserved = new Set(this.numbered() ? (this.config()?.starter_numbers ?? []) : []);
    const free = (value: number) => !taken.has(value) && !(sub && reserved.has(value));
    const own = this.byId().get(id)?.number;
    if (own != null && free(own)) return own;
    if (sub) {
      const preferred = (this.config()?.bench_numbers ?? []).find(free);
      if (preferred != null) return preferred;
    }
    const used = new Set(
      this.roster()
        .filter((member) => member.id !== id && member.number != null && !(member.id in numbers))
        .map((member) => member.number as number),
    );
    let next = 1;
    while (!free(next) || used.has(next)) next += 1;
    return next;
  }

  autoFill(): void {
    const draft = this.draft();
    if (!draft) return;
    const starters = { ...draft.starters };
    const numbers = { ...draft.numbers };
    const free = this.available()
      .map((member) => member.id)
      .filter((id) => !Object.values(starters).includes(id));
    for (const slot of this.positions()) {
      if (starters[slot.index] || !free.length) continue;
      const id = free.shift() as string;
      starters[slot.index] = id;
      delete numbers[id];
      numbers[id] = String(slot.number ?? this.freeNumber(numbers, id));
    }
    for (const id of free) {
      if (!numbers[id]) numbers[id] = String(this.freeNumber(numbers, id, true));
    }
    this.patch({ starters, bench: free, numbers });
  }

  private body(): ProfileSheetBody | null {
    const draft = this.draft();
    if (!draft) return null;
    const named = [...this.starterIds(), ...draft.bench];
    const values = named.map((id) => (draft.numbers[id] ?? '').trim());
    if (values.some((value) => !value)) {
      void this.toast('Give every player on the team sheet a shirt number.', 'danger');
      return null;
    }
    const parsed = values.map(Number);
    if (parsed.some((value) => !Number.isInteger(value) || value < 0)) {
      void this.toast('Shirt numbers are whole numbers.', 'danger');
      return null;
    }
    if (new Set(parsed).size !== parsed.length) {
      void this.toast('Two players have the same shirt number.', 'danger');
      return null;
    }
    const slotted = this.slots().length > 0;
    return {
      formation: draft.formation,
      captain: draft.captain || null,
      starters: this.positions()
        .filter((slot) => draft.starters[slot.index])
        .map((slot) => {
          const player = draft.starters[slot.index];
          return { player, slot: slotted ? slot.index : null, number: Number(draft.numbers[player]) };
        }),
      bench: draft.bench.map((player) => ({ player, number: Number(draft.numbers[player]) })),
    };
  }

  save(): void {
    const body = this.body();
    if (!body || this.busy()) return;
    this.run(this.api.saveProfileTeamSheet(this.competitionId(), this.team().id, body), 'Team sheet saved.');
  }

  async link(): Promise<void> {
    const fixture = this.linkable().find((item) => item.fixture_id === this.pickedFixture());
    if (!fixture || this.busy()) return;
    if (this.readiness()) {
      void this.toast(this.readiness(), 'danger');
      return;
    }
    const body = this.draft() ? this.body() : null;
    if (this.draft() && !body) return;
    if (fixture.has_lineup) {
      const alert = await this.alerts.create({
        header: 'Replace the fixture team sheet?',
        message: `${this.fixtureLabel(fixture)} already has a team sheet. Linking replaces it with this one.`,
        buttons: [
          { text: 'Cancel', role: 'cancel' },
          { text: 'Replace', role: 'confirm' },
        ],
      });
      await alert.present();
      if ((await alert.onDidDismiss()).role !== 'confirm') return;
    }
    const competitionId = this.competitionId();
    const teamId = this.team().id;
    const saved: Observable<unknown> = body
      ? this.api.saveProfileTeamSheet(competitionId, teamId, body).pipe(
          concatMap((data) => {
            this.data.set(data);
            this.draft.set(null);
            return of(data);
          }),
        )
      : of(null);
    this.run(
      saved.pipe(concatMap(() => this.api.linkProfileTeamSheet(competitionId, teamId, fixture.fixture_id))),
      `Linked to ${this.fixtureLabel(fixture)}.`,
    );
  }

  unlink(fixture: ProfileSheetFixture): void {
    if (this.busy()) return;
    this.run(
      this.api.unlinkProfileTeamSheet(this.competitionId(), this.team().id, fixture.fixture_id),
      'Fixture unlinked. Its team sheet stays on the fixture.',
      false,
    );
  }

  private run(request: Observable<ProfileTeamSheet>, success: string, closeEditor = true): void {
    this.busy.set(true);
    request.subscribe({
      next: (data) => {
        this.busy.set(false);
        this.data.set(data);
        this.matchDay()?.reload();
        if (closeEditor) this.draft.set(null);
        void this.toast(success, 'success');
      },
      error: (err: unknown) => {
        this.busy.set(false);
        void this.toast(extractErrorMessage(err, 'Could not update the team sheet.'), 'danger');
      },
    });
  }

  private async toast(message: string, color: string): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 2800, color, position: 'bottom' });
    await toast.present();
  }
}
