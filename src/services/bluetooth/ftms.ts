/**
 * Web Bluetooth Smart Trainer Engine
 * Supports:
 * 1. FTMS (Fitness Machine Service 0x1826) — Wahoo KICKR CORE, Tacx NEO 2/2T
 * 2. Tacx ANT+ FE-C over BLE (6e40fec1-b5a3-f393-e0a9-e50e24dcca9e) — Tacx NEO 1 / 2 / 2T / Flux
 * 3. Cycling Power Service (0x1818) — Read-only fallback
 * 4. Heart Rate Service (0x180D) — Whoop Broadcast / Chest Straps
 * 5. Zwift Ride / Click / Play BLE Controller — Virtual Shifting (1-24)
 */

const FTMS_SERVICE_UUID = '00001826-0000-1000-8000-00805f9b34fb';
const INDOOR_BIKE_DATA_UUID = '00002ad2-0000-1000-8000-00805f9b34fb';
const FTMS_CONTROL_POINT_UUID = '00002ad9-0000-1000-8000-00805f9b34fb';

// Tacx ANT+ FE-C over BLE (works on all Tacx NEO 1/2/2T & Flux models)
const TACX_FEC_SERVICE_UUID = '6e40fec1-b5a3-f393-e0a9-e50e24dcca9e';
const TACX_FEC_NOTIFY_UUID = '6e40fec2-b5a3-f393-e0a9-e50e24dcca9e';
const TACX_FEC_WRITE_UUID = '6e40fec3-b5a3-f393-e0a9-e50e24dcca9e';

// Standard Cycling Power Service (fallback)
const CPS_SERVICE_UUID = '00001818-0000-1000-8000-00805f9b34fb';
const CPS_MEASUREMENT_UUID = '00002a63-0000-1000-8000-00805f9b34fb';

const HR_SERVICE_UUID = '0000180d-0000-1000-8000-00805f9b34fb';
const HR_MEASUREMENT_UUID = '00002a37-0000-1000-8000-00805f9b34fb';

// Zwift Ride / Zwift Click / Zwift Play BLE Control Service
const ZWIFT_CTRL_SERVICE_UUID = '00000001-19ca-4651-86e5-fa29dcdd09d1';
const ZWIFT_CTRL_ALT_SERVICE_UUID = '0000fc82-0000-1000-8000-00805f9b34fb';
const ZWIFT_CTRL_ASYNC_CHAR_UUID = '00000002-19ca-4651-86e5-fa29dcdd09d1';
const ZWIFT_CTRL_SYNC_RX_CHAR_UUID = '00000003-19ca-4651-86e5-fa29dcdd09d1';
const ZWIFT_RIDE_ON_HANDSHAKE = new Uint8Array([0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e]); // "RideOn"

export type TrainerProtocol = 'ftms' | 'tacx-fec' | 'cps' | null;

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

  if ((flags & 0x0001) === 0 && offset + 2 <= dataView.byteLength) {
    sample.speedKmh = Number((dataView.getUint16(offset, true) * 0.01).toFixed(1));
    offset += 2;
  }
  if ((flags & 0x0002) !== 0) offset += 2;
  if ((flags & 0x0004) !== 0 && offset + 2 <= dataView.byteLength) {
    sample.cadenceRpm = Math.round(dataView.getUint16(offset, true) * 0.5);
    offset += 2;
  }
  if ((flags & 0x0008) !== 0) offset += 2;
  if ((flags & 0x0010) !== 0) offset += 3;
  if ((flags & 0x0020) !== 0) offset += 2;
  if ((flags & 0x0040) !== 0 && offset + 2 <= dataView.byteLength) {
    sample.powerWatts = Math.max(0, dataView.getInt16(offset, true));
    offset += 2;
  }
  if ((flags & 0x0080) !== 0) offset += 2;
  if ((flags & 0x0100) !== 0) offset += 5;
  if ((flags & 0x0200) !== 0 && offset + 1 <= dataView.byteLength) {
    sample.heartRateBpm = dataView.getUint8(offset);
  }

  return sample;
}

/**
 * Parses Tacx ANT+ FE-C over BLE frame:
 * [0xA4, length(0x09), msgId(0x4E), channel(0x05), page(8 bytes...), checksum]
 */
