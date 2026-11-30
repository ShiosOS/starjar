export interface LiveSyncCallbacks {
  readonly onVersionChanged: (version: number) => void;
  readonly onStatusChange: (connected: boolean) => void;
  readonly onResume: () => void;
}

export interface LiveSyncPort {
  connect(callbacks: LiveSyncCallbacks): () => void;
}
