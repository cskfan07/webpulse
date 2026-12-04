import type { Prediction, Strategy } from '../types/engine.js';

export const standardStrategy: Strategy = { imageQuality: 'high', reason: 'Standard storefront resource policy.' };

export function planResources(prediction: Prediction): Strategy {
  if (prediction.state === 'degrading' || prediction.state === 'offline') {
    return { imageQuality: 'low', reason: 'Reduce image transfer size for subsequent resource loads.' };
  }
  return { ...standardStrategy };
}
