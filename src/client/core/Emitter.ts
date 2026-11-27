/** Tiny typed event emitter used to decouple modules. */
export class Emitter<E extends { [K in keyof E]: unknown }> {
  private handlers = new Map<keyof E, Set<(v: never) => void>>();

  on<K extends keyof E>(event: K, fn: (v: E[K]) => void): () => void {
    let set = this.handlers.get(event);
    if (!set) { set = new Set(); this.handlers.set(event, set); }
    set.add(fn as (v: never) => void);
    return () => { set.delete(fn as (v: never) => void); };
  }

  emit<K extends keyof E>(event: K, value: E[K]): void {
    this.handlers.get(event)?.forEach((fn) => (fn as (v: E[K]) => void)(value));
  }
}
