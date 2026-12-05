import { AdaptiveRequestScheduler } from '@webpulse/core';

export const publicRequestScheduler = new AdaptiveRequestScheduler();
export const backgroundBlocked = () => document.hidden || navigator.onLine === false;
