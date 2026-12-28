import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { SchoolReport } from '../../core/kids.models';
import { kidsCategoryLook, kidsPoints } from '../../core/kids-ui';
import { shareKidsCard } from './kids-share';

/** One child's School Development Report for one term. */
@Component({
  selector: 'fm-school-report',
  standalone: true,
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = report();
    <article class="report">
      <header>
        <p class="kicker">School Development Report</p>
        <h2>{{ who() }}</h2>
        <p class="meta">
          {{ r.term.label }} · {{ r.phase.label }}
          @if (r.grade) {
            · Grade {{ r.grade === '0' ? 'R' : r.grade }}
          }
          · {{ r.term.starts_on | date: 'd MMM' }} to {{ r.term.ends_on | date: 'd MMM' }}
        </p>
      </header>

      <section>
        <h3>Development areas</h3>
        <ul class="spokes">
          @for (spoke of r.spokes; track spoke.key) {
            <li>
              <span class="dot" [style.background]="color(spoke.key)"></span>
              <span class="label">{{ spoke.label }}</span>
              <span class="bar"><i [style.width.%]="spoke.percent" [style.background]="color(spoke.key)"></i></span>
              <span class="num">{{ spoke.percent }}%</span>
              <small>{{ spoke.sessions ?? 0 }} time{{ spoke.sessions === 1 ? '' : 's' }} · {{ points(spoke.points) }} pts</small>
            </li>
          }
        </ul>
      </section>

      <section>
        <h3>Attendance</h3>
        <p>
          {{ r.attendance.days_present }} of {{ r.attendance.days_expected }} school days recorded
          ({{ rate() }}%)
          @if (r.attendance.days_excused) {
            · {{ r.attendance.days_excused }} excused
          }
        </p>
      </section>

      @if (r.extra_mural.length) {
        <section>
          <h3>Extra-mural</h3>
          <ul class="plain">
            @for (row of r.extra_mural; track row.activity) {
              <li>
                <span>{{ row.activity }}</span>
                <strong>{{ row.sessions }} session{{ row.sessions === 1 ? '' : 's' }}</strong>
              </li>
            }
          </ul>
        </section>
      }

      @if (r.marks.length) {
        <section>
          <h3>Marks</h3>
          <ul class="plain">
            @for (mark of r.marks; track $index) {
              <li>
                <span>{{ mark.subject }}</span>
                <strong>
                  {{ mark.mark }}%
                  @if (mark.delta_vs_last_term !== null) {
                    <small>({{ mark.delta_vs_last_term > 0 ? '+' : '' }}{{ mark.delta_vs_last_term }} on last term)</small>
                  }
                </strong>
              </li>
            }
          </ul>
        </section>
      }

      @if (r.highlights?.length) {
        <section>
          <h3>Highlights</h3>
          <ul class="bullets">
            @for (line of r.highlights; track $index) {
              <li>{{ line }}</li>
            }
          </ul>
        </section>
      }

      @if (r.witness_notes.length) {
        <section>
          <h3>Notes from school</h3>
          <ul class="bullets">
            @for (note of r.witness_notes.slice(0, 5); track $index) {
              <li><strong>{{ note.witness_label }}:</strong> {{ note.note }}</li>
            }
          </ul>
        </section>
      }

      @if (r.growth_area; as area) {
        <section class="growth">
          <h3>Next focus: {{ area.label || area.spoke }}</h3>
          <p>{{ area.suggestion }}</p>
        </section>
      }

      @if (r.flags?.length) {
        <section class="private">
          <h3>Private support notes</h3>
          <p class="meta">Only you see these. They are left out of shared images and printouts.</p>
          <ul class="bullets">
            @for (flag of r.flags; track flag.id) {
              <li><strong>{{ flag.label }}</strong> · {{ flag.witness_label }} {{ flag.note }}</li>
            }
          </ul>
        </section>
      }
    </article>
  `,
  styles: [
    `
      .report {
        display: grid;
        gap: 14px;
        padding: 20px;
        border-radius: 18px;
        background: var(--fm-surface, #fff);
        color: var(--fm-ink);
        border: 1px solid var(--fm-line, rgba(15, 23, 42, 0.1));
      }
      h2 { margin: 2px 0; font-size: 1.4rem; }
      h3 { margin: 0 0 6px; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ion-color-medium); }
      p { margin: 0; }
      .kicker { font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--ion-color-primary); }
      .meta { font-size: 0.85rem; color: var(--ion-color-medium); }
      ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
      .spokes li { display: grid; grid-template-columns: 10px minmax(0, 1.2fr) minmax(60px, 1fr) 40px; gap: 2px 8px; align-items: center; font-size: 0.88rem; }
      .spokes small { grid-column: 2 / -1; color: var(--ion-color-medium); }
      .dot { width: 10px; height: 10px; border-radius: 50%; }
      .bar { height: 8px; border-radius: 8px; background: var(--fm-chip-bg, #eef2f6); overflow: hidden; }
      .bar i { display: block; height: 100%; }
      .num { text-align: right; font-weight: 700; }
      .plain li { display: flex; justify-content: space-between; gap: 12px; font-size: 0.9rem; }
      .bullets { list-style: disc; padding-left: 18px; font-size: 0.9rem; }
      .growth { padding: 10px 12px; border-radius: 12px; background: var(--fm-chip-bg, #f1f5f9); }
      .private { padding: 10px 12px; border-radius: 12px; border: 1px dashed var(--ion-color-warning); display: grid; gap: 6px; }
    `,
  ],
})
export class SchoolReportComponent {
  readonly report = input.required<SchoolReport>();
  readonly who = computed(() => this.report().name || this.report().child_first_name || '');
  readonly rate = computed(() => Math.round((this.report().attendance.rate || 0) * 100));
  readonly points = kidsPoints;

  color(key: string): string {
    return kidsCategoryLook(key).color;
  }
}

function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Print a one-page A4 copy for the parent-teacher meeting. */
export function printSchoolReport(report: SchoolReport): void {
  const list = (title: string, rows: string[]) =>
    rows.length ? `<h3>${esc(title)}</h3><ul>${rows.map((row) => `<li>${row}</li>`).join('')}</ul>` : '';
  const spokes = report.spokes
    .map((s) => {
      const c = kidsCategoryLook(s.key).color;
      return `<tr><td>${esc(s.label)}</td><td class="b"><span style="width:${s.percent}%;background:${c}"></span></td>
        <td>${s.percent}%</td><td>${s.sessions ?? 0} time${s.sessions === 1 ? '' : 's'}</td><td>${kidsPoints(s.points)} pts</td></tr>`;
    })
    .join('');
  const a = report.attendance;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>School Development Report</title>
  <style>
  @page { size: A4; margin: 14mm; }
  body { font: 11pt/1.4 system-ui, sans-serif; color: #0f172a; margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  h1 { font-size: 20pt; margin: 0; } h3 { font-size: 10pt; text-transform: uppercase; letter-spacing: .06em; color: #475569; margin: 14px 0 4px; }
  p { margin: 0; } ul { margin: 0; padding-left: 18px; }
  table { width: 100%; border-collapse: collapse; } td { padding: 4px 6px; border-bottom: 1px solid #e2e8f0; }
  td.b { width: 30%; } td.b span { display: block; height: 8px; border-radius: 4px; }
  </style></head><body>
  <p>School Development Report</p>
  <h1>${esc(report.name || report.child_first_name)}</h1>
  <p>${esc(report.term.label)} · ${esc(report.phase.label)}${report.grade ? ` · Grade ${esc(report.grade === '0' ? 'R' : report.grade)}` : ''}</p>
  <h3>Development areas</h3><table>${spokes}</table>
  <h3>Attendance</h3><p>${a.days_present} of ${a.days_expected} school days recorded (${Math.round(a.rate * 100)}%)${a.days_excused ? ` · ${a.days_excused} excused` : ''}</p>
  ${list('Extra-mural', report.extra_mural.map((r) => `${esc(r.activity)}: ${r.sessions} session${r.sessions === 1 ? '' : 's'}`))}
  ${list('Marks', report.marks.slice(0, 10).map((m) => `${esc(m.subject)}: ${esc(m.mark)}%${m.delta_vs_last_term !== null ? ` (${m.delta_vs_last_term > 0 ? '+' : ''}${m.delta_vs_last_term} on last term)` : ''}`))}
  ${list('Highlights', (report.highlights ?? []).map(esc))}
  ${list('Notes from school', report.witness_notes.slice(0, 5).map((n) => `<strong>${esc(n.witness_label)}:</strong> ${esc(n.note)}`))}
  ${report.growth_area ? `<h3>Next focus: ${esc(report.growth_area.label || report.growth_area.spoke)}</h3><p>${esc(report.growth_area.suggestion)}</p>` : ''}
  </body></html>`;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc || !frame.contentWindow) return;
  doc.open();
  doc.write(html);
  doc.close();
  frame.contentWindow.focus();
  frame.contentWindow.print();
  setTimeout(() => frame.remove(), 1000);
}

/** Share an image of the report. Callers pass the shared copy, which has no flags. */
export function shareSchoolReport(report: SchoolReport): Promise<void> {
  const a = report.attendance;
  const lines = [`Attendance: ${a.days_present} of ${a.days_expected} school days`];
  for (const row of report.extra_mural.slice(0, 2)) lines.push(`${row.activity}: ${row.sessions} session${row.sessions === 1 ? '' : 's'}`);
  if (report.growth_area) lines.push(`Next focus: ${report.growth_area.label || report.growth_area.spoke}`);
  return shareKidsCard({
    title: 'School Development Report',
    subtitle: `${report.term.label} · ${report.phase.label}`,
    name: report.name || report.child_first_name || '',
    total: report.total_points ?? '0',
    slices: report.spokes,
    lines,
  });
}
