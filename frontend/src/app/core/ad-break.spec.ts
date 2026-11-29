import {
  AD_BREAK_SECONDS,
  AdBreakGate,
  HOUSE_COMPETITION_AD,
  HOUSE_COMPETITION_ADS,
  adDurationSeconds,
  adFollowsMedia,
  competitionAdCreative,
  formatAdCountdown,
  resetCompetitionAdRotation,
} from './ad-break';

describe('competition ad creative', () => {
  beforeEach(() => {
    resetCompetitionAdRotation();
  });

  it('plays a Fair Measure house video ad that follows the clip length', () => {
    const creative = competitionAdCreative();
    expect(HOUSE_COMPETITION_ADS.map((ad) => ad.id)).toContain(creative.id);
    expect(creative.sponsor).toBe('Fair Measure');
    expect(adFollowsMedia(creative)).toBeTrue();
    expect(creative.durationSeconds).toBeUndefined();
    expect(creative.href).toBe('https://fair-measure.com/');
  });

  it('rotates through a variety of Fair Measure placeholders', () => {
    expect(HOUSE_COMPETITION_ADS.length).toBeGreaterThan(1);
    expect(HOUSE_COMPETITION_AD).toEqual(HOUSE_COMPETITION_ADS[0]);

    const ids = HOUSE_COMPETITION_ADS.map(() => competitionAdCreative().id);
    expect(new Set(ids).size).toBe(HOUSE_COMPETITION_ADS.length);
    expect(ids).toEqual(HOUSE_COMPETITION_ADS.map((ad) => ad.id));

    for (const ad of HOUSE_COMPETITION_ADS) {
      expect(ad.sponsor).toBe('Fair Measure');
      expect(ad.label).toBe('Advertisement');
      expect(ad.theme).toBeTruthy();
      expect(ad.media?.type).toBe('video');
      expect(adFollowsMedia(ad)).toBeTrue();
      if (ad.media?.type === 'video') {
        expect(ad.media.src).toContain('hero-loop.mp4');
        expect(ad.media.sound).toBeTrue();
        expect(ad.media.loop).toBeFalse();
      }
    }
  });

  it('falls back when a creative has no usable duration', () => {
    expect(adDurationSeconds({ ...HOUSE_COMPETITION_AD, durationSeconds: 0 })).toBe(
      AD_BREAK_SECONDS,
    );
    expect(adDurationSeconds({ ...HOUSE_COMPETITION_AD, durationSeconds: 12.2 })).toBe(12);
  });

  it('formats the countdown clock', () => {
    expect(formatAdCountdown(30)).toBe('0:30');
    expect(formatAdCountdown(0)).toBe('0:00');
    expect(formatAdCountdown(75)).toBe('1:15');
    expect(formatAdCountdown(-4)).toBe('0:00');
  });
});

describe('AdBreakGate', () => {
  it('plays once for a public competition and ignores a refresh', () => {
    const gate = new AdBreakGate();
    gate.start();
    gate.enter();
    gate.consider(true);
    expect(gate.show).toBeTrue();

    gate.consider(true);
    expect(gate.show).toBeTrue();

    gate.complete();
    expect(gate.show).toBeFalse();
    gate.consider(true);
    expect(gate.show).toBeFalse();
  });

  it('does not play before the page is opened', () => {
    const gate = new AdBreakGate();
    gate.consider(true);
    expect(gate.show).toBeFalse();
  });

  it('skips private competitions', () => {
    const gate = new AdBreakGate();
    gate.start();
    gate.enter();
    gate.consider(false);
    expect(gate.show).toBeFalse();
    gate.consider(false);
    expect(gate.show).toBeFalse();
  });

  it('does not restart when the first Ionic enter arrives after the break has started', () => {
    const gate = new AdBreakGate();
    gate.start();
    gate.consider(true);
    gate.enter();
    gate.consider(true);
    expect(gate.show).toBeTrue();
    gate.complete();
    gate.consider(true);
    expect(gate.show).toBeFalse();
  });

  it('plays again the next time the page is opened', () => {
    const gate = new AdBreakGate();
    gate.start();
    gate.enter();
    gate.consider(true);
    const first = gate.opening;
    gate.complete();
    gate.leave();
    gate.enter();
    gate.consider(true);
    expect(gate.show).toBeTrue();
    expect(gate.opening).not.toBe(first);
  });

  it('stops when the visitor leaves mid-break and plays again on return', () => {
    const gate = new AdBreakGate();
    gate.start();
    gate.enter();
    gate.consider(true);
    gate.leave();
    expect(gate.show).toBeFalse();
    gate.enter();
    gate.consider(true);
    expect(gate.show).toBeTrue();
  });
});
