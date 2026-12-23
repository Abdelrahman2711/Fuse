import type { FuseIpcApi } from '@fuse/shared';

export type MockHardwarePreset = 'intel-iris-xe' | 'nvidia-rtx' | 'cpu-only';

export interface FuseClient {
  api: FuseIpcApi;
  isMock: boolean;
  setMockPreset?: (preset: MockHardwarePreset) => void;
  getMockPreset?: () => MockHardwarePreset;
}

export async function loadFuseClient(): Promise<FuseClient> {
  if (typeof window !== 'undefined' && typeof window.fuse === 'object' && window.fuse !== null) {
    return { api: window.fuse, isMock: false };
  }

  if (import.meta.env.DEV) {
    const mock = await import('../dev/mockFuseApi.ts');
    return {
      api: mock.createMockFuseApi(),
      isMock: true,
      setMockPreset: mock.setMockHardwarePreset,
      getMockPreset: mock.getMockHardwarePreset,
    };
  }

  throw new Error(
    'The Fuse desktop bridge (window.fuse) is unavailable. Open Fuse through the desktop app.',
  );
}
