declare module '@devvit/web/server' {
  export const redis: {
    get(key: string): Promise<string | null | undefined>;
    set(key: string, value: string): Promise<unknown>;
  };
  export const reddit: {
    getCurrentUsername(): Promise<string | undefined>;
    submitComment(opts: { id: string; text: string }): Promise<unknown>;
    submitCustomPost(opts: { subredditName?: string; title: string }): Promise<{ id: string }>;
  };
  export const context: {
    postId?: string;
    subredditName?: string;
  };
  export function createServer(app: unknown): { listen(port: number): void };
  export function getServerPort(): number;
}
