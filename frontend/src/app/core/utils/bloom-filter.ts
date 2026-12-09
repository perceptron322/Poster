// frontend/src/app/core/utils/bloom-filter.ts

/**
 * Клиентская реализация фильтра Блума.
 * Позволяет проверить принадлежность элемента множеству с возможными
 * ложноположительными срабатываниями, но без ложноотрицательных.
 */
export class BloomFilter {
  private bits: Uint8Array;
  private readonly numBits: number;
  private readonly numHashes: number;

  constructor(numBits: number, numHashes: number, bits?: Uint8Array) {
    this.numBits = numBits;
    this.numHashes = numHashes;
    this.bits = bits || new Uint8Array(Math.ceil(numBits / 8));
  }

  /**
   * Две базовые хеш-функции (FNV-1a варианты с разными seed).
   * Используем их для получения k хешей по формуле: h_i(x) = h1(x) + i * h2(x)
   */
  private hash1(str: string): number {
    let hash = 0x811c9dc5; // FNV offset basis
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = (hash * 0x01000193) >>> 0; // FNV prime
    }
    return hash;
  }

  private hash2(str: string): number {
    let hash = 5381; // djb2 seed
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0;
    }
    return hash;
  }

  /**
   * Вычисляет k позиций битов для заданной строки.
   */
  private getPositions(str: string): number[] {
    const h1 = this.hash1(str);
    const h2 = this.hash2(str);
    const positions: number[] = [];
    for (let i = 0; i < this.numHashes; i++) {
      positions.push((h1 + i * h2) % this.numBits);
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

  /**
   * Добавляет элемент в фильтр.
   */
  add(str: string): void {
    this.getPositions(str).forEach(pos => this.setBit(pos));
  }

  /**
   * Проверяет, возможно ли, что элемент присутствует в множестве.
   * @returns true — элемент, вероятно, есть (возможна ложная тревога)
   *          false — элемента точно нет
   */
  mightContain(str: string): boolean {
    return this.getPositions(str).every(pos => this.getBit(pos));
  }

  /**
   * Загружает фильтр из base64-строки (формат, который отдает бэкенд).
   */
  static fromBase64(numBits: number, numHashes: number, base64: string): BloomFilter {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new BloomFilter(numBits, numHashes, bytes);
  }
}