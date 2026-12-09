// frontend/src/app/core/utils/bloom-filter-exact.ts

export class BloomFilterExact {
  private bits: BigInt64Array; // 64-битные слова, как в Go bitset.BitSet
  private readonly m: bigint;
  private readonly k: number;

  constructor(m: number, k: number) {
    this.m = BigInt(m);
    this.k = k;
    this.bits = new BigInt64Array(Math.ceil(m / 64));
  }

  // Упрощенный, но надежный 64-битный хеш (вариант cyrb64)
  private hash64(str: string, seed: number): bigint {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    // Объединяем два 32-битных числа в одно 64-битное BigInt
    return (BigInt(h2 >>> 0) << 32n) | BigInt(h1 >>> 0);
  }

  private getLocations(str: string): bigint[] {
    const h1 = this.hash64(str, 0);
    const h2 = this.hash64(str, 1);
    const locations: bigint[] = [];
    
    for (let i = 0; i < this.k; i++) {
      // Формула двойного хеширования: (h1 + i * h2) % m
      const loc = (h1 + BigInt(i) * h2) % this.m;
      locations.push(loc < 0n ? loc + this.m : loc); // Гарантируем положительное число
    }
    return locations;
  }

  private setBit(loc: bigint): void {
    const wordIndex = Number(loc / 64n);
    const bitIndex = Number(loc % 64n);
    this.bits[wordIndex] |= (1n << BigInt(bitIndex));
  }

  private getBit(loc: bigint): boolean {
    const wordIndex = Number(loc / 64n);
    const bitIndex = Number(loc % 64n);
    return (this.bits[wordIndex] & (1n << BigInt(bitIndex))) !== 0n;
  }

  add(str: string): void {
    this.getLocations(str).forEach(loc => this.setBit(loc));
  }

  mightContain(str: string): boolean {
    return this.getLocations(str).every(loc => this.getBit(loc));
  }

  // 🔥 КРИТИЧЕСКИ ВАЖНО: Go пишет uint64 в BigEndian. JS читает как LittleEndian.
  // Используем DataView для корректного преобразования.
  static fromBase64(m: number, k: number, base64: string): BloomFilterExact {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    
    const filter = new BloomFilterExact(m, k);
    const dataView = new DataView(bytes.buffer);
    
    // Читаем каждые 8 байт как BigEndian BigInt64
    for (let i = 0; i < bytes.length / 8; i++) {
      filter.bits[i] = dataView.getBigInt64(i * 8, false); // false = BigEndian
    }
    
    return filter;
  }
}