function parseTacxFecFrame(dataView: DataView): FtmsDataSample {
  const sample: FtmsDataSample = {};
  if (dataView.byteLength < 12) return sample;
  if (dataView.getUint8(0) !== 0xa4) return sample;

  const page = dataView.getUint8(4);
  if (page === 0x19) {
    // Specific Trainer Data Page (0x19): byte 6 = cadence, byte 9 + lower nibble of byte 10 = instantaneous power
    const cadence = dataView.getUint8(6);
    if (cadence !== 0xff) {
      sample.cadenceRpm = cadence;
    }
    const powerLsb = dataView.getUint8(9);
    const powerMsb = dataView.getUint8(10) & 0x0f;
    const watts = powerLsb | (powerMsb << 8);
    if (watts < 4094) {
      sample.powerWatts = watts;
    }
  } else if (page === 0x10) {
    // General FE Data Page (0x10): bytes 8..9 = speed in 0.001 m/s
    const rawSpeed = dataView.getUint16(8, true);
    if (rawSpeed !== 0xffff) {
      sample.speedKmh = Number(((rawSpeed * 0.001) * 3.6).toFixed(1));
    }
  }
  return sample;
}

/**
 * Wraps an 8-byte ANT+ FE-C payload into a Tacx BLE frame with XOR checksum.
 */
function buildTacxFecFrame(page8: Uint8Array): Uint8Array {
  const frame = new Uint8Array(13);
  frame[0] = 0xa4; // Sync
  frame[1] = 0x09; // Payload length
  frame[2] = 0x4f; // Acknowledged data
  frame[3] = 0x05; // Channel
  frame.set(page8.slice(0, 8), 4);
  let xor = 0;
  for (let i = 0; i < 12; i++) xor ^= frame[i];
  frame[12] = xor;
  return frame;
}

export class FtmsTrainerController {
  private device: any = null;
  private controlPoint: any = null;
  private tacxWriteChar: any = null;
  private activeProtocol: TrainerProtocol = null;
  private hrDevice: any = null;
  private zwiftDevice: any = null;
  private lastShiftTs = 0;
  private onDataCallback: ((sample: FtmsDataSample) => void) | null = null;
  private onDisconnectCallback: (() => void) | null = null;
  private onReconnectStatusCallback: ((status: string | null) => void) | null = null;
  private manualDisconnect = false;
  private reconnectingTrainer = false;
  private writeQueue: Promise<void> = Promise.resolve();

  public get connectedDeviceName(): string | null {
    return this.device?.name ?? null;
  }

  public get protocol(): TrainerProtocol {
    return this.activeProtocol;
  }

  public get isConnected(): boolean {
    return Boolean(this.device?.gatt?.connected);
  }

  public async connectTrainer(
    onData: (sample: FtmsDataSample) => void,
    onDisconnect?: () => void,
    onReconnectStatus?: (status: string | null) => void
  ): Promise<{ name: string; protocol: TrainerProtocol }> {
    const bt = (navigator as any).bluetooth;
    if (!bt) {
      throw new Error('Web Bluetooth ist in diesem Browser nicht verfügbar.');
    }

    this.manualDisconnect = false;
    this.onDataCallback = onData;
    this.onDisconnectCallback = onDisconnect ?? null;
    this.onReconnectStatusCallback = onReconnectStatus ?? null;

    const optionalServices = [
      FTMS_SERVICE_UUID,
      TACX_FEC_SERVICE_UUID,
      CPS_SERVICE_UUID,
      HR_SERVICE_UUID,
    ];

    // Broad filter supporting KICKR CORE (FTMS), Tacx NEO/Flux (FE-C & FTMS), plus Bluefy compatibility
    let device: any;
    try {
      device = await bt.requestDevice({
        filters: [
          { services: [FTMS_SERVICE_UUID] },
          { services: [TACX_FEC_SERVICE_UUID] },
          { services: [CPS_SERVICE_UUID] },
          { namePrefix: 'Tacx' },
          { namePrefix: 'NEO' },
          { namePrefix: 'Flux' },
          { namePrefix: 'KICKR' },
          { namePrefix: 'Wahoo' },
        ],
        optionalServices,
      });
    } catch (err: any) {
      // If user explicitly cancelled the picker, rethrow immediately
      if (err?.name === 'NotFoundError' && /cancel/i.test(err?.message || '')) {
        throw new Error('Geräteauswahl abgebrochen.');
      }
      // Fallback for Bluefy / strict browsers where multi-filter arrays fail
      device = await bt.requestDevice({
        acceptAllDevices: true,
        optionalServices,
      });
    }

    this.device = device;
    device.addEventListener('gattserverdisconnected', () => {
      this.controlPoint = null;
      this.tacxWriteChar = null;
      this.activeProtocol = null;

      if (this.manualDisconnect || this.device !== device) {
        this.onDisconnectCallback?.();
        return;
      }
      void this.tryAutoReconnectTrainer(device);
    });

    return this.bindTrainerGatt(device);
  }

