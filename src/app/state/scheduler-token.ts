import { InjectionToken } from '@angular/core';
import { IntervalScheduler } from '../core/srs/interval-scheduler';
import type { Scheduler } from '../core/srs/types';

export const SCHEDULER = new InjectionToken<Scheduler>('SCHEDULER', {
  providedIn: 'root',
  factory: (): Scheduler => new IntervalScheduler(),
});
