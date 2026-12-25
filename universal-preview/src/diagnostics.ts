import type { CardDiagLabel, DiagEntry, DiagReason } from './types';

const MAX_ERRORS = 15;

export class Diagnostics {
  private readonly counts: Record<DiagReason, number> = {
    matched: 0,
    playing: 0,
    noUrl: 0,
    saveDataSkip: 0,
    capSkip: 0,
    csp: 0,
    autoplay: 0,
    mediaErr: 0,
  };
  private readonly errors: DiagEntry[] = [];

  record(reason: DiagReason, detail?: string): void {
    this.counts[reason] += 1;
    if (detail && (reason === 'csp' || reason === 'autoplay' || reason === 'mediaErr')) {
      this.errors.push({
        time: new Date().toISOString().slice(11, 19),
        reason,
        detail: detail.slice(0, 140),
      });
      if (this.errors.length > MAX_ERRORS) {
        this.errors.shift();
      }
    }
  }

  markWrap(wrap: HTMLElement, label: CardDiagLabel | null): void {
    if (!label) {
      delete wrap.dataset.upDiag;
      return;
    }
    wrap.dataset.upDiag = label;
  }

  setInspectMode(enabled: boolean): void {
    if (typeof document === 'undefined') return;
    if (enabled) {
      document.documentElement.dataset.upInspect = 'true';
    } else {
      delete document.documentElement.dataset.upInspect;
    }
  }

  getCounts(): Readonly<Record<DiagReason, number>> {
    return { ...this.counts };
  }

  buildReport(info: {
    host: string;
    mode?: string;
    status?: string;
    enabled: boolean;
    autoEnableAll: boolean;
    hoverProbe?: boolean;
    saveData: boolean;
    cap: number;
    trackedCards: number;
    activePlayers: number;
    sampleDataKeys: readonly string[];
  }): string {
    const lines = [
      'Universal Preview Debug Report (v2)',
      `host: ${info.host} | mode: ${info.mode ?? 'auto'}`,
      `enabled: ${info.enabled} (autoEnableAll: ${info.autoEnableAll}, hoverProbe: ${info.hoverProbe ?? true})`,
      `status: ${info.status ?? '(unknown)'}`,
      `saveData: ${info.saveData} | cap: ${info.cap}`,
      `trackedCards: ${info.trackedCards} | activePlayers: ${info.activePlayers}`,
      `counts: ${JSON.stringify(this.counts)}`,
      `sampleDataKeys: ${info.sampleDataKeys.length ? info.sampleDataKeys.join(', ') : '(none)'}`,
    ];
    if (this.errors.length > 0) {
      lines.push('recentErrors:');
      for (const e of this.errors) {
        lines.push(`  [${e.time}] ${e.reason}: ${e.detail}`);
      }
    }
    return lines.join('\n');
  }
}
