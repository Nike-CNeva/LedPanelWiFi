import { Component, ElementRef, NgZone, OnDestroy, ViewChild } from '@angular/core';

@Component({
  selector: 'app-live-preview',
  standalone: true,
  templateUrl: './live-preview.component.html',
  styleUrls: ['./live-preview.component.scss']
})
export class LivePreviewComponent implements OnDestroy {
  @ViewChild('canvas', { static: true }) canvas!: ElementRef<HTMLCanvasElement>;

  enabled = false;
  status = 'Предпросмотр выключен';
  previewBrightness = 100;

  private static readonly BRIGHTNESS_STORAGE_KEY = 'led-panel-preview-brightness';

  // Осветление только экранного предпросмотра: данные и яркость физических LED не меняются.
  private readonly previewGamma = Uint8Array.from(
    { length: 256 },
    (_, value) => Math.round(255 * Math.pow(value / 255, 0.5))
  );

  private socket: WebSocket | null = null;
  private latestFrame: Uint8Array | null = null;
  private renderRequest = 0;
  private gotFirstFrame = false;
  private reconnectTimer: number | null = null;
  private frameWatchdog: number | null = null;

  constructor(private zone: NgZone) {
    try {
      const savedBrightness = Number(window.localStorage.getItem(LivePreviewComponent.BRIGHTNESS_STORAGE_KEY));
      if (Number.isFinite(savedBrightness) && savedBrightness >= 10 && savedBrightness <= 200) {
        this.previewBrightness = savedBrightness;
      }
    } catch {
      // Предпросмотр должен работать и при запрете localStorage браузером.
    }
  }

  setPreviewBrightness(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    if (!Number.isFinite(value)) return;

    this.previewBrightness = Math.min(200, Math.max(10, Math.round(value)));
    try {
      window.localStorage.setItem(
        LivePreviewComponent.BRIGHTNESS_STORAGE_KEY,
        String(this.previewBrightness)
      );
    } catch {
      // Отсутствие localStorage не должно мешать регулировке яркости.
    }

    if (this.renderRequest) {
      cancelAnimationFrame(this.renderRequest);
      this.renderRequest = 0;
    }
    this.renderLatestFrame();
  }

  togglePreview(): void {
    if (this.enabled) {
      this.stopPreview();
      return;
    }

    this.enabled = true;
    this.status = 'Подключение к контроллеру...';
    this.connect();
  }

  private connect(): void {
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}/preview`);
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    this.gotFirstFrame = false;

    this.zone.runOutsideAngular(() => {
      socket.onopen = () => {
        this.armFrameWatchdog(socket);
        this.zone.run(() => {
          if (this.enabled) this.status = 'Соединение установлено, ожидание кадра...';
        });
      };

      socket.onmessage = (event: MessageEvent) => {
        if (!(event.data instanceof ArrayBuffer) || event.data.byteLength !== 16 * 12 * 3) return;
        this.latestFrame = new Uint8Array(event.data);
        this.armFrameWatchdog(socket);

        if (!this.gotFirstFrame) {
          this.gotFirstFrame = true;
          this.zone.run(() => {
            if (this.enabled) this.status = 'Предпросмотр работает · до 10 кадров/с';
          });
        }

        // Не копим очередь отрисовки: если браузер занят, показываем самый свежий кадр.
        if (!this.renderRequest) {
          this.renderRequest = requestAnimationFrame(() => this.renderLatestFrame());
        }
      };

      socket.onerror = () => {
        this.zone.run(() => {
          if (this.enabled) this.status = 'Ошибка соединения с каналом предпросмотра';
        });
      };

      socket.onclose = () => {
        if (this.socket === socket) this.socket = null;
        if (this.frameWatchdog !== null) {
          window.clearTimeout(this.frameWatchdog);
          this.frameWatchdog = null;
        }
        this.zone.run(() => {
          if (this.enabled) this.status = 'Связь потеряна, переподключение...';
        });
        this.scheduleReconnect();
      };
    });
  }

  private armFrameWatchdog(socket: WebSocket): void {
    if (this.frameWatchdog !== null) window.clearTimeout(this.frameWatchdog);
    this.frameWatchdog = window.setTimeout(() => {
      this.frameWatchdog = null;
      if (this.enabled && this.socket === socket && socket.readyState === WebSocket.OPEN) {
        this.zone.run(() => this.status = 'Кадры не поступают, восстанавливаю связь...');
        socket.close();
      }
    }, 2500);
  }

  private scheduleReconnect(): void {
    if (!this.enabled || this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.enabled) this.connect();
    }, 1000);
  }

  private renderLatestFrame(): void {
    this.renderRequest = 0;
    const frame = this.latestFrame;
    const canvas = this.canvas?.nativeElement;
    if (!frame || !canvas) return;

    const context = canvas.getContext('2d', { alpha: false });
    if (!context) return;

    const cell = 20;
    const radius = 7;
    const margin = 10;
    const brightnessScale = this.previewBrightness / 100;
    context.fillStyle = '#101820';
    context.fillRect(0, 0, canvas.width, canvas.height);

    let offset = 0;
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 16; x++) {
        const red = Math.min(255, Math.round(this.previewGamma[frame[offset++]] * brightnessScale));
        const green = Math.min(255, Math.round(this.previewGamma[frame[offset++]] * brightnessScale));
        const blue = Math.min(255, Math.round(this.previewGamma[frame[offset++]] * brightnessScale));
        context.fillStyle = `rgb(${red} ${green} ${blue})`;
        context.beginPath();
        context.arc(margin + x * cell + cell / 2, margin + y * cell + cell / 2, radius, 0, Math.PI * 2);
        context.fill();
      }
    }
  }

  private stopPreview(): void {
    this.enabled = false;
    this.status = 'Предпросмотр выключен';
    this.latestFrame = null;
    this.gotFirstFrame = false;

    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.frameWatchdog !== null) {
      window.clearTimeout(this.frameWatchdog);
      this.frameWatchdog = null;
    }

    if (this.renderRequest) {
      cancelAnimationFrame(this.renderRequest);
      this.renderRequest = 0;
    }

    if (this.socket) {
      this.socket.onopen = null;
      this.socket.onmessage = null;
      this.socket.onerror = null;
      this.socket.onclose = null;
      this.socket.close();
      this.socket = null;
    }
  }

  ngOnDestroy(): void {
    this.stopPreview();
  }
}
