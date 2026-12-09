import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { catchError, of, tap } from 'rxjs';

import { environment } from '../../environments/environment';
import { COPYRIGHT_OWNER, CompanyLegal, LEGAL_FALLBACK } from './legal';

@Injectable({ providedIn: 'root' })
export class CompanyLegalService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBaseUrl;

  private readonly companySignal = signal<CompanyLegal>({ ...LEGAL_FALLBACK });
  private loaded = false;

  readonly company = this.companySignal.asReadonly();
  readonly displayName = computed(
    () => this.companySignal().legal_name || this.companySignal().product || 'Fair Measure',
  );
  /** Fixed statutory notice. Not replaced when the company-details API is blank. */
  readonly copyrightLine = computed(() => COPYRIGHT_OWNER.notice);

  snapshot(): CompanyLegal {
    return this.companySignal();
  }

  /** Load once for footers and the public legal page. Safe if the request fails. */
  ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.http
      .get<CompanyLegal>(`${this.base}/legal/company`)
      .pipe(
        catchError(() => of(null)),
        tap((row) => {
          if (row) this.companySignal.set(this.normalize(row));
        }),
      )
      .subscribe();
  }

  refresh() {
    return this.http.get<CompanyLegal>(`${this.base}/legal/company`).pipe(
      tap((row) => this.companySignal.set(this.normalize(row))),
      catchError(() => {
        return of(this.companySignal());
      }),
    );
  }

  save(body: Partial<CompanyLegal>) {
    return this.http.patch<CompanyLegal>(`${this.base}/platform/admin/legal`, body).pipe(
      tap((row) => this.companySignal.set(this.normalize(row))),
    );
  }

  /** Keep a saved value, and fall back when the API field is still empty. */
  private filled(value: string | null | undefined, fallback: string): string {
    const text = (value ?? '').trim();
    return text || fallback;
  }

  private address(
    incoming: CompanyLegal['physical_address'] | undefined,
    fallback: CompanyLegal['physical_address'],
  ): CompanyLegal['physical_address'] {
    return {
      street: this.filled(incoming?.street, fallback.street),
      suburb: this.filled(incoming?.suburb, fallback.suburb),
      city: this.filled(incoming?.city, fallback.city),
      province: this.filled(incoming?.province, fallback.province),
      postal_code: this.filled(incoming?.postal_code, fallback.postal_code),
    };
  }

  private normalize(row: CompanyLegal): CompanyLegal {
    const base = LEGAL_FALLBACK;
    return {
      ...base,
      ...row,
      product: this.filled(row.product, base.product),
      legal_name: this.filled(row.legal_name, base.legal_name),
      trading_name: this.filled(row.trading_name, base.trading_name),
      registration_number: this.filled(row.registration_number, base.registration_number),
      vat_number: this.filled(row.vat_number, base.vat_number),
      email: this.filled(row.email, base.email),
      phone: this.filled(row.phone, base.phone),
      website: this.filled(row.website, base.website),
      information_officer_name: this.filled(
        row.information_officer_name,
        base.information_officer_name,
      ),
      information_officer_email: this.filled(
        row.information_officer_email,
        base.information_officer_email,
      ),
      copyright_holder: this.filled(
        row.copyright_holder || row.legal_name,
        base.copyright_holder,
      ),
      copyright_start_year: row.copyright_start_year || base.copyright_start_year,
      governing_law: this.filled(row.governing_law, base.governing_law),
      privacy_policy_effective_date:
        row.privacy_policy_effective_date || base.privacy_policy_effective_date,
      terms_effective_date: row.terms_effective_date || base.terms_effective_date,
      directors: row.directors?.filter(Boolean).length ? [...row.directors] : [...base.directors],
      trademarks: row.trademarks?.length ? [...row.trademarks] : [...base.trademarks],
      physical_address: this.address(row.physical_address, base.physical_address),
      postal_address: this.address(row.postal_address, base.postal_address),
    };
  }
}
