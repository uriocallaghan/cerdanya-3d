import type { CameraState } from './create-map';
export const INITIAL_CAMERA: CameraState = {
  bearing: -22,
  pitch: 55,
  lat: 42.423,
  lng: 1.872,
};
export type CameraStore = {
  subscribe: (listener: () => void) => () => void;
  get: () => CameraState;
  set: (next: CameraState) => void;
  reset: () => void;
};
/** The camera changes on every animation frame of every pan. Keeping it out of
 * React state means only the compass and the pitch readout re-render. */
export function createCameraStore(): CameraStore {
  let state: CameraState = INITIAL_CAMERA;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => state,
    set: (next) => {
      state = next;
      emit();
    },
    reset: () => {
      state = INITIAL_CAMERA;
      emit();
    },
  };
}
