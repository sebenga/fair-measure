import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton, IonContent, IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { helpCircleOutline } from 'ionicons/icons';

@Component({
  selector: 'fm-not-found',
  standalone: true,
  imports: [IonContent, IonIcon, IonButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ion-page' },
  template: `
    <ion-content>
      <div class="fm-empty">
        <ion-icon name="help-circle-outline" aria-hidden="true" />
        <h3>This page does not exist</h3>
        <p>The link may be out of date, or the address was typed wrong.</p>
        <ion-button (click)="home()">Back to home</ion-button>
      </div>
    </ion-content>
  `,
})
export class NotFoundPage {
  private readonly router = inject(Router);

  constructor() {
    addIcons({ helpCircleOutline });
  }

  home(): void {
    void this.router.navigateByUrl('/');
  }
}