  private async tryAutoReconnectTrainer(device: any): Promise<void> {
    if (this.reconnectingTrainer) return;
    this.reconnectingTrainer = true;
    const delays = [1200, 2500, 4000];

    for (let i = 0; i < delays.length; i++) {
      if (this.manualDisconnect || this.device !== device) {
        this.reconnectingTrainer = false;
        this.onReconnectStatusCallback?.(null);
        return;
      }
      this.onReconnectStatusCallback?.(
        `Bluetooth-Verbindung unterbrochen — automatischer Reconnect (${i + 1}/${delays.length})...`
      );
      await new Promise((r) => setTimeout(r, delays[i]));
      if (this.manualDisconnect || this.device !== device) {
        this.reconnectingTrainer = false;
        this.onReconnectStatusCallback?.(null);
        return;
      }
      try {
        await this.bindTrainerGatt(device);
        this.reconnectingTrainer = false;
        this.onReconnectStatusCallback?.(null);
        return;
      } catch {
        // Retry next backoff slot
      }
    }

    this.reconnectingTrainer = false;
    this.onReconnectStatusCallback?.(null);
    this.onDisconnectCallback?.();
  }

  private async bindTrainerGatt(device: any): Promise<{ name: string; protocol: TrainerProtocol }> {
    const server = await device.gatt.connect();

    // 1. Try FTMS (0x1826) first — Wahoo KICKR CORE & modern Tacx NEO 2/2T
    try {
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
        // Some trainers allow control writes without subscribing to indications
      }
      await this.writeControlPoint(new Uint8Array([0x00])); // Request Control
      await this.writeControlPoint(new Uint8Array([0x07])); // Start/Resume

      this.activeProtocol = 'ftms';
      return { name: device.name || 'FTMS Smart Trainer', protocol: 'ftms' };
    } catch {
      // FTMS not available — fall through to Tacx FE-C over BLE
    }

    // 2. Try Tacx ANT+ FE-C over BLE (6e40fec1-...) — Tacx NEO 1 / 2 / 2T / Flux
    try {
      const fecService = await server.getPrimaryService(TACX_FEC_SERVICE_UUID);
      const notifyChar = await fecService.getCharacteristic(TACX_FEC_NOTIFY_UUID);
      await notifyChar.startNotifications();
      notifyChar.addEventListener('characteristicvaluechanged', (event: any) => {
        const parsed = parseTacxFecFrame(event.target.value as DataView);
        if (
          parsed.powerWatts !== undefined ||
          parsed.cadenceRpm !== undefined ||
          parsed.speedKmh !== undefined
        ) {
          this.onDataCallback?.(parsed);
        }
      });

      this.tacxWriteChar = await fecService.getCharacteristic(TACX_FEC_WRITE_UUID);
      this.activeProtocol = 'tacx-fec';
      return { name: device.name || 'Tacx Smart Trainer', protocol: 'tacx-fec' };
    } catch {
      // Tacx FE-C not available — fall through to Cycling Power Service
    }

