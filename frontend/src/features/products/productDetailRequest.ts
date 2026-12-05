/** Ordinary foreground UI deadline in either mode; no retries or adaptive decisions. */
export function withDetailDeadline<T>(request: (signal: AbortSignal) => Promise<T>, lifetime: AbortSignal, deadlineMs = 15000): Promise<T> {
  return new Promise((resolve, reject) => {
    if (lifetime.aborted) { reject(new Error('Product request cancelled')); return; }
    const controller = new AbortController();
    let settled = false;
    const finish = (complete: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      lifetime.removeEventListener('abort', cancel);
      complete();
    };
    const cancel = () => finish(() => { controller.abort(); reject(new Error('Product request cancelled')); });
    const timer = setTimeout(() => finish(() => { controller.abort(); reject(new Error('Product request timed out. Try again.')); }), deadlineMs);
    lifetime.addEventListener('abort', cancel, { once: true });
    // A late response after cancellation or timeout must not replace the terminal state.
    Promise.resolve().then(() => {
      if (controller.signal.aborted) throw new Error('Product request cancelled');
      return request(controller.signal);
    }).then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
  });
}
