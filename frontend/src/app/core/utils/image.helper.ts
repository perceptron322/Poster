export class ImageHelper {
  private static readonly BACKEND_URL = 'http://localhost:8081';
  
  private static readonly FALLBACK_IMAGE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300'%3E%3Crect width='100%25' height='100%25' fill='%23e0e0e0'/%3E%3Ctext x='50%25' y='50%25' dominant-baseline='middle' text-anchor='middle' font-family='sans-serif' font-size='16' fill='%23757575'%3EНет изображения%3C/text%3E%3C/svg%3E";

  static getImageUrl(cover: string | undefined | null): string {
    if (!cover) return this.FALLBACK_IMAGE;
    
    // Если это уже полный URL, возвращаем как есть
    if (cover.startsWith('http://') || cover.startsWith('https://')) {
      return cover;
    }
    
    // Если это относительный путь, добавляем URL бэкенда
    const cleanPath = cover.startsWith('/') ? cover.substring(1) : cover;
    return `${this.BACKEND_URL}/${cleanPath}`;
  }

  static getFallbackImage(): string {
    return this.FALLBACK_IMAGE;
  }
}