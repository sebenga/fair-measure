import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import type { FixtureCard } from '../../core/football.models';
import { CrestComponent } from './crest.component';
import { isLiveStatus, scoreText, statusLine } from './football-format';

@Component({
  selector: 'fm-match-row',
  standalone: true,
  imports: [RouterLink, DatePipe, CrestComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.on-hero]': 'tone() === "on-hero"' },
  template: `
    <a class="match" [routerLink]="['/tabs/football/matches', match().id]">
      <span class="side">
        <fm-crest [name]="match().home.name" [letters]="match().home.initials" [logo]="match().home.logo_url" [tone]="tone()" />
        <span>{{ match().home.name }}</span>
      </span>
      <span class="score">
        @if (isLiveStatus(match().status) || match().home.score != null) {
          <strong>{{ scoreText(match().home.score) }} – {{ scoreText(match().away.score) }}</strong>
        } @else {
          <strong>{{ match().kickoff | date: 'HH:mm' }}</strong>
        }
        <small>
          @if (isLiveStatus(match().status)) {
            {{ statusLine(match().status, match().elapsed, match().status_label) }}
          } @else {
            {{ match().kickoff | date: 'EEE d MMM' }}
          }
        </small>
      </span>
      <span class="side away">
        <fm-crest [name]="match().away.name" [letters]="match().away.initials" [logo]="match().away.logo_url" [tone]="tone()" />
        <span>{{ match().away.name }}</span>
      </span>
    </a>
  `,
  styleUrl: './football.scss',
})
export class MatchRowComponent {
  readonly match = input.required<FixtureCard>();
  readonly tone = input<'plain' | 'on-hero'>('plain');
  readonly isLiveStatus = isLiveStatus;
  readonly scoreText = scoreText;
  readonly statusLine = statusLine;
}