    // 3. Fallback: Cycling Power Service (0x1818) read-only
    try {
      const cpsService = await server.getPrimaryService(CPS_SERVICE_UUID);
      const cpsChar = await cpsService.getCharacteristic(CPS_MEASUREMENT_UUID);
      await cpsChar.startNotifications();
      cpsChar.addEventListener('characteristicvaluechanged', (event: any) => {
        const dv = event.target.value as DataView;
        if (dv.byteLength >= 4) {
          const watts = Math.max(0, dv.getInt16(2, true));
          this.onDataCallback?.({ powerWatts: watts });
        }
      });
      this.activeProtocol = 'cps';
      return { name: device.name || 'BLE Powermeter', protocol: 'cps' };
    } catch {
      throw new Error(
        `Gerät "${device.name || 'Unbekannt'}" verbunden, aber kein FTMS- oder Tacx-FE-C-Service gefunden. Prüfe, ob die Rolle noch mit Zwift/Garmin gekoppelt ist.`
      );
    }
  }

  public async connectHeartRate(onHr: (bpm: number) => void): Promise<string> {
    const bt = (navigator as any).bluetooth;
    if (!bt) {
      throw new Error('Web Bluetooth ist in diesem Browser nicht verfügbar.');
    }

    const device = await bt.requestDevice({
      filters: [{ services: [HR_SERVICE_UUID] }],
      optionalServices: [HR_SERVICE_UUID],
    });
    this.hrDevice = device;

    const bindHr = async () => {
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
    };

    device.addEventListener('gattserverdisconnected', () => {
      if (this.manualDisconnect || this.hrDevice !== device) return;
      void (async () => {
        for (const delay of [1500, 3000, 5000]) {
          if (this.manualDisconnect || this.hrDevice !== device) return;
          await new Promise((r) => setTimeout(r, delay));
          try {
            await bindHr();
            return;
          } catch {
            // retry
          }
        }
      })();
    });

    await bindHr();
    return device.name || 'BLE Herzfrequenz-Sensor';
  }

  /**
   * Connects Zwift Ride handlebar controllers, Zwift Click, or Zwift Play via BLE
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

    try {
      const rxChar = await service.getCharacteristic(ZWIFT_CTRL_SYNC_RX_CHAR_UUID);
      await rxChar.writeValueWithoutResponse(ZWIFT_RIDE_ON_HANDSHAKE);
    } catch {
      try {
        const rxChar = await service.getCharacteristic(ZWIFT_CTRL_SYNC_RX_CHAR_UUID);
        await rxChar.writeValue(ZWIFT_RIDE_ON_HANDSHAKE);
      } catch {
        // Proceed even if handshake differs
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
   * ERG Mode — FTMS OpCode 0x05 OR Tacx FE-C Page 0x31 (Target Power in 0.25 W units)
   */
  public async setTargetPower(watts: number): Promise<void> {
    const clamped = Math.max(40, Math.min(1500, Math.round(watts)));

    if (this.activeProtocol === 'ftms' && this.controlPoint) {
      const buf = new ArrayBuffer(3);
      const view = new DataView(buf);
      view.setUint8(0, 0x05);
      view.setInt16(1, clamped, true);
      await this.writeControlPoint(new Uint8Array(buf));
    } else if (this.activeProtocol === 'tacx-fec' && this.tacxWriteChar) {
      // ANT+ FE-C Page 0x31: bytes 6..7 = target power * 4 (0.25 W resolution)
      const units = clamped * 4;
      const page = new Uint8Array([
        0x31,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        units & 0xff,
        (units >> 8) & 0xff,
      ]);
      await this.writeTacxFec(buildTacxFecFrame(page));
    }
  }

  /**
   * SIM Mode — FTMS OpCode 0x11 OR Tacx FE-C Page 0x33 (Track Resistance: Grade % + Rolling Resistance)
   */
  public async setSimulationGrade(gradePct: number, crr = 0.004, cw = 0.51): Promise<void> {
    const clampedGrade = Math.max(-15, Math.min(20, gradePct));

    if (this.activeProtocol === 'ftms' && this.controlPoint) {
      const buf = new ArrayBuffer(7);
      const view = new DataView(buf);
      view.setUint8(0, 0x11);
      view.setInt16(1, 0, true);
      view.setInt16(3, Math.round(clampedGrade * 100), true);
      view.setUint8(5, Math.round(crr * 10000));
      view.setUint8(6, Math.round(cw * 100));
      await this.writeControlPoint(new Uint8Array(buf));
    } else if (this.activeProtocol === 'tacx-fec' && this.tacxWriteChar) {
      // ANT+ FE-C Page 0x33: grade = (raw * 0.01) - 200.00% -> raw = (grade + 200) * 100
      const rawGrade = Math.round((clampedGrade + 200) * 100);
      const rawCrr = Math.round(crr / 0.00005);
      const page = new Uint8Array([
        0x33,
        0xff,
        0xff,
        0xff,
        0xff,
        rawGrade & 0xff,
        (rawGrade >> 8) & 0xff,
        rawCrr & 0xff,
      ]);
      await this.writeTacxFec(buildTacxFecFrame(page));
    }
  }

  public disconnect(): void {
    this.manualDisconnect = true;
    this.reconnectingTrainer = false;
    this.onReconnectStatusCallback?.(null);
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
    this.tacxWriteChar = null;
    this.activeProtocol = null;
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

  private writeTacxFec(frame: Uint8Array): Promise<void> {
    if (!this.tacxWriteChar) return Promise.resolve();
    this.writeQueue = this.writeQueue
      .then(async () => {
        if (!this.tacxWriteChar) return;
        if (typeof this.tacxWriteChar.writeValueWithoutResponse === 'function') {
          await this.tacxWriteChar.writeValueWithoutResponse(frame);
        } else {
          await this.tacxWriteChar.writeValue(frame);
        }
      })
      .catch(() => {
        // Ignore transient GATT busy errors
      });
    return this.writeQueue;
  }
}

export const ftmsController = new FtmsTrainerController();
