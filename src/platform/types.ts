export type DankeRuntimeProfile = 'miniapp' | 'web';

export interface DankeStorageAdapter {
  getJson<T = unknown>(key: string): T | null;
  setJson<T = unknown>(key: string, value: T): boolean;
  remove(key: string): void;
}

export interface DankeFeedbackAdapter {
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

export interface DankePlatformAdapter {
  runtimeProfile: DankeRuntimeProfile;
  storage: DankeStorageAdapter;
  feedback: DankeFeedbackAdapter;
}

export interface VersionedEnvelope<T> {
  version: number;
  data: T;
}
