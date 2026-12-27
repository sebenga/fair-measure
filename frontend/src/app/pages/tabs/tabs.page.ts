import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IonTabs } from '@ionic/angular/standalone';

import { AuthService } from '../../core/auth.service';
import { BottomNavComponent } from '../../shared/bottom-nav.component';
import { DemoGuideComponent } from '../../shared/demo-guide.component';

@Component({
  selector: 'fm-tabs',
  standalone: true,
  imports: [IonTabs, BottomNavComponent, DemoGuideComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-tabs>
      @if (!auth.isAuthenticated()) {
        <fm-bottom-nav slot="bottom" />
      }
    </ion-tabs>
    <fm-demo-guide />
  `,
})
export class TabsPage {
  readonly auth = inject(AuthService);
}
