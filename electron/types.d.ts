export {};
declare global {
  interface Window {
    Dex: {
      listDisplays(): Promise<Display[]>;
      startExternal(opt?: { displayId?: number }): Promise<string>;
      stopExternal(): Promise<string>;
      startEmbedded(opt?: {
        displayId?: number;
        bitrate?: string;
        maxSize?: string;
      }): Promise<string>;
      stopEmbedded(): Promise<string>;
      onH264(cb: (data: Uint8Array) => void): () => void;
      onEmbeddedStopped(cb: () => void): () => void;
      tap(p: { x: number; y: number }): Promise<string>;
      key(code: string): Promise<string>;
    };
  }
}
