import {
  AD_BREAK_SECONDS,
  AdBreakGate,
  HOUSE_COMPETITION_AD,
  HOUSE_COMPETITION_ADS,
  HOUSE_KIDS_ADS,
  adDurationSeconds,
  adFollowsMedia,
  competitionAdCreative,
  formatAdCountdown,
  kidsCompetitionAdCreative,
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
    expect(creative.href).toBe('https://fair-measure.com/login');
    expect(creative.ctaLabel).toBe('Scan to sign in');
    expect(creative.id).toBe('fair-measure-story');
  });

  it('rotates through poster-aligned Fair Measure house ads', () => {
    expect(HOUSE_COMPETITION_ADS.length).toBeGreaterThan(1);
    expect(HOUSE_COMPETITION_AD).toEqual(HOUSE_COMPETITION_ADS[0]);

    const ids = HOUSE_COMPETITION_ADS.map(() => competitionAdCreative().id);
    expect(new Set(ids).size).toBe(HOUSE_COMPETITION_ADS.length);
    expect(ids).toEqual(HOUSE_COMPETITION_ADS.map((ad) => ad.id));

    for (const ad of HOUSE_COMPETITION_ADS) {
      expect(ad.sponsor).toBe('Fair Measure');
      expect(ad.label).toBe('Advertisement');
      expect(ad.theme).toBeTruthy();
      expect(ad.href).toBe('https://fair-measure.com/login');
      expect(ad.ctaLabel).toBe('Scan to sign in');
      expect(ad.media?.type).toBe('video');
      expect(adFollowsMedia(ad)).toBeTrue();
      if (ad.media?.type === 'video') {
        expect(
          ad.media.src.includes('fair-measure-video-ad.mp4') ||
            ad.media.src.includes('fair-measure-story-ad.mp4'),
        ).toBeTrue();
        expect(ad.media.sound).toBeTrue();
        expect(ad.media.loop).toBeFalse();
      }
    }
    const story = HOUSE_COMPETITION_ADS[0];
    expect(story.id).toBe('fair-measure-story');
    expect(story.media?.type === 'video' && story.media.format).toBe('story');
    expect(story.media?.type === 'video' && story.media.src).toContain('fair-measure-story-ad.mp4');
    expect(HOUSE_COMPETITION_ADS[1].media?.type === 'video' && HOUSE_COMPETITION_ADS[1].media.poster).toContain(
      'fair-measure-poster.jpg',
    );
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

describe('kidsCompetitionAdCreative', () => {
  beforeEach(() => {
    resetCompetitionAdRotation();
  });

  it('uses the general pool when no usable ages are on the board', () => {
    const creative = kidsCompetitionAdCreative([]);
    expect(HOUSE_KIDS_ADS.general.map((ad) => ad.id)).toContain(creative.id);
    expect(creative.sponsor).toBe('Fair Measure Kids');
    expect(adFollowsMedia(creative)).toBeTrue();
    if (creative.media?.type === 'video') {
      expect(creative.media.src).toContain('family-loop.mp4');
      expect(creative.media.poster).toContain('family-poster.jpg');
      expect(creative.media.sound).toBeTrue();
    }
  });

  it('plays the family clip on every kids band', () => {
    for (const pool of Object.values(HOUSE_KIDS_ADS)) {
      for (const ad of pool) {
        expect(ad.media?.type).toBe('video');
        if (ad.media?.type === 'video') {
          expect(ad.media.src).toContain('family-loop.mp4');
          expect(ad.media.sound).toBeTrue();
        }
      }
    }
  });

  it('stays inside a single present band', () => {
    const earlyIds = new Set(HOUSE_KIDS_ADS.early.map((ad) => ad.id));
    for (let i = 0; i < 6; i += 1) {
      expect(earlyIds.has(kidsCompetitionAdCreative(['early']).id)).toBeTrue();
    }
  });

  it('picks at random among the bands present on the board', () => {
    const middleIds = new Set(HOUSE_KIDS_ADS.middle.map((ad) => ad.id));
    const teenIds = new Set(HOUSE_KIDS_ADS.teen.map((ad) => ad.id));
    // random() → 0.9 maps onto the second of [middle, teen].
    const creative = kidsCompetitionAdCreative(['middle', 'teen'], () => 0.9);
    expect(teenIds.has(creative.id)).toBeTrue();
    expect(middleIds.has(creative.id)).toBeFalse();
  });

  it('ignores unknown band keys and falls back to general', () => {
    const creative = kidsCompetitionAdCreative(['unknown', 'also-bad']);
    expect(HOUSE_KIDS_ADS.general.map((ad) => ad.id)).toContain(creative.id);
  });

  it('rotates within a band so the same opening sequence is not sticky', () => {
    const first = kidsCompetitionAdCreative(['early'], () => 0);
    const second = kidsCompetitionAdCreative(['early'], () => 0);
    expect(first.id).not.toBe(second.id);
    expect(HOUSE_KIDS_ADS.early.map((ad) => ad.id)).toContain(first.id);
    expect(HOUSE_KIDS_ADS.early.map((ad) => ad.id)).toContain(second.id);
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

  it('skips private competitions and member visits', () => {
    const gate = new AdBreakGate();
    gate.start();
    gate.enter();
    gate.consider(false);
    expect(gate.show).toBeFalse();
    gate.consider(false);
    expect(gate.show).toBeFalse();
  });

  it('dismisses a break that started before membership was known', () => {
    const gate = new AdBreakGate();
    gate.start();
    gate.enter();
    gate.consider(true);
    expect(gate.show).toBeTrue();
    gate.dismiss();
    expect(gate.show).toBeFalse();
    gate.consider(true);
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
