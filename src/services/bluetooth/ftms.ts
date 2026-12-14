/**
 * Web Bluetooth FTMS (Fitness Machine Service 0x1826) & Heart Rate (0x180D) Engine
 * Supports Wahoo KICKR CORE, Tacx NEO (2/2T & FTMS-updated NEO 1), and any FTMS smart trainer.
 */

const FTMS_SERVICE_UUID = 0x1826;
const INDOOR_BIKE_DATA_UUID = 0x2ad2;
const FTMS_CONTROL_POINT_UUID = 0x2ad9;

const HR_SERVICE_UUID = 0x180d;
const HR_MEASUREMENT_UUID = 0x2a37;

// Zwift Ride / Zwift Click / Zwift Play BLE Control Service (community-documented)
const ZWIFT_CTRL_SERVICE_UUID = '00000001-19ca-4651-86e5-fa29dcdd09d1';
const ZWIFT_CTRL_ALT_SERVICE_UUID = 0xfc82;
const ZWIFT_CTRL_ASYNC_CHAR_UUID = '00000002-19ca-4651-86e5-fa29dcdd09d1';
const ZWIFT_CTRL_SYNC_RX_CHAR_UUID = '00000003-19ca-4651-86e5-fa29dcdd09d1';
const ZWIFT_RIDE_ON_HANDSHAKE = new Uint8Array([0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e]); // "RideOn"

export interface FtmsDataSample {
  powerWatts?: number;
  cadenceRpm?: number;
  speedKmh?: number;
  heartRateBpm?: number;
}

export interface BluetoothSupportInfo {
  supported: boolean;
  isIos: boolean;
  reason?: string;
}

export function getBluetoothSupport(): BluetoothSupportInfo {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIos = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && 'ontouchend' in document);
  const supported = typeof navigator !== 'undefined' && 'bluetooth' in navigator;

  if (!supported && isIos) {
    return {
      supported: false,
      isIos: true,
      reason:
        'iOS Safari/Chrome blockiert Web Bluetooth. Öffne diese Seite auf iPhone/iPad in der kostenlosen App "Bluefy" (oder nutze den Simulator).',
    };
  }
  if (!supported) {
    return {
      supported: false,
      isIos: false,
      reason: 'Dein Browser unterstützt kein Web Bluetooth. Nutze Chrome/Edge oder den eingebauten Trainer-Simulator.',
    };
  }
  return { supported: true, isIos };
}

/**
 * Parses Bluetooth SIG FTMS Indoor Bike Data characteristic (0x2AD2)
 */
export function parseIndoorBikeData(dataView: DataView): FtmsDataSample {
  const sample: FtmsDataSample = {};
  if (dataView.byteLength < 2) return sample;

  const flags = dataView.getUint16(0, true);
  let offset = 2;

  // Bit 0 == 0 means Instantaneous Speed IS present (uint16, 0.01 km/h)
  if ((flags & 0x0001) === 0 && offset + 2 <= dataView.byteLength) {
    sample.speedKmh = Number((dataView.getUint16(offset, true) * 0.01).toFixed(1));
    offset += 2;
  }
  // Bit 1: Average Speed present
  if ((flags & 0x0002) !== 0) offset += 2;

  // Bit 2: Instantaneous Cadence present (uint16, 0.5 rpm)
  if ((flags & 0x0004) !== 0 && offset + 2 <= dataView.byteLength) {
    sample.cadenceRpm = Math.round(dataView.getUint16(offset, true) * 0.5);
    offset += 2;
  }
  // Bit 3: Average Cadence present
  if ((flags & 0x0008) !== 0) offset += 2;
  // Bit 4: Total Distance present (uint24)
  if ((flags & 0x0010) !== 0) offset += 3;
  // Bit 5: Resistance Level present (sint16)
  if ((flags & 0x0020) !== 0) offset += 2;

  // Bit 6: Instantaneous Power present (sint16, Watts)
  if ((flags & 0x0040) !== 0 && offset + 2 <= dataView.byteLength) {
    sample.powerWatts = Math.max(0, dataView.getInt16(offset, true));
    offset += 2;
  }
  // Bit 7: Average Power present
  if ((flags & 0x0080) !== 0) offset += 2;
  // Bit 8: Expended Energy present (2+2+1 bytes)
  if ((flags & 0x0100) !== 0) offset += 5;

  // Bit 9: Heart Rate present (uint8)
  if ((flags & 0x0200) !== 0 && offset + 1 <= dataView.byteLength) {
    sample.heartRateBpm = dataView.getUint8(offset);
  }

  return sample;
}

