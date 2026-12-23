import { useEffect, useState } from "preact/hooks";
import { bridge } from "./api";
import { store } from "./store";
import type { UsbStatus } from "./vite-env";

export function useStore() {
  const [snap, setSnap] = useState(store.snapshot());
  useEffect(() => store.subscribe(() => setSnap(store.snapshot())), []);
  return snap;
}

export function useUsb() {
  const [status, setStatus] = useState<UsbStatus | null>(null);
  useEffect(() => {
    let stop = false;
    bridge().status().then((next) => {
      if (!stop) setStatus(next);
    }).catch(() => {});
    const unsubscribe = bridge().onStatus((next) => setStatus(next));
    return () => {
      stop = true;
      unsubscribe();
    };
  }, []);
  return status;
}
