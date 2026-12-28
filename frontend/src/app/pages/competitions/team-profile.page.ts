import { CompetitionNavComponent } from './competition-nav.component';
import { TeamProfileSheetComponent } from './team-profile-sheet.component';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AlertController, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList, IonNote, IonSearchbar, IonSpinner, IonTextarea, IonTitle, IonToolbar, ToastController, IonBackButton } from '@ionic/angular/standalone';
import { concatMap, forkJoin, from, of } from 'rxjs';
import { catchError, toArray } from 'rxjs/operators';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { inspectEntrantCsv } from '../../core/entrant-names';
import { extractErrorMessage } from '../../core/error-message';
import type {
  Availability,
  CompetitionDetail,
  Membership,
  Participant,
  ProfileSummary,
  RosterMember,
  TeamPick,
} from '../../core/models';
import { AVAILABILITY_LABELS, availabilityText, isUnavailable } from '../../core/player-status';
import { squadSizeOf } from '../../core/models';


import { dobFromZaId, scanIdentityDocument } from '../../core/document-scan';
import { BackHrefPipe } from '../../shared/back-href.pipe';

@Component({
  selector: 'fm-team-profile',
  standalone: true,
  imports: [CompetitionNavComponent, TeamProfileSheetComponent, BackHrefPipe, IonBackButton,
    FormsModule,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonButtons, IonTitle,
    IonContent,
    IonList,
    IonItem,
    IonLabel,
    IonInput,
    IonTextarea,
    IonButton,
    IonIcon,
    IonNote,
    IonSearchbar,
    IonSpinner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header translucent="true">
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button [defaultHref]="(backHref()) | backHref" />
        </ion-buttons>
        <ion-title>{{ team()?.name || 'Team' }}</ion-title>
      </ion-toolbar>
      <fm-competition-nav subpage active="" />
    </ion-header>

    <ion-content>
      @if (loading()) {
        <div class="centered"><ion-spinner name="crescent" /></div>
      } @else if (team(); as current) {
        <div class="identity" [class.below-min]="belowSquadMinimum()">
          <div class="mark" aria-hidden="true">{{ initials(current.name) }}</div>
          <h2>{{ current.name }}</h2>
          <p>
            Team
            @if (belowSquadMinimum()) {
              · below {{ squadSize() }}-player minimum
            }
          </p>
        </div>

        @if (current.kind !== 'team') {
          <p class="hint">This entrant is not a team. Name a team from Setup, then pick profiles here.</p>
        } @else {
          <h3 class="fm-section-title">Members ({{ current.roster.length }})</h3>
          @if (usesHandicap()) {
            <p class="hint">
              Team handicap: <strong>{{ teamHandicap() }}</strong>. Each player runs from
              {{ handicapRange().min }} to +{{ handicapRange().max }}. The lower team starts each match
              with the difference as goals.
            </p>
          }
          <p class="hint">
            @if (teamEntry() && !entryOpen()) {
              Name every team on Setup first. Picking and drafting start after the list is complete.
            } @else if (teamEntry() === 'draft') {
              Players join through the draft. A team needs at least {{ squadSize() }} to start. A drafted
              player is on the team straight away. Add more later if the team grows.
            } @else if (teamEntry() === 'pick') {
              Players join the team as soon as you pick them. They must accept before they can be named on a
              team sheet. A team needs at least {{ squadSize() }} accepted to start. Decline removes them.
            } @else {
              Players join the team as soon as you pick them. They must accept before they can be named on a
              team sheet; declining removes them. Someone already on a team stays unavailable.
            }
          </p>

          @if (current.roster.length === 0) {
            <div class="fm-empty">
              <ion-icon name="people-outline" aria-hidden="true" />
              <h3>No members yet</h3>
              <p>
                @if (teamEntry() && !entryOpen()) {
                  Finish naming the teams on Setup, then start
                  {{ teamEntry() === 'pick' ? 'picking' : 'the draft' }}.
                } @else if (teamEntry() === 'draft') {
                  Draft profiles onto this team from Setup, or add them here. A team needs at least
                  {{ squadSize() }} to start, and you can add more than that.
                } @else {
                  Pick a profile. They join the team straight away, and accept before they can be named on a
                  team sheet.
                }
              </p>
            </div>
          } @else {
            <div class="member-grid" role="list">
              @for (member of current.roster; track member.id) {
                <div
                  class="member-tile"
                  role="listitem"
                  [class.waiting]="!!member.awaiting_acceptance"
                  [class.out]="isOut(member)"
                >
                  @if (member.user) {
                    <a class="member-avatar" [routerLink]="playerHref(member.user)">
                      {{ initials(member.name) }}
                    </a>
                    <a class="member-name" [routerLink]="playerHref(member.user)">
                      {{ member.name }}
                      <small>{{ memberTileNote(member) }}</small>
                    </a>
                  } @else {
                    <div class="member-avatar" aria-hidden="true">{{ initials(member.name) }}</div>
                    <p class="member-name static">
                      {{ member.name }}
                      <small>{{ memberTileNote(member) }}</small>
                    </p>
                  }
                  @if (statusOf(member); as status) {
                    <p class="availability" [class.sus]="member.availability === 'suspended'">{{ status }}</p>
                  }
                  @if (canManage()) {
                    <div class="member-tile-actions">
                      <button
                        type="button"
                        class="tile-action"
                        [class.danger]="isOut(member)"
                        [disabled]="busy()"
                        [attr.aria-label]="'Availability for ' + member.name"
                        (click)="setAvailability(member)"
                      >
                        {{ availabilityShort(member) }}
                      </button>
                      <button
                        type="button"
                        class="tile-action danger"
                        [disabled]="busy()"
                        [attr.aria-label]="'Remove ' + member.name"
                        (click)="removeMember(member.id, member.name)"
                      >
                        <ion-icon name="trash-outline" aria-hidden="true" />
                      </button>
                    </div>
                    @if (playingNumbers().length || usesHandicap()) {
                      <div class="playing compact">
                        @if (playingNumbers().length) {
                          <select
                            [attr.aria-label]="'Playing number for ' + member.name"
                            (change)="setPlaying(member.id, 'number', $event)"
                          >
                            <option value="" [selected]="member.number === null">No.</option>
                            @for (value of playingNumbers(); track value) {
                              <option [value]="value" [selected]="member.number === value">{{ value }}</option>
                            }
                          </select>
                        }
                        @if (usesHandicap()) {
                          <input
                            type="number"
                            step="1"
                            [min]="handicapRange().min"
                            [max]="handicapRange().max"
                            [value]="
                              member.handicap === null || member.handicap === undefined
                                ? ''
                                : handicapLabel(member.handicap)
                            "
                            placeholder="Hcp"
                            [attr.aria-label]="'Handicap for ' + member.name"
                            (change)="setPlaying(member.id, 'handicap', $event)"
                          />
                        }
                      </div>
                    }
                  }
                </div>
              }
            </div>
          }

          @if (canManage() && competition(); as league) {
            <fm-team-profile-sheet [competitionId]="league.id" [team]="current" />
          }

          @if (pendingPicks().length) {
            <h3 class="fm-section-title">Waiting to accept</h3>
            <ion-list inset="true">
              @for (pick of pendingPicks(); track pick.id) {
                <ion-item>
                  <ion-label>
                    <h2>{{ pick.user_display_name || pick.user_email }}</h2>
                    <p>Waiting for them to accept</p>
                  </ion-label>
                  @if (pick.user === meId()) {
                    <ion-button slot="end" size="small" (click)="acceptPick(pick)" [disabled]="busy()">
                      Accept
                    </ion-button>
                    <ion-button slot="end" size="small" fill="outline" (click)="declinePick(pick)" [disabled]="busy()">
                      Decline
                    </ion-button>
                  } @else if (canManage()) {
                    <ion-button slot="end" size="small" fill="clear" (click)="declinePick(pick)" [disabled]="busy()">
                      Withdraw
                    </ion-button>
                  }
                </ion-item>
              }
            </ion-list>
          }

          <section class="add-team-players" aria-label="Add players">
          @if (canManage() && entryOpen()) {
            <h3 class="fm-section-title">Add a player to {{ current.name }}</h3>
            <p class="hint" [class.below-min]="belowSquadMinimum()">
              A team needs at least {{ squadSize() }} to start. You can add more than that at any time.
              @if (belowSquadMinimum()) {
                This team is still below the minimum.
              }
            </p>
            <ion-searchbar
              placeholder="Search player profiles"
              [debounce]="150"
              (ionInput)="profileQuery.set($any($event.detail.value) ?? '')"
            />
            <ion-list class="profiles" lines="none">
              @for (profile of visibleProfiles(); track profile.id) {
                <ion-item [button]="true" [detail]="true" [routerLink]="playerHref(profile.id)">
                  <ion-label>
                    <h2>{{ profile.display_name || profile.email }}</h2>
                    <p>{{ profileNote(profile) }}</p>
                  </ion-label>
                  <ion-button
                    slot="end"
                    size="small"
                    [disabled]="profileBlocked(profile.id) || busy()"
                    (click)="$event.stopPropagation(); $event.preventDefault(); pickProfile(profile)"
                  >
                    Add
                  </ion-button>
                </ion-item>
              }
            </ion-list>
            @if (profiles().length && visibleProfiles().length === 0) {
              <p class="hint">No profiles match that search.</p>
            }

            <form class="invite" (submit)="addByEmail($event)">
              <ion-input
                type="email"
                [(ngModel)]="inviteEmail"
                name="email"
                placeholder="Email of a Fair Measure account"
              />
              <ion-button type="submit" size="small" [disabled]="busy() || !inviteEmail.trim()">
                {{ teamEntry() === 'draft' ? 'Add by email' : 'Pick by email' }}
              </ion-button>
              <label class="csv-import">
                Import CSV
                <input
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  aria-label="Import a CSV of players"
                  (change)="importPlayerCsv($event)"
                />
              </label>
            </form>
            <ion-note class="footnote">
              @if (teamEntry() === 'draft') {
                They join as soon as you add them. CSV can list emails or profile names.
              } @else {
                They join the team straight away. Accepting unlocks the team sheet; declining removes them.
                Import a CSV of emails or names when picking a full squad.
              }
            </ion-note>

          }
          </section>

          @if (canManage() && !entryOpen()) {
            <p class="hint">
              Finish naming the teams on Setup before adding players to {{ current.name }}.
              @if (canAssignAdmins()) {
                <a [routerLink]="backHref()" [queryParams]="{ section: 'entrants' }">Open Setup</a>
              }
            </p>
          }

          <h3 class="fm-section-title">About</h3>
          @if (canManage()) {
            <ion-list inset="true">
              <ion-item>
                <ion-textarea
                  label="Description"
                  labelPlacement="stacked"
                  [(ngModel)]="description"
                  [autoGrow]="true"
                  maxlength="500"
                />
              </ion-item>
            </ion-list>
            <ion-button expand="block" class="action" fill="outline" (click)="saveAbout()" [disabled]="busy()">
              Save
            </ion-button>
          } @else if (current.description) {
            <p class="hint">{{ current.description }}</p>
          }

          <h3 class="fm-section-title">Team admins ({{ (current.admins ?? []).length }})</h3>
          <p class="hint">
            Team admins create this team's sheet here and link it to fixtures before kickoff.
          </p>
          @if ((current.admins ?? []).length === 0) {
            <p class="hint">No team admins yet. Search members below to assign someone.</p>
          } @else {
            @if ((current.admins ?? []).length > 1) {
              <ion-searchbar
                class="admin-search"
                placeholder="Search team admins"
                [debounce]="150"
                [value]="assignedAdminQuery()"
                (ionInput)="assignedAdminQuery.set($any($event.detail.value) ?? '')"
              />
            }
            <div class="admin-list" role="list">
              @for (admin of visibleAdmins(); track admin.id) {
                <div class="admin-row" role="listitem">
                  <span class="admin-name">{{ admin.display_name }}</span>
                  @if (canAssignAdmins()) {
                    <button
                      type="button"
                      class="admin-action danger"
                      [disabled]="busy()"
                      (click)="removeAdmin(admin.id)"
                    >
                      Remove
                    </button>
                  }
                </div>
              } @empty {
                <p class="admin-empty">No matching admins.</p>
              }
            </div>
          }
          @if (canAssignAdmins()) {
            <p class="hint">
              Search members and add as many team admins as you need. There is no admin cap.
            </p>
            <ion-searchbar
              class="admin-search"
              placeholder="Search members to add as admin"
              [debounce]="150"
              [value]="adminQuery()"
              (ionInput)="adminQuery.set($any($event.detail.value) ?? '')"
            />
            <div class="admin-list" role="list">
              @for (member of adminCandidates(); track member.id) {
                <div class="admin-row" role="listitem">
                  <span class="admin-name">
                    {{ member.user.display_name }}
                    <small>{{ member.member_email || member.role }}</small>
                  </span>
                  <button
                    type="button"
                    class="admin-action"
                    [disabled]="busy()"
                    (click)="addAdmin(member.user.id)"
                  >
                    Add admin
                  </button>
                </div>
              } @empty {
                <p class="admin-empty">
                  @if (adminQuery().trim()) {
                    No matching members.
                  } @else {
                    Every competition member who can be a team admin is already assigned.
                  }
                </p>
              }
            </div>
          }

          @if (canManage() && entryOpen()) {
            <h3 class="fm-section-title">Create a player (no phone)</h3>
            <p class="hint">
              Owners, league admins and team admins can create a profile for someone with no Fair Measure
              account. They join this team automatically — no invite to accept. Scan an ID or birth
              certificate with the phone camera to prefill fields. Email and password are optional so
              they can sign in later if they get a device.
            </p>
            <form class="manual-player" (submit)="createManualPlayer($event)">
              <label class="scan-field">
                <span>Scan ID or birth certificate with phone (optional)</span>
                <select [(ngModel)]="manualDocKind" name="manualDocKind">
                  <option value="">No document</option>
                  <option value="national_id">ID document</option>
                  <option value="birth_certificate">Birth certificate</option>
                  <option value="passport">Passport</option>
                </select>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  aria-label="Scan ID or birth certificate with camera"
                  (change)="onManualScan($event)"
                />
              </label>
              @if (scanBusy()) {
                <p class="scan-status" role="status">Reading document…</p>
              } @else if (scanNote()) {
                <p class="scan-status" role="status">{{ scanNote() }}</p>
              }
              @if (manualScanPreview()) {
                <div class="scan-preview">
                  <img [src]="manualScanPreview()!" alt="Document preview" />
                  <button type="button" (click)="clearManualScan()">Remove scan</button>
                </div>
              }
              <ion-input
                label="Full name"
                labelPlacement="stacked"
                [(ngModel)]="manualName"
                name="manualName"
                required
              />
              <div class="manual-row">
                <ion-input
                  label="Given name"
                  labelPlacement="stacked"
                  [(ngModel)]="manualGiven"
                  name="manualGiven"
                />
                <ion-input
                  label="Surname"
                  labelPlacement="stacked"
                  [(ngModel)]="manualFamily"
                  name="manualFamily"
                />
              </div>
              <div class="manual-row">
                <ion-input
                  label="Date of birth"
                  labelPlacement="stacked"
                  type="date"
                  [(ngModel)]="manualDob"
                  name="manualDob"
                />
                <ion-input
                  label="ID number"
                  labelPlacement="stacked"
                  [(ngModel)]="manualIdNumber"
                  name="manualIdNumber"
                  (ionInput)="onManualIdInput($any($event).detail.value ?? '')"
                />
              </div>
              <ion-input
                label="Phone (optional)"
                labelPlacement="stacked"
                type="tel"
                [(ngModel)]="manualPhone"
                name="manualPhone"
              />
              <ion-input
                label="Email (optional — for future login)"
                labelPlacement="stacked"
                type="email"
                [(ngModel)]="manualEmail"
                name="manualEmail"
                autocomplete="off"
              />
              <ion-input
                label="Password (optional — only if email is set)"
                labelPlacement="stacked"
                type="password"
                [(ngModel)]="manualPassword"
                name="manualPassword"
                autocomplete="new-password"
              />
              <p class="hint tight">
                Leave email and password blank for a paper-only player. Add both when they should be
                able to sign in later.
              </p>
              <ion-button
                type="submit"
                expand="block"
                [disabled]="busy() || scanBusy() || !manualName.trim()"
              >
                Create player and join team
              </ion-button>
            </form>
          }
        }
      }
    </ion-content>
  `,
  styleUrl: './team-profile.page.scss',
})
export class TeamProfilePage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  private competitionId = '';
  private participantId = '';

  readonly competition = signal<CompetitionDetail | null>(null);
  readonly team = signal<Participant | null>(null);
  readonly memberships = signal<Membership[]>([]);
  readonly profiles = signal<ProfileSummary[]>([]);
  readonly picks = signal<TeamPick[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly profileQuery = signal('');

  readonly pendingPicks = computed(() => this.picks().filter((pick) => pick.status === 'pending'));

  readonly visibleProfiles = computed(() => {
    const query = this.profileQuery().trim().toLowerCase();
    const profiles = this.profiles();
    if (!query) return profiles;
    return profiles.filter((profile) => {
      const name = (profile.display_name || '').toLowerCase();
      const email = (profile.email || '').toLowerCase();
      const bio = (profile.bio || '').toLowerCase();
      const headline = (profile.headline || '').toLowerCase();
      return (
        name.includes(query) ||
        email.includes(query) ||
        bio.includes(query) ||
        headline.includes(query)
      );
    });
  });

  description = '';
  inviteEmail = '';
  manualName = '';
  manualGiven = '';
  manualFamily = '';
  manualDob = '';
  manualIdNumber = '';
  manualPhone = '';
  manualEmail = '';
  manualPassword = '';
  manualDocKind: '' | 'passport' | 'national_id' | 'birth_certificate' = '';
  manualScanFile: File | null = null;
  readonly manualScanPreview = signal<string | null>(null);
  readonly scanBusy = signal(false);
  readonly scanNote = signal<string | null>(null);

  meId(): string | undefined {
    return this.auth.user()?.id;
  }

  squadSize(): number {
    const competition = this.competition();
    return competition ? squadSizeOf(competition) : 0;
  }

  teamEntry(): 'pick' | 'draft' | null {
    const value = this.competition()?.settings_json?.['team_entry'];
    return value === 'pick' || value === 'draft' ? value : null;
  }

  entryOpen(): boolean {
    if (!this.teamEntry()) return true;
    return this.competition()?.settings_json?.['team_entry_open'] === true;
  }

  acceptedRosterCount(): number {
    const team = this.team();
    if (!team) return 0;
    if (this.teamEntry() === 'draft') return team.roster.length;
    const pending = new Set(team.pending_user_ids ?? []);
    return team.roster.filter((member) => {
      if (member.awaiting_acceptance) return false;
      if (member.user && pending.has(member.user)) return false;
      return true;
    }).length;
  }

  belowSquadMinimum(): boolean {
    const need = this.squadSize();
    if (!need || !this.teamEntry()) return false;
    return this.acceptedRosterCount() < need;
  }

  playingNumbers(): number[] {
    const numbers = this.competition()?.settings_json?.['roster_numbers'];
    return Array.isArray(numbers) ? numbers.map(Number) : [];
  }

  usesHandicap(): boolean {
    const source = this.competition()?.settings_json?.['head_start'];
    return !!source && typeof source === 'object' && Object.keys(source).length > 0;
  }

  handicapRange(): { min: number; max: number } {
    const source = (this.competition()?.settings_json?.['head_start'] ?? {}) as { min?: number; max?: number };
    return { min: Number(source.min ?? 0), max: Number(source.max ?? 10) };
  }

  handicapLabel(value: string | null | undefined): string {
    if (value === null || value === undefined || value === '') return 'not set';
    const parsed = Number(value);
    return Number.isFinite(parsed) ? String(parsed) : value;
  }

  teamHandicap(): string {
    const total = (this.team()?.roster ?? [])
      .filter((member) => member.is_active && member.handicap !== null && member.handicap !== undefined)
      .reduce((sum, member) => sum + Number(member.handicap), 0);
    return String(total);
  }

  setPlaying(memberId: string, field: 'number' | 'handicap', event: Event): void {
    const raw = (event.target as HTMLInputElement | HTMLSelectElement).value.trim();
    const value = raw === '' ? null : Number(raw);
    if (value !== null && !Number.isFinite(value)) return;
    this.busy.set(true);
    this.api
      .updateRosterMember(this.competitionId, this.participantId, memberId, { [field]: value })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.refreshTeam();
        },
        error: async (err: unknown) => {
          this.busy.set(false);
          this.refreshTeam();
          await this.toast(extractErrorMessage(err, 'Could not save that change.'), 'danger');
        },
      });
  }

  readonly statusOf = availabilityText;
  readonly isOut = isUnavailable;

  availabilityLabel(member: RosterMember): string {
    return AVAILABILITY_LABELS[member.availability ?? 'available'];
  }

  availabilityShort(member: RosterMember): string {
    const key = member.availability ?? 'available';
    if (key === 'injured') return 'Inj';
    if (key === 'suspended') return 'Sus';
    return 'OK';
  }

  memberTileNote(member: RosterMember): string {
    const bits: string[] = [];
    if (member.awaiting_acceptance) bits.push('Waiting');
    if (this.playingNumbers().length && member.number !== null) bits.push(`No. ${member.number}`);
    if (this.usesHandicap()) bits.push(`Hcp ${this.handicapLabel(member.handicap)}`);
    if (!bits.length) bits.push(member.user ? 'On team' : 'Member');
    return bits.join(' · ');
  }

  /** Mark a player available, injured or suspended; injured and suspended players miss team sheets. */
  async setAvailability(member: RosterMember): Promise<void> {
    const current = member.availability ?? 'available';
    const choose = await this.alerts.create({
      header: member.name,
      subHeader: 'Injured and suspended players cannot be named on a team sheet.',
      inputs: (Object.keys(AVAILABILITY_LABELS) as Availability[]).map((key) => ({
        type: 'radio' as const,
        label: AVAILABILITY_LABELS[key],
        value: key,
        checked: key === current,
      })),
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: 'Next', role: 'confirm' }],
    });
    await choose.present();
    const picked = await choose.onDidDismiss<{ values: Availability }>();
    if (picked.role !== 'confirm' || !picked.data?.values) return;
    const availability = picked.data.values;
    const body: Record<string, unknown> = { availability };

    if (availability !== 'available') {
      const details = await this.alerts.create({
        header: AVAILABILITY_LABELS[availability],
        subHeader: member.name,
        inputs: [
          {
            name: 'note',
            type: 'text',
            placeholder: availability === 'injured' ? 'Injury, e.g. hamstring' : 'Reason, e.g. red card',
            value: member.availability === availability ? member.availability_note ?? '' : '',
            attributes: { maxlength: 200 },
          },
          {
            name: 'back',
            type: 'date',
            label: 'Expected back',
            value: member.availability === availability ? member.available_from ?? '' : '',
          }],
        buttons: [
          { text: 'Cancel', role: 'cancel' },
          { text: 'Save', role: 'confirm' }],
      });
      await details.present();
      const filled = await details.onDidDismiss<{ values: { note?: string; back?: string } }>();
      if (filled.role !== 'confirm') return;
      body['availability_note'] = (filled.data?.values?.note ?? '').trim();
      body['available_from'] = filled.data?.values?.back || null;
    }

    this.busy.set(true);
    this.api.updateRosterMember(this.competitionId, this.participantId, member.id, body).subscribe({
      next: async () => {
        this.busy.set(false);
        this.refreshTeam();
        await this.toast(`${member.name} is now ${AVAILABILITY_LABELS[availability].toLowerCase()}.`, 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not update availability.'), 'danger');
      },
    });
  }

  readonly canAssignAdmins = computed(() => {
    const role = this.competition()?.my_role;
    return role === 'owner' || role === 'admin';
  });

  readonly canManage = computed(() => {
    const role = this.competition()?.my_role;
    const team = this.team();
    const me = this.auth.user()?.id;
    if (role === 'owner' || role === 'admin') return true;
    if (!me) return false;
    if ((team?.admins ?? []).some((admin) => admin.id === me)) return true;
    return !!team?.managed_by && team.managed_by === me;
  });

  readonly adminQuery = signal('');
  readonly assignedAdminQuery = signal('');

  readonly visibleAdmins = computed(() => {
    const query = this.assignedAdminQuery().trim().toLowerCase();
    const admins = this.team()?.admins ?? [];
    if (!query) return admins;
    return admins.filter((admin) => admin.display_name.toLowerCase().includes(query));
  });

  readonly adminCandidates = computed(() => {
    const taken = new Set((this.team()?.admins ?? []).map((admin) => admin.id));
    const query = this.adminQuery().trim().toLowerCase();
    return this.memberships().filter((member) => {
      if (taken.has(member.user.id)) return false;
      if (!query) return true;
      const haystack = [
        member.user.display_name,
        member.member_email ?? '',
        member.role,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  });

  readonly reservedIds = computed(() => {
    const taken = new Set(
      (this.team()?.roster ?? []).map((member) => member.user).filter((id): id is string => !!id),
    );
    for (const pick of this.pendingPicks()) taken.add(pick.user);
    const teamId = this.team()?.id;
    for (const participant of this.competition()?.participants ?? []) {
      if (participant.id === teamId) continue;
      for (const member of participant.roster) {
        if (member.user) taken.add(member.user);
      }
    }
    return taken;
  });

  playerHref(userId: string): string[] {
    return ['/tabs/competitions', this.competitionId, 'players', userId];
  }

  ngOnInit(): void {
    this.competitionId = this.route.snapshot.paramMap.get('id') ?? '';
    this.participantId = this.route.snapshot.paramMap.get('participantId') ?? '';
    this.load();
  }

  backHref(): string {
    return `/tabs/competitions/${this.competitionId}/setup`;
  }

  initials(name: string): string {
    const parts = name.trim().split(/\s+/).slice(0, 2);
    return parts.map((part) => part.charAt(0).toUpperCase()).join('') || 'T';
  }

  saveAbout(): void {
    const team = this.team();
    if (!team || this.busy()) return;
    this.busy.set(true);
    this.api
      .updateParticipant(this.competitionId, team.id, { description: this.description.trim() })
      .subscribe({
        next: (updated) => {
          this.team.set(updated);
          this.description = updated.description;
          this.busy.set(false);
          void this.toast('Team profile saved.', 'success');
        },
        error: async (err: unknown) => {
          this.busy.set(false);
          await this.toast(extractErrorMessage(err, 'Could not save the team.'), 'danger');
        },
      });
  }

  addAdmin(userId: string): void {
    const team = this.team();
    if (!team || this.busy()) return;
    const adminIds = [...(team.admins ?? []).map((admin) => admin.id), userId];
    this.saveAdmins(adminIds, 'Team admin added.');
  }

  removeAdmin(userId: string): void {
    const team = this.team();
    if (!team || this.busy()) return;
    const adminIds = (team.admins ?? []).map((admin) => admin.id).filter((id) => id !== userId);
    this.saveAdmins(adminIds, 'Team admin removed.');
  }

  private saveAdmins(adminIds: string[], success: string): void {
    const team = this.team();
    if (!team) return;
    this.busy.set(true);
    this.api.updateParticipant(this.competitionId, team.id, { admin_ids: adminIds }).subscribe({
      next: (updated) => {
        this.team.set(updated);
        this.busy.set(false);
        void this.toast(success, 'success');
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not update team admins.'), 'danger');
      },
    });
  }

  profileBlocked(id: string): boolean {
    if (this.reservedIds().has(id)) return true;
    const membership = this.memberships().find((item) => item.user.id === id);
    if (!membership || membership.role === 'member') return false;
    if (membership.role === 'owner' || membership.role === 'admin') {
      return membership.user.id !== this.meId();
    }
    return true;
  }

  profileNote(profile: ProfileSummary): string {
    if (this.pendingPicks().some((pick) => pick.user === profile.id)) return 'Waiting to accept';
    if (this.reservedIds().has(profile.id)) return 'Already on a team';
    if (!this.profileBlocked(profile.id)) return profile.email;
    const membership = this.memberships().find((item) => item.user.id === profile.id);
    if (membership?.role === 'owner' || membership?.role === 'admin') return 'Joins their own team';
    return "Can't join a team";
  }

  pickProfile(profile: ProfileSummary): void {
    if (!this.entryOpen() || this.profileBlocked(profile.id) || this.busy()) return;
    this.offer(profile.id);
  }

  acceptPick(pick: TeamPick): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.api.acceptTeamPick(this.competitionId, pick.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.refreshTeam();
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not accept that pick.'), 'danger');
      },
    });
  }

  declinePick(pick: TeamPick): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.api.declineTeamPick(this.competitionId, pick.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.refreshTeam();
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not decline that pick.'), 'danger');
      },
    });
  }

  addByEmail(event: Event): void {
    event.preventDefault();
    const email = this.inviteEmail.trim();
    if (!email || this.busy()) return;
    this.busy.set(true);
    // One invite: the team pick. Accepting it also brings them into the competition.
    this.api.offerTeamPickByEmail(this.competitionId, this.participantId, email).subscribe({
      next: () => {
        this.busy.set(false);
        this.inviteEmail = '';
        this.refreshTeam();
        void this.toast(`Invite sent to ${email}. They join the team once they accept.`, 'success');
      },
      error: (err: unknown) => {
        this.busy.set(false);
        void this.toast(extractErrorMessage(err, 'Could not invite that person.'), 'danger');
      },
    });
  }

  onManualIdInput(value: string): void {
    this.manualIdNumber = value;
    const dob = dobFromZaId(value);
    if (dob && !this.manualDob) this.manualDob = dob;
  }

  onManualScan(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    if (this.manualScanPreview()) URL.revokeObjectURL(this.manualScanPreview()!);
    this.manualScanFile = file;
    this.manualScanPreview.set(file && file.type.startsWith('image/') ? URL.createObjectURL(file) : null);
    this.scanNote.set(null);
    if (!file) return;
    if (!this.manualDocKind) this.manualDocKind = 'national_id';
    void this.prefillFromScan(file);
  }

  clearManualScan(): void {
    if (this.manualScanPreview()) URL.revokeObjectURL(this.manualScanPreview()!);
    this.manualScanFile = null;
    this.manualScanPreview.set(null);
    this.manualDocKind = '';
    this.scanBusy.set(false);
    this.scanNote.set(null);
  }

  private async prefillFromScan(file: File): Promise<void> {
    this.scanBusy.set(true);
    this.scanNote.set('Reading document on this device…');
    try {
      const scanned = await scanIdentityDocument(file);
      let filled = 0;
      if (scanned.display_name && !this.manualName.trim()) {
        this.manualName = scanned.display_name;
        filled += 1;
      }
      if (scanned.given_name && !this.manualGiven.trim()) {
        this.manualGiven = scanned.given_name;
        filled += 1;
      }
      if (scanned.family_name && !this.manualFamily.trim()) {
        this.manualFamily = scanned.family_name;
        filled += 1;
      }
      if (scanned.date_of_birth && !this.manualDob) {
        this.manualDob = scanned.date_of_birth;
        filled += 1;
      }
      if (scanned.id_number && !this.manualIdNumber.trim()) {
        this.manualIdNumber = scanned.id_number;
        filled += 1;
      }
      if (scanned.email && !this.manualEmail.trim()) {
        this.manualEmail = scanned.email;
        filled += 1;
      }
      if (scanned.phone && !this.manualPhone.trim()) {
        this.manualPhone = scanned.phone;
        filled += 1;
      }
      this.scanNote.set(
        filled
          ? `Prefilling ${filled} field${filled === 1 ? '' : 's'} from the scan — check and edit before saving.`
          : 'Document saved. Could not read fields automatically — type them in below.',
      );
    } catch {
      this.scanNote.set('Could not read that scan automatically — type the details below.');
    } finally {
      this.scanBusy.set(false);
    }
  }

  private resetManualPlayerForm(): void {
    this.manualName = '';
    this.manualGiven = '';
    this.manualFamily = '';
    this.manualDob = '';
    this.manualIdNumber = '';
    this.manualPhone = '';
    this.manualEmail = '';
    this.manualPassword = '';
    this.clearManualScan();
  }

  createManualPlayer(event: Event): void {
    event.preventDefault();
    const name = this.manualName.trim();
    if (!name || this.busy() || this.scanBusy() || !this.entryOpen()) return;
    if (this.manualScanFile && !this.manualDocKind) {
      void this.toast('Choose whether that scan is an ID, birth certificate or passport.', 'danger');
      return;
    }
    const email = this.manualEmail.trim();
    const password = this.manualPassword;
    if (password && !email) {
      void this.toast('Add an email if you set a password for future login.', 'danger');
      return;
    }
    if (password && password.length < 8) {
      void this.toast('Password must be at least 8 characters.', 'danger');
      return;
    }
    this.busy.set(true);
    this.api
      .createManualTeamPlayer(this.competitionId, this.participantId, {
        display_name: name,
        given_name: this.manualGiven.trim(),
        family_name: this.manualFamily.trim(),
        date_of_birth: this.manualDob || undefined,
        id_number: this.manualIdNumber.trim() || undefined,
        phone: this.manualPhone.trim() || undefined,
        email: email || undefined,
        password: password || undefined,
        document: this.manualScanFile,
        document_kind: this.manualDocKind,
      })
      .subscribe({
        next: (created) => {
          this.busy.set(false);
          this.resetManualPlayerForm();
          this.refreshTeam();
          const canLogin = !!(created as { created_user?: { can_login?: boolean } }).created_user
            ?.can_login;
          void this.toast(
            canLogin
              ? `${name} joined the team and can sign in with the email and password you set.`
              : `${name} joined the team — no invite needed.`,
            'success',
          );
        },
        error: (err: unknown) => {
          this.busy.set(false);
          void this.toast(extractErrorMessage(err, 'Could not create that player.'), 'danger');
        },
      });
  }

  importPlayerCsv(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy() || !this.entryOpen()) return;
    const reader = new FileReader();
    reader.onload = () => {
      const report = inspectEntrantCsv(String(reader.result ?? ''));
      if (!report.names.length) {
        void this.toast('No players in that file.', 'danger');
        return;
      }
      const jobs = report.names.map((raw) => {
        const value = raw.trim();
        const email = value.includes('@') ? value : '';
        if (email) {
          return this.api.offerTeamPickByEmail(this.competitionId, this.participantId, email).pipe(
            catchError(() => of(null)),
          );
        }
        const key = value.toLowerCase();
        const profile = this.profiles().find((row) => {
          const name = (row.display_name || '').trim().toLowerCase();
          const mail = (row.email || '').trim().toLowerCase();
          return name === key || mail === key;
        });
        if (!profile || this.profileBlocked(profile.id)) return of(null);
        return this.api.offerTeamPick(this.competitionId, this.participantId, profile.id).pipe(
          catchError(() => of(null)),
        );
      });
      this.busy.set(true);
      from(jobs)
        .pipe(
          concatMap((job) => job),
          toArray(),
        )
        .subscribe({
          next: (results) => {
            this.busy.set(false);
            this.refreshTeam();
            const added = results.filter(Boolean).length;
            void this.toast(
              added
                ? `Added ${added} from CSV${added < report.names.length ? ` · ${report.names.length - added} skipped` : ''}.`
                : 'No matching players from that CSV.',
              added ? 'success' : 'danger',
            );
          },
          error: () => {
            this.busy.set(false);
            void this.toast('Could not import that CSV.', 'danger');
          },
        });
    };
    reader.readAsText(file);
  }

  async removeMember(memberId: string, name: string): Promise<void> {
    const alert = await this.alerts.create({
      header: `Remove ${name}?`,
      message: 'They stay a member of the league.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Remove',
          role: 'destructive',
          handler: () => {
            this.busy.set(true);
            this.api.removeRosterMember(this.competitionId, this.participantId, memberId).subscribe({
              next: () => {
                this.busy.set(false);
                this.refreshTeam();
              },
              error: async (err: unknown) => {
                this.busy.set(false);
                await this.toast(extractErrorMessage(err, 'Could not remove that member.'), 'danger');
              },
            });
          },
        }],
    });
    await alert.present();
  }

  private load(): void {
    this.loading.set(true);
    forkJoin({
      competition: this.api.getCompetition(this.competitionId),
      team: this.api.getParticipant(this.competitionId, this.participantId),
      members: this.api.listMembers(this.competitionId),
      profiles: this.api.listProfiles(),
      picks: this.api.listTeamPicks(this.competitionId, this.participantId),
    }).subscribe({
      next: ({ competition, team, members, profiles, picks }) => {
        this.competition.set(competition);
        this.team.set(team);
        this.memberships.set(members.results);
        this.profiles.set(profiles.results);
        this.picks.set(picks);
        this.description = team.description;
        this.loading.set(false);
      },
      error: async (err: unknown) => {
        this.loading.set(false);
        await this.toast(extractErrorMessage(err, 'Could not open this team.'), 'danger');
      },
    });
  }

  private offer(userId: string): void {
    this.busy.set(true);
    this.api.offerTeamPick(this.competitionId, this.participantId, userId).subscribe({
      next: () => {
        this.busy.set(false);
        this.refreshTeam();
      },
      error: async (err: unknown) => {
        this.busy.set(false);
        await this.toast(extractErrorMessage(err, 'Could not pick that profile.'), 'danger');
      },
    });
  }

  private refreshTeam(): void {
    forkJoin({
      competition: this.api.getCompetition(this.competitionId),
      team: this.api.getParticipant(this.competitionId, this.participantId),
      picks: this.api.listTeamPicks(this.competitionId, this.participantId),
    }).subscribe({
      next: ({ competition, team, picks }) => {
        this.competition.set(competition);
        this.team.set(team);
        this.picks.set(picks);
        this.description = team.description;
      },
    });
  }

  private async toast(message: string, color: string): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 2500, color, position: 'bottom' });
    await toast.present();
  }
}
