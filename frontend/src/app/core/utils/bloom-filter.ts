export class BloomFilter {
  private bits: Uint8Array;
  private readonly m: number;
  private readonly k: number;

  constructor(m: number, k: number, bits?: Uint8Array) {
    this.m = m;
    this.k = k;
    this.bits = bits || new Uint8Array(Math.ceil(m / 8));
  }

  private hash1(str: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i) & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
  }

  private hash2(str: string): number {
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
      hash = (Math.imul(hash, 33) + (str.charCodeAt(i) & 0xff)) >>> 0;
    }
    return hash >>> 0;
  }

  private getPositions(str: string): number[] {
    const h1 = this.hash1(str);
    const h2 = this.hash2(str);
    const positions: number[] = [];
    for (let i = 0; i < this.k; i++) {
      // эмуляция uint32-переполнения как в Go
      const pos = ((h1 + Math.imul(i, h2)) >>> 0) % this.m;
      positions.push(pos);
    }
    return positions;
  }

  private setBit(position: number): void {
    this.bits[position >>> 3] |= 1 << (position & 7);
  }

  private getBit(position: number): boolean {
    return (this.bits[position >>> 3] & (1 << (position & 7))) !== 0;
  }

  add(str: string): void {
    this.getPositions(str).forEach(pos => this.setBit(pos));
  }

  mightContain(str: string): boolean {
    return this.getPositions(str).every(pos => this.getBit(pos));
  }

  static fromBase64(m: number, k: number, base64: string): BloomFilter {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new BloomFilter(m, k, bytes);
  }
}