import * as THREE from 'three';

/**
 * Sanitizes custom license plate input to uppercase alphanumeric, spaces, and hyphens (max 8 chars).
 */
export function sanitizePlateText(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9 -]/g, '')
    .trim()
    .slice(0, 8);
  return cleaned.length > 0 ? cleaned : 'LANCER';
}

export class DynamicPlateTexture {
  public readonly texture: THREE.CanvasTexture;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private currentText = '';

  constructor(initialText = 'LANCER') {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 144;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D canvas context for license plate texture');
    }
    this.ctx = ctx;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.update(initialText);
  }

  public get text(): string {
    return this.currentText;
  }

  public update(rawText: string): string {
    const formatted = sanitizePlateText(rawText);
    if (formatted === this.currentText) {
      return formatted;
    }
    this.currentText = formatted;
    const { ctx, canvas } = this;
    const w = canvas.width;
    const h = canvas.height;

    // Crisp Australian slimline anodized white plate background with subtle brushed sheen
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#fafbfd');
    grad.addColorStop(0.5, '#f0f3f7');
    grad.addColorStop(1, '#e4e8ef');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Outer embossed dark slimline border
    ctx.strokeStyle = '#181c24';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);

    // Subtle metallic inner bevel line
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.strokeRect(17, 17, w - 34, h - 34);

    // Small mounting bolt circles
    ctx.fillStyle = '#adb5c2';
    for (const bx of [38, w - 38]) {
      ctx.beginPath();
      ctx.arc(bx, 34, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp condensed automotive plate lettering
    ctx.fillStyle = '#0e1218';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = formatted.length <= 6 ? 78 : formatted.length === 7 ? 68 : 60;
    ctx.font = `800 ${fontSize}px "SF Pro Display", "Segoe UI", system-ui, -apple-system, sans-serif`;
    ctx.fillText(formatted, w / 2, h / 2 + 4);

    // Subtle bottom Victorian-inspired micro caption
    ctx.fillStyle = '#1d4ed8';
    ctx.font = '700 13px "SF Pro Display", system-ui, sans-serif';
    ctx.fillText('CJ ACTIV · 2.0L', w / 2, h - 21);

    this.texture.needsUpdate = true;
    return formatted;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}
