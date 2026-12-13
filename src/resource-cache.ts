/** Share pending loads and retain only a bounded least-recently-used result set. */
export class ResourceCache<T> {
  private entries = new Map<string, { promise: Promise<T>; weight: number; value?: T }>();
  private readonly maximumWeight: number;
  private readonly maximumEntries: number;
  private readonly weight: (value: T) => number;
  constructor(maximumWeight: number, maximumEntries: number, weight: (value: T) => number) {
    this.maximumWeight = maximumWeight; this.maximumEntries = maximumEntries; this.weight = weight;
  }
  get size() { return this.entries.size; }
  get retainedWeight() { return [...this.entries.values()].reduce((total, entry) => total + entry.weight, 0); }
  /** Read synchronously during mount without changing LRU order in render. */
  peek(key: string): T | undefined { return this.entries.get(key)?.value; }
  read(key: string, load: () => Promise<T>): Promise<T> {
    const existing = this.entries.get(key);
    if (existing) { this.entries.delete(key); this.entries.set(key, existing); return existing.promise; }
    const entry: { promise: Promise<T>; weight: number; value?: T } = { promise: Promise.resolve().then(load), weight: 0 };
    this.entries.set(key, entry);
    entry.promise = entry.promise.then(value => {
      if (this.entries.get(key) !== entry) return value;
      entry.weight = this.weight(value);
      entry.value = value;
      if (!Number.isFinite(entry.weight) || entry.weight > this.maximumWeight) this.entries.delete(key);
      else {
        // Pending requests carry no decoded pixels; do not evict their promises
        // and accidentally start duplicate work while they are still loading.
        for (const [oldKey, old] of this.entries) {
          if (this.retainedWeight <= this.maximumWeight && [...this.entries.values()].filter(item => item.weight > 0).length <= this.maximumEntries) break;
          if (old.weight > 0) this.entries.delete(oldKey);
        }
      }
      return value;
    }, error => { if (this.entries.get(key) === entry) this.entries.delete(key); throw error; });
    return entry.promise;
  }
  remove(matches: (key: string) => boolean) { for (const key of this.entries.keys()) if (matches(key)) this.entries.delete(key); }
  clear() { this.entries.clear(); }
}
