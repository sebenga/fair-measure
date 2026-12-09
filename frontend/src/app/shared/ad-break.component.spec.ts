import {
  ComponentFixture,
  TestBed,
  discardPeriodicTasks,
  fakeAsync,
  flushMicrotasks,
  tick,
} from '@angular/core/testing';

import { HOUSE_COMPETITION_AD, type AdCreative } from '../core/ad-break';
import { AD_SKIP_ARM_MS, AdBreakComponent } from './ad-break.component';

describe('AdBreakComponent', () => {
  let fixture: ComponentFixture<AdBreakComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AdBreakComponent] });
  });

  afterEach(() => {
    fixture?.destroy();
  });

  function setup(creative?: AdCreative): AdBreakComponent {
    fixture = TestBed.createComponent(AdBreakComponent);
    if (creative) fixture.componentRef.setInput('creative', creative);
    fixture.detectChanges();
    flushMicrotasks();
    return fixture.componentInstance;
  }

  function mockVideoDuration(seconds: number): HTMLVideoElement {
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { configurable: true, get: () => seconds });
    Object.defineProperty(video, 'currentTime', {
      configurable: true,
      get: () => 0,
      set() {},
    });
    return video;
  }

  it('shows a video house ad with sound controls and a skip button', fakeAsync(() => {
    setup();
    const root = fixture.nativeElement as HTMLElement;
    expect(document.body.contains(root)).toBeTrue();
    expect(root.textContent).toContain('Advertisement');
    expect(root.textContent).toContain('Fair Measure');
    expect(root.textContent).toContain('Every point, counted in the open.');
    expect(root.textContent).toContain('Competition opens when the advert ends');
    expect(root.textContent).toContain('Skip ad');
    expect(root.textContent).not.toContain('0:30');

    const shell = root.querySelector('[data-ad-break]');
    expect(shell?.getAttribute('role')).toBe('dialog');
    expect(shell?.getAttribute('data-theme')).toBe('teal');

    const video = root.querySelector('video') as HTMLVideoElement;
    expect(video.getAttribute('src')).toContain('fair-measure-video-ad.mp4');
    expect(video.hasAttribute('playsinline')).toBeTrue();
    expect(video.loop).toBeFalse();

    const skip = root.querySelector('button.skip') as HTMLButtonElement;
    expect(skip).toBeTruthy();

    const link = root.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://fair-measure.com/');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toContain('noopener');
    discardPeriodicTasks();
  }));

  it('uses the video length for the countdown and ends when the clip ends', fakeAsync(() => {
    const component = setup();
    let finished = 0;
    component.finished.subscribe(() => {
      finished += 1;
    });

    const video = mockVideoDuration(8);
    video.dispatchEvent(new Event('loadedmetadata'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('0:08');
    expect(fixture.nativeElement.textContent).toContain('Competition opens in');

    Object.defineProperty(video, 'currentTime', {
      configurable: true,
      get: () => 8,
      set() {},
    });
    video.dispatchEvent(new Event('ended'));
    fixture.detectChanges();
    expect(finished).toBe(1);
    discardPeriodicTasks();
  }));

  it('exits early when Skip is pressed', fakeAsync(() => {
    const component = setup();
    let finished = 0;
    component.finished.subscribe(() => {
      finished += 1;
    });

    const skip = fixture.nativeElement.querySelector('button.skip') as HTMLButtonElement;
    skip.click();
    expect(finished).toBe(0);

    tick(AD_SKIP_ARM_MS);
    fixture.detectChanges();
    skip.click();
    expect(finished).toBe(1);
    discardPeriodicTasks();
  }));

  it('exits early on Escape for a timed image creative', fakeAsync(() => {
    const creative: AdCreative = {
      ...HOUSE_COMPETITION_AD,
      durationSeconds: 3,
      media: { type: 'image', src: 'assets/landing/hero.jpg', alt: 'Board' },
      href: 'https://fair-measure.com/',
    };
    const component = setup(creative);
    let finished = 0;
    component.finished.subscribe(() => {
      finished += 1;
    });

    expect(fixture.nativeElement.textContent).toContain('0:03');
    const link = fixture.nativeElement.querySelector('a') as HTMLAnchorElement;
    link.addEventListener('click', (event) => event.preventDefault());
    link.click();
    expect(finished).toBe(0);

    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(finished).toBe(0);

    tick(AD_SKIP_ARM_MS);
    fixture.detectChanges();
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(finished).toBe(1);
    discardPeriodicTasks();
  }));

  it('counts down and then finishes when not skipped', fakeAsync(() => {
    const creative: AdCreative = {
      ...HOUSE_COMPETITION_AD,
      durationSeconds: 3,
      media: undefined,
    };
    const component = setup(creative);
    let finished = 0;
    component.finished.subscribe(() => {
      finished += 1;
    });

    tick(1000);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('0:02');
    expect(finished).toBe(0);

    tick(2000);
    fixture.detectChanges();
    expect(finished).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('0:00');
  }));

  it('renders an image creative in the same countdown slot', fakeAsync(() => {
    const creative: AdCreative = {
      ...HOUSE_COMPETITION_AD,
      durationSeconds: 5,
      media: { type: 'image', src: 'assets/landing/hero.jpg', alt: 'Sponsor board' },
    };
    setup(creative);
    const image = fixture.nativeElement.querySelector('img') as HTMLImageElement;
    expect(image.getAttribute('src')).toContain('hero.jpg');
    expect(image.alt).toBe('Sponsor board');
    expect(fixture.nativeElement.querySelector('.mark')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('0:05');
    expect(fixture.nativeElement.querySelector('button.skip')).toBeTruthy();
    discardPeriodicTasks();
  }));

  it('renders a video creative with sound enabled by default', fakeAsync(() => {
    const creative: AdCreative = {
      ...HOUSE_COMPETITION_AD,
      media: {
        type: 'video',
        src: 'assets/marketing/fair-measure-video-ad.mp4',
        poster: 'assets/landing/hero.jpg',
        sound: true,
        loop: false,
      },
    };
    setup(creative);
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    expect(video.getAttribute('src')).toContain('fair-measure-video-ad.mp4');
    expect(video.autoplay).toBeTrue();
    expect(video.hasAttribute('playsinline')).toBeTrue();
    expect(video.getAttribute('poster')).toContain('hero.jpg');
    expect(video.loop).toBeFalse();
    discardPeriodicTasks();
  }));

  it('marks reduced motion so the decorative animation can stop', fakeAsync(() => {
    spyOn(window, 'matchMedia').and.returnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      },
    } as MediaQueryList);
    setup({ ...HOUSE_COMPETITION_AD, durationSeconds: 2, media: undefined });
    expect(fixture.nativeElement.classList.contains('is-reduced-motion')).toBeTrue();
    discardPeriodicTasks();
  }));
});