export class FtmsTrainerController {
  // Using minimal structural types so TypeScript compiles cleanly without @types/web-bluetooth
  private device: any = null;
  private controlPoint: any = null;
  private hrDevice: any = null;
  private zwiftDevice: any = null;
  private lastShiftTs = 0;
  private onDataCallback: ((sample: FtmsDataSample) => void) | null = null;
  private onDisconnectCallback: (() => void) | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  public get connectedDeviceName(): string | null {
    return this.device?.name ?? null;
  }

  public get isConnected(): boolean {
    return Boolean(this.device?.gatt?.connected);
  }

  public async connectTrainer(
    onData: (sample: FtmsDataSample) => void,
    onDisconnect?: () => void
  ): Promise<string> {
    const bt = (navigator as any).bluetooth;
    if (!bt) {
      throw new Error('Web Bluetooth ist in diesem Browser nicht verfügbar.');
    }

    this.onDataCallback = onData;
    this.onDisconnectCallback = onDisconnect ?? null;

    const device = await bt.requestDevice({
      filters: [{ services: [FTMS_SERVICE_UUID] }],
      optionalServices: [FTMS_SERVICE_UUID, HR_SERVICE_UUID],
    });

    this.device = device;
    device.addEventListener('gattserverdisconnected', () => {
      this.controlPoint = null;
      this.onDisconnectCallback?.();
    });

    const server = await device.gatt.connect();
    const ftmsService = await server.getPrimaryService(FTMS_SERVICE_UUID);

    const bikeDataChar = await ftmsService.getCharacteristic(INDOOR_BIKE_DATA_UUID);
    await bikeDataChar.startNotifications();
    bikeDataChar.addEventListener('characteristicvaluechanged', (event: any) => {
      const parsed = parseIndoorBikeData(event.target.value as DataView);
      this.onDataCallback?.(parsed);
    });

    this.controlPoint = await ftmsService.getCharacteristic(FTMS_CONTROL_POINT_UUID);
    try {
      await this.controlPoint.startNotifications();
    } catch {
      // Some trainers allow writes without subscribing to indications
    }

    // Request Control (0x00) and Start/Resume (0x07)
    await this.writeControlPoint(new Uint8Array([0x00]));
    await this.writeControlPoint(new Uint8Array([0x07]));

    return device.name || 'FTMS Smart Trainer';
  }

  public async connectHeartRate(onHr: (bpm: number) => void): Promise<string> {
    const bt = (navigator as any).bluetooth;
    if (!bt) {
      throw new Error('Web Bluetooth ist in diesem Browser nicht verfügbar.');
    }

    const device = await bt.requestDevice({
      filters: [{ services: [HR_SERVICE_UUID] }],
    });
    this.hrDevice = device;
    const server = await device.gatt.connect();
    const hrService = await server.getPrimaryService(HR_SERVICE_UUID);
    const hrChar = await hrService.getCharacteristic(HR_MEASUREMENT_UUID);
    await hrChar.startNotifications();
    hrChar.addEventListener('characteristicvaluechanged', (event: any) => {
      const dv = event.target.value as DataView;
      const flags = dv.getUint8(0);
      const is16Bit = (flags & 0x01) !== 0;
      const bpm = is16Bit ? dv.getUint16(1, true) : dv.getUint8(1);
      onHr(bpm);
    });

    return device.name || 'BLE Herzfrequenz-Sensor';
  }

