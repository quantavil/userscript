export type PreviewSource =
  | { kind: 'url'; url: string }
  | { kind: 'existing'; video: HTMLVideoElement; lazyUrl?: string | null }
  | { kind: 'hover'; card: HTMLElement };

export interface SiteRule {
  id: string;
  hostPattern: RegExp;
  cardSelector: string;
  wrapSelector?: string;
  previewAttrs?: readonly string[];
}

export interface SiteOverride {
  enabled?: boolean;
}

export interface SettingsData {
  schemaVersion: 2;
  autoEnableAll: boolean;
  hoverProbe: boolean;
  mobileCap: number;
  desktopCap: number;
  inspect: boolean;
  sites: Record<string, SiteOverride>;
}

export type DiagReason =
  | 'matched'
  | 'playing'
  | 'noUrl'
  | 'saveDataSkip'
  | 'capSkip'
  | 'csp'
  | 'autoplay'
  | 'mediaErr';

export type CardDiagLabel =
  | 'OK'
  | 'HOVER'
  | 'NO-URL'
  | 'SAVEDATA'
  | 'CAP'
  | 'CSP'
  | 'AUTOPLAY'
  | 'ERR';

export interface DiagEntry {
  time: string;
  reason: DiagReason;
  detail: string;
}
