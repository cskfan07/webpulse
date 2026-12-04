import type { Strategy } from '../types/engine.js';
import { standardStrategy } from '../planning/ResourcePlanner.js';

/** This gate controls intervention only; it never controls monitoring. */
export class OptimizationController {
  private enabled = false;
  setEnabled(enabled: boolean): void { this.enabled = enabled; }
  isEnabled(): boolean { return this.enabled; }
  effective(proposed: Strategy): Strategy {
    return this.enabled ? { ...proposed } : { ...standardStrategy };
  }
}
