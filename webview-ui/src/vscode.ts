import type { FromWebview } from './types';

interface VsCodeApi { postMessage(msg: unknown): void; getState(): unknown; setState(s: unknown): void; }
declare function acquireVsCodeApi(): VsCodeApi;

const api: VsCodeApi | undefined = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : undefined;

/** true when running inside a VS Code webview; false in `npm run dev` (mock mode). */
export const inVsCode = !!api;

export function post(msg: FromWebview) {
  if (api) api.postMessage(msg);
  else console.debug('[mock] postMessage', msg);
}

export function getUiState<T>(): T | undefined { return api?.getState() as T | undefined; }
export function setUiState(s: unknown) { api?.setState(s); }
