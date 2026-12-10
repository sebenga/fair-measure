import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  effect,
  input,
  viewChild,
} from '@angular/core';
import { Chart, type ChartConfiguration, registerables } from 'chart.js';

Chart.register(...registerables);

export type LineSeries = {
  label: string;
  data: number[];
  color?: string;
};

/**
 * Thin Chart.js line wrapper for staff analytics trends.
 */
@Component({
  selector: 'fm-line-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #canvas aria-hidden="true"></canvas>`,
  styles: `
    :host {
      display: block;
      position: relative;
      width: 100%;
      height: 220px;
    }
    canvas {
      width: 100% !important;
      height: 100% !important;
    }
  `,
})
export class LineChartComponent implements AfterViewInit, OnDestroy {
  readonly labels = input.required<string[]>();
  readonly series = input.required<LineSeries[]>();

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private chart: Chart | null = null;
  private ready = false;

  constructor() {
    effect(() => {
      this.labels();
      this.series();
      if (this.ready) this.render();
    });
  }

  ngAfterViewInit(): void {
    this.ready = true;
    this.render();
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
    this.chart = null;
  }

  private render(): void {
    const canvas = this.canvas().nativeElement;
    const labels = this.labels();
    const series = this.series();
    const config: ChartConfiguration<'line'> = {
      type: 'line',
      data: {
        labels,
        datasets: series.map((row, index) => ({
          label: row.label,
          data: row.data,
          borderColor: row.color ?? COLORS[index % COLORS.length],
          backgroundColor: 'transparent',
          tension: 0.3,
          pointRadius: labels.length > 40 ? 0 : 2,
          borderWidth: 2,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: series.length > 1,
            labels: { boxWidth: 10, font: { size: 11 } },
          },
        },
        scales: {
          x: {
            ticks: {
              maxRotation: 0,
              autoSkip: true,
              maxTicksLimit: 8,
              font: { size: 10 },
            },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { precision: 0, font: { size: 10 } },
            grid: { color: 'rgba(127,127,127,0.15)' },
          },
        },
      },
    };

    if (this.chart) {
      this.chart.data = config.data!;
      this.chart.update();
      return;
    }
    this.chart = new Chart(canvas, config);
  }
}

const COLORS = ['#0f766e', '#2563eb', '#b45309', '#7c3aed'];