  /**
   * Connects Zwift Ride handlebar controllers, Zwift Click, or Zwift Play via BLE
   * and maps shift button notifications to `onShift(1 | -1)`.
   */
  public async connectZwiftController(
    onShift: (delta: 1 | -1) => void,
    onDisconnect?: () => void
  ): Promise<string> {
    const bt = (navigator as any).bluetooth;
    if (!bt) {
      throw new Error('Web Bluetooth ist in diesem Browser nicht verfügbar.');
    }

    const device = await bt.requestDevice({
      filters: [
        { services: [ZWIFT_CTRL_SERVICE_UUID] },
        { services: [ZWIFT_CTRL_ALT_SERVICE_UUID] },
        { namePrefix: 'Zwift' },
      ],
      optionalServices: [ZWIFT_CTRL_SERVICE_UUID, ZWIFT_CTRL_ALT_SERVICE_UUID],
    });

    this.zwiftDevice = device;
    device.addEventListener('gattserverdisconnected', () => {
      onDisconnect?.();
    });

    const server = await device.gatt.connect();
    let service: any = null;
    try {
      service = await server.getPrimaryService(ZWIFT_CTRL_SERVICE_UUID);
    } catch {
      service = await server.getPrimaryService(ZWIFT_CTRL_ALT_SERVICE_UUID);
    }

    // Send "RideOn" handshake on RX characteristic if present
    try {
      const rxChar = await service.getCharacteristic(ZWIFT_CTRL_SYNC_RX_CHAR_UUID);
      await rxChar.writeValueWithoutResponse(ZWIFT_RIDE_ON_HANDSHAKE);
    } catch {
      try {
        const rxChar = await service.getCharacteristic(ZWIFT_CTRL_SYNC_RX_CHAR_UUID);
        await rxChar.writeValue(ZWIFT_RIDE_ON_HANDSHAKE);
      } catch {
        // Proceed even if handshake characteristic differs
      }
    }

    const asyncChar = await service.getCharacteristic(ZWIFT_CTRL_ASYNC_CHAR_UUID);
    await asyncChar.startNotifications();
    asyncChar.addEventListener('characteristicvaluechanged', (event: any) => {
      const dv = event.target.value as DataView;
      const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
      if (bytes.length < 2) return;

      const now = Date.now();
      if (now - this.lastShiftTs < 180) return;

      // Zwift Click (0x37 header): byte 2 == 0x00 (+), byte 4 == 0x00 (-)
      // Zwift Ride (0x23 header): protobuf button bitmask for right/left shift paddles
      if (bytes[0] === 0x37 && bytes.length >= 5) {
        if (bytes[2] === 0x00) {
          this.lastShiftTs = now;
          onShift(1);
        } else if (bytes[4] === 0x00) {
          this.lastShiftTs = now;
          onShift(-1);
        }
      } else if (bytes[0] === 0x23 && bytes.length >= 5) {
        const mask = bytes[2] | (bytes[3] << 8) | (bytes[4] << 16);
        // Right shift paddle up vs left shift paddle down bitmasks
        const shiftUpPressed = (mask & 0x000200) === 0 || (mask & 0x001000) === 0;
        const shiftDownPressed = (mask & 0x000100) === 0 || (mask & 0x000800) === 0;
        if (shiftUpPressed && !shiftDownPressed) {
          this.lastShiftTs = now;
          onShift(1);
        } else if (shiftDownPressed && !shiftUpPressed) {
          this.lastShiftTs = now;
          onShift(-1);
        }
      }
    });

    return device.name || 'Zwift Ride Controller';
  }

  /**
   * ERG Mode — FTMS OpCode 0x05 (Set Target Power, sint16 Watts)
   */
  public async setTargetPower(watts: number): Promise<void> {
    if (!this.controlPoint) return;
    const clamped = Math.max(40, Math.min(1500, Math.round(watts)));
    const buf = new ArrayBuffer(3);
    const view = new DataView(buf);
    view.setUint8(0, 0x05);
    view.setInt16(1, clamped, true);
    await this.writeControlPoint(new Uint8Array(buf));
  }

  /**
   * SIM Mode — FTMS OpCode 0x11 (Set Indoor Bike Simulation Parameters)
   * Translates real route grade (%) directly into trainer resistance.
   */
  public async setSimulationGrade(gradePct: number, crr = 0.004, cw = 0.51): Promise<void> {
    if (!this.controlPoint) return;
    const clampedGrade = Math.max(-15, Math.min(20, gradePct));
    const buf = new ArrayBuffer(7);
    const view = new DataView(buf);
    view.setUint8(0, 0x11);
    view.setInt16(1, 0, true); // Wind speed 0 m/s
    view.setInt16(3, Math.round(clampedGrade * 100), true); // Grade in 0.01%
    view.setUint8(5, Math.round(crr * 10000)); // Rolling resistance
    view.setUint8(6, Math.round(cw * 100)); // Wind resistance
    await this.writeControlPoint(new Uint8Array(buf));
  }

  public disconnect(): void {
    if (this.device?.gatt?.connected) {
      this.device.gatt.disconnect();
    }
    if (this.hrDevice?.gatt?.connected) {
      this.hrDevice.gatt.disconnect();
    }
    if (this.zwiftDevice?.gatt?.connected) {
      this.zwiftDevice.gatt.disconnect();
    }
    this.device = null;
    this.controlPoint = null;
    this.hrDevice = null;
    this.zwiftDevice = null;
  }

  private writeControlPoint(payload: Uint8Array): Promise<void> {
    if (!this.controlPoint) return Promise.resolve();
    this.writeQueue = this.writeQueue
      .then(async () => {
        if (!this.controlPoint) return;
        await this.controlPoint.writeValue(payload);
      })
      .catch(() => {
        // Ignore transient GATT busy errors
      });
    return this.writeQueue;
  }
}

export const ftmsController = new FtmsTrainerController();
