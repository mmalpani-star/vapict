/**
 * Web Bluetooth bridge: pairs with a real Vapict-protocol device, subscribes to
 * the Telemetry characteristic and forwards each 18-byte GATT notification
 * (hex) to the backend, which validates the CRC-8 and decodes it.
 */
export const SERVICE_UUID = "7a9c0001-4f1b-4c8e-9a3d-5e2b7f6c1d01";
export const TELEMETRY_CHAR_UUID = "7a9c0002-4f1b-4c8e-9a3d-5e2b7f6c1d01";

/* eslint-disable @typescript-eslint/no-explicit-any */
export function webBluetoothSupported(): boolean {
  return typeof navigator !== "undefined" && "bluetooth" in navigator;
}

export interface BleLink {
  deviceName: string;
  disconnect: () => void;
}

const toHex = (dv: DataView) =>
  Array.from(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

export async function connectVapictDevice(
  onPacket: (hex: string) => void,
  onDisconnect: () => void,
): Promise<BleLink> {
  const bt = (navigator as any).bluetooth;
  const device = await bt.requestDevice({
    filters: [{ services: [SERVICE_UUID] }],
    optionalServices: [SERVICE_UUID],
  });
  device.addEventListener("gattserverdisconnected", onDisconnect);
  const server = await device.gatt.connect();
  const service = await server.getPrimaryService(SERVICE_UUID);
  const chr = await service.getCharacteristic(TELEMETRY_CHAR_UUID);
  chr.addEventListener("characteristicvaluechanged", (e: any) => onPacket(toHex(e.target.value)));
  await chr.startNotifications();
  return {
    deviceName: device.name ?? "Vapict device",
    disconnect: () => device.gatt?.disconnect(),
  };
}
