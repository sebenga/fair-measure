import { initialsFrom, isLiveStatus, scoreText, statusLine } from './football-format';

describe('football display', () => {
  it('shows the minute while a match is in play and full time once it ends', () => {
    expect(statusLine('2H', 67, 'Second Half')).toBe("67'");
    expect(statusLine('HT', 45, 'Halftime')).toBe('Half time');
    expect(statusLine('FT', 90, 'Match Finished')).toBe('Full time');
    expect(statusLine('NS', null, 'Not Started')).toBe('Upcoming');
    expect(isLiveStatus('1H')).toBeTrue();
    expect(isLiveStatus('FT')).toBeFalse();
  });

  it('builds neutral initials and leaves a missing score as a dash', () => {
    expect(initialsFrom('Orlando Pirates')).toBe('OP');
    expect(initialsFrom('Stellenbosch FC')).toBe('ST');
    expect(initialsFrom('Arsenal')).toBe('AR');
    expect(scoreText(null)).toBe('–');
    expect(scoreText(2)).toBe('2');
  });
});
