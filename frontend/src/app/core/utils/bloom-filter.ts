// frontend/src/app/core/utils/bloom-filter.ts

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
      hash ^= str.charCodeAt(i);
      // Math.imul обеспечивает 32-битное целочисленное умножение, как в Go
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0; // Беззнаковый сдвиг гарантирует uint32
  }

  private hash2(str: string): number {
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0;
    }
    return hash >>> 0;
  }

  private getPositions(str: string): number[] {
    const h1 = this.hash1(str);
    const h2 = this.hash2(str);
    const positions: number[] = [];
    
    for (let i = 0; i < this.k; i++) {
      // Формула Кирша-Митценмахера, идентичная Go
      let pos = (h1 + i * h2) % this.m;
      // В JS оператор % может возвращать отрицательные числа для отрицательного делимого,
      // хотя здесь h1 и h2 положительны, это хорошая практика безопасности
      if (pos < 0) pos += this.m;
      positions.push(pos);
    }
    return positions;
  }

  private setBit(position: number): void {
    const byteIndex = Math.floor(position / 8);
    const bitIndex = position % 8;
    this.bits[byteIndex] |= (1 << bitIndex);
  }

  private getBit(position: number): boolean {
    const byteIndex = Math.floor(position / 8);
    const bitIndex = position % 8;
    return (this.bits[byteIndex] & (1 << bitIndex)) !== 0;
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