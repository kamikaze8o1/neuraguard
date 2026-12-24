/** Preallocated circular sample buffer. Zero allocations after construction. */
export class RingBuffer {
  readonly capacity: number;
  private readonly data: Float32Array;
  private write = 0;
  private filled = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.data = new Float32Array(capacity);
  }

  get length(): number {
    return this.filled;
  }

  push(sample: number): void {
    this.data[this.write] = sample;
    this.write = (this.write + 1) % this.capacity;
    if (this.filled < this.capacity) this.filled++;
  }

  pushBlock(block: ArrayLike<number>): void {
    for (let i = 0; i < block.length; i++) this.push(block[i]);
  }

  /** Copy the most recent `n` samples into `out` (oldest → newest). */
  readLatest(n: number, out: Float32Array | Float64Array): number {
    const count = Math.min(n, this.filled, out.length);
    const start = (this.write - count + this.capacity) % this.capacity;
    for (let i = 0; i < count; i++) out[i] = this.data[(start + i) % this.capacity];
    for (let i = count; i < out.length; i++) out[i] = 0;
    return count;
  }

  clear(): void {
    this.data.fill(0);
    this.write = 0;
    this.filled = 0;
  }
}
