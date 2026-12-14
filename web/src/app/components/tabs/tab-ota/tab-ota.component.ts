import { CommonModule } from '@angular/common';
import { Component, OnDestroy } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

@Component({
  selector: 'app-tab-ota',
  standalone: true,
  imports: [CommonModule, MatButtonModule],
  templateUrl: './tab-ota.component.html',
  styleUrls: ['./tab-ota.component.scss']
})
export class TabOtaComponent implements OnDestroy {
  firmwareFile: File | null = null;
  littleFsFile: File | null = null;
  firmwareProgress = 0;
  littleFsProgress = 0;
  firmwareStatus = '';
  littleFsStatus = '';
  uploading = false;
  private reloadTimer: ReturnType<typeof setTimeout> | null = null;

  onFirmwareSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.firmwareFile = input.files?.[0] ?? null;
    this.firmwareStatus = '';
    this.firmwareProgress = 0;
  }

  onLittleFsSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.littleFsFile = input.files?.[0] ?? null;
    this.littleFsStatus = '';
    this.littleFsProgress = 0;
  }

  uploadFirmware(): void {
    const file = this.firmwareFile;
    if (!file || file.name.toLowerCase() !== 'firmware.bin') {
      this.firmwareStatus = 'Выберите файл с именем firmware.bin.';
      return;
    }
    if (file.size > 950 * 1024) {
      this.firmwareStatus = 'Файл превышает допустимый размер 950 КБ.';
      return;
    }

    const body = new FormData();
    body.append('firmware', file, 'firmware.bin');
    this.sendUpload('/update', body, 'firmware');
  }

  uploadLittleFs(): void {
    const file = this.littleFsFile;
    if (!file || file.name.toLowerCase() !== 'littlefs.bin') {
      this.littleFsStatus = 'Выберите файл с именем littlefs.bin.';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      this.littleFsStatus = 'Файл превышает допустимый размер 2 МБ.';
      return;
    }
    this.sendUpload('/updatefs', file, 'littlefs');
  }

  private sendUpload(url: string, body: FormData | File, kind: 'firmware' | 'littlefs'): void {
    if (this.uploading) return;

    this.uploading = true;
    const setProgress = (value: number) => {
      if (kind === 'firmware') this.firmwareProgress = value;
      else this.littleFsProgress = value;
    };
    const setStatus = (value: string) => {
      if (kind === 'firmware') this.firmwareStatus = value;
      else this.littleFsStatus = value;
    };

    setProgress(0);
    setStatus('Подготовка загрузки…');

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.timeout = 120000;
    if (kind === 'littlefs') xhr.setRequestHeader('X-Filename', 'littlefs.bin');

    xhr.upload.onprogress = event => {
      if (event.lengthComputable) {
        const percent = Math.round(event.loaded / event.total * 100);
        setProgress(percent);
        setStatus(`Загрузка: ${percent}%`);
      }
    };

    xhr.onload = () => {
      this.uploading = false;
      if (xhr.status >= 200 && xhr.status < 300) {
        setProgress(100);
        setStatus((xhr.responseText || 'Обновление принято.') + ' Ожидаем перезагрузку устройства…');
        this.scheduleReload();
      } else {
        setStatus(`Ошибка обновления (${xhr.status}): ${xhr.responseText || 'сервер отклонил файл'}`);
      }
    };

    xhr.onerror = () => {
      this.uploading = false;
      setStatus('Ошибка соединения во время загрузки. Проверьте связь с устройством.');
    };

    xhr.ontimeout = () => {
      this.uploading = false;
      setStatus('Истекло время ожидания ответа. Проверьте состояние устройства перед повторной попыткой.');
    };

    xhr.onabort = () => {
      this.uploading = false;
      setStatus('Загрузка отменена.');
    };

    xhr.send(body);
  }

  private scheduleReload(): void {
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => window.location.reload(), 12000);
  }

  ngOnDestroy(): void {
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
  }
}
