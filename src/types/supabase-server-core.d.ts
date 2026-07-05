// @supabase/server ships its "/core" subpath export with a modern "exports" map that TS's
// classic "node" moduleResolution can't follow to the .d.mts file. This ambient shim keeps
// the import type-safe enough (return shapes per the package's own docs) without switching the
// whole project to "bundler"/"nodenext" resolution, which could reshuffle unrelated imports.
declare module "@supabase/server/core" {
  export interface CoreAuthResult {
    authMode: string;
    token: string | null;
    userClaims: { id: string; email?: string; role?: string } | null;
    jwtClaims: Record<string, unknown> | null;
    keyName?: string;
  }

  export interface CoreError {
    message: string;
    code?: string;
    status?: number;
  }

  export interface CoreResult<T> {
    data: T | null;
    error: CoreError | null;
  }

  export interface CoreCredentials {
    token: string | null;
    apikey: string | null;
  }

  export function verifyCredentials(
    credentials: CoreCredentials,
    options: { auth: string | string[] },
  ): Promise<CoreResult<CoreAuthResult>>;

  export function verifyAuth(request: Request, options: { auth: string | string[] }): Promise<CoreResult<CoreAuthResult>>;
  export function extractCredentials(request: Request): CoreCredentials;
  export function resolveEnv(overrides?: Record<string, string>): CoreResult<Record<string, string>>;
  export function createContextClient(options?: { auth?: { token?: string | null; keyName?: string } }): unknown;
  export function createAdminClient(options?: { auth?: { keyName?: string } }): unknown;
}
