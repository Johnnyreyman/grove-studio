import { useState } from "preact/hooks";
import { formatWhen } from "@grove/core";
import { bridge, copyNotes, isDesktop } from "./api";
import { useUsb } from "./hooks";
import { store } from "./store";

export function SyncPanel() {
  const usb = useUsb();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const devices = usb?.devices ?? [];
  const ready = devices.filter((device) => device.state === "device");
  const waiting = devices.filter((device) => device.state !== "device");

  async function act(label: string, work: () => Promise<{ ok: boolean; message: string }>) {
    setBusy(label);
    setMessage("");
    try {
      const result = await work();
      setMessage(result.message);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That didn’t work.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div class="modal-back" onClick={() => store.setSync(false)}>
      <div class="modal cable-modal" onClick={(event) => event.stopPropagation()}>
        <header class="modal-head">
          <div>
            <span class="label">Grove Cable</span>
            <strong>Sync over USB</strong>
          </div>
          <button class="btn small" onClick={() => store.setSync(false)}>Close</button>
        </header>
        {!isDesktop() ? (
          <p>USB sync lives in the Grove Studio window. Start it with <code>npm run studio</code> from the project folder.</p>
        ) : (
          <>
            <p class="lead">
              Plug the phone in with a data cable. Turn on USB debugging once and accept the prompt.
              Studio forwards the cable so Grove Field can reach this computer as if it were local — no Wi-Fi.
            </p>
            <div class="code-block">
              <span class="label">Cable code</span>
              <strong>{usb?.code || "······"}</strong>
              <div class="row-actions">
                <button class="btn small" onClick={() => usb?.code && copyNotes(usb.code)}>Copy</button>
                <button class="btn small" onClick={() => act("code", async () => ({ ok: true, message: `New code ${await bridge().newCode()}.` }))}>New code</button>
              </div>
            </div>
            <section>
              <span class="label">Phone</span>
              {ready.map((device) => (
                <div class="device" key={device.serial}>
                  <div>
                    <strong>{device.model}</strong>
                    <em>{device.reversed ? "Cable ready" : device.reverseError || "Waiting for adb reverse"}</em>
                  </div>
                  <div class="row-actions">
                    <button class="btn primary small" disabled={!!busy} onClick={() => act("open", () => bridge().openPhone(device.serial))}>Open Field</button>
                    <button class="btn small" disabled={!!busy} onClick={() => act("push", () => bridge().pushPhone(device.serial))}>Push file</button>
                    <button class="btn small" disabled={!!busy} onClick={() => act("pull", () => bridge().pullPhone(device.serial))}>Pull notes</button>
                  </div>
                </div>
              ))}
              {waiting.map((device) => (
                <div class="device warn" key={device.serial}>
                  <strong>{device.model}</strong>
                  <em>{device.state === "unauthorized" ? "Unlock the phone and allow USB debugging." : device.state}</em>
                </div>
              ))}
              {!devices.length && <p class="hint">No phone seen yet. {usb?.adbPath ? "adb is installed." : "adb was not found — install android-tools so the cable can be forwarded."}</p>}
              {usb?.lastField && <p class="hint">Last sync from {usb.lastField.name} · {formatWhen(usb.lastField.at)}</p>}
            </section>
            {!!usb?.tether?.length && (
              <section>
                <span class="label">USB network</span>
                {usb.tether.map((item) => (
                  <p key={item.address} class="hint">Phone tether is on {item.name}. On the phone, open http://{item.address}:17421/?cable={usb.code}</p>
                ))}
              </section>
            )}
            <section>
              <span class="label">Mounted folder</span>
              <div class="row-actions">
                {(usb?.mounts ?? []).map((mount) => (
                  <button key={mount.path} class="btn small" onClick={() => act("folder", () => bridge().syncFolder(mount.path))}>
                    {mount.label}
                  </button>
                ))}
                <button class="btn small" onClick={() => act("pick", async () => {
                  const folder = await bridge().chooseFolder();
                  if (!folder) return { ok: false, message: "No folder chosen." };
                  return bridge().syncFolder(folder);
                })}>Choose folder</button>
              </div>
              <p class="hint">Writes a Grove folder of trees. If the phone left grove-field.json there, those notes come back.</p>
            </section>
            {message && <p class="flash">{busy ? "Working…" : message}</p>}
            {!!busy && !message && <p class="flash">Working…</p>}
            <ol class="log">
              {(usb?.log ?? []).map((item) => (
                <li key={item.at + item.message}><time>{formatWhen(item.at)}</time> {item.message}</li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}
