import { ACK, CMD, SiDecoder, WAKEUP, canDownload, encodeMessage, isCardDetected, readCard, type SiMessage } from '../lib/sportident.ts';
import { secondsOfDay } from '../lib/time.ts';
import type { CardData } from '../lib/types.ts';

/** The USB to serial chip (Silicon Labs CP210x) in SPORTident USB units. */
const USB_ID = { vendorId: 0x10c4, productId: 0x800a };
const INTERFACE = 0;
const BAUD_RATES = [38400, 4800];
const REPLY_TIMEOUT = 1500;

/** Called with each card. The unit beeps once this finishes, so the runner knows that they can go. */
type CardHandler = (card: CardData) => Promise<void>;

/** One period of being connected. The same USBDevice comes back if it is opened again, so it can't tell them apart. */
interface Connection {
  device: USBDevice;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A SPORTident unit plugged into this device by USB. Its settings are never changed. */
class SiReader {
  readonly supported = 'usb' in navigator;
  status = $state<'off' | 'connecting' | 'ready' | 'reading'>('off');
  /** Something wrong with the unit. */
  problem = $state<string | null>(null);
  /** The last card couldn't be read. */
  cardProblem = $state<string | null>(null);
  private current: Connection | null = null;
  private onCard: CardHandler | null = null;
  private waiting: { command: number; resolve: (m: SiMessage | null) => void } | null = null;
  /** Increased when a card is put in or taken out, to abandon reading the one before. */
  private insertion = 0;
  /** Which insertion was downloaded last, so that an older one doesn't change what is shown. */
  private latest = 0;
  /** Finishes when the last unit used has been let go, so it can be opened again. */
  private closing: Promise<unknown> = Promise.resolve();
  private wakeLock: WakeLockSentinel | null = null;

  /** Starts listening, using a unit that was allowed earlier if it is plugged in, now or later. */
  start(onCard: CardHandler): void {
    if (!this.supported) return;
    this.onCard = onCard;
    navigator.usb.addEventListener('connect', this.plugged);
    navigator.usb.addEventListener('disconnect', this.unplugged);
    document.addEventListener('visibilitychange', this.keepAwake);
    void navigator.usb.getDevices().then(
      (devices) => {
        const known = devices.find(isSiUnit);
        if (known) void this.open(known);
      },
      () => {},
    );
  }

  stop(): void {
    if (!this.supported) return;
    this.onCard = null;
    navigator.usb.removeEventListener('connect', this.plugged);
    navigator.usb.removeEventListener('disconnect', this.unplugged);
    document.removeEventListener('visibilitychange', this.keepAwake);
    this.close(null);
  }

  /** Asks which unit to use. Must be called from a tap. */
  async choose(): Promise<void> {
    let device: USBDevice;
    try {
      device = await navigator.usb.requestDevice({ filters: [USB_ID] });
    } catch (e) {
      // NotFoundError: the chooser was closed without picking a unit.
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) this.problem = describe(e);
      return;
    }
    await this.open(device);
  }

  private plugged = (e: USBConnectionEvent) => {
    if (isSiUnit(e.device)) void this.open(e.device);
  };

  private unplugged = (e: USBConnectionEvent) => {
    if (e.device === this.current?.device) this.close('The SI unit was unplugged.');
  };

  private async open(device: USBDevice): Promise<void> {
    if (this.current || !this.onCard) return;
    const connection: Connection = { device };
    this.current = connection;
    this.status = 'connecting';
    this.problem = null;
    try {
      await this.closing;
      await device.open();
      // Clears anything left from an earlier visit to the page. Not possible on every system.
      await device.reset().catch(() => {});
      await device.selectConfiguration(1);
      await device.claimInterface(INTERFACE);
      // Normally selected by claiming it, and some units refuse to be asked again.
      await device.selectAlternateInterface(INTERFACE, 0).catch(() => {});
      endpoint(device, 'in');
      endpoint(device, 'out');
      await control(device, 0x00, 1); // Turn the serial port on.
      await setBaudRate(device, BAUD_RATES[0]);
    } catch (e) {
      if (this.current === connection) this.close(`Could not connect to the SI unit: ${describe(e)}`);
      else this.release(device);
      return;
    }
    if (this.current !== connection) return this.release(device);
    void this.receive(connection);
    const problem = await this.checkSettings(device).catch(() => 'The SI unit is not responding.');
    if (this.current !== connection) return;
    this.status = 'ready';
    this.problem = problem;
    this.keepAwake();
  }

  private close(problem: string | null): void {
    const device = this.current?.device;
    this.current = null;
    this.insertion++;
    this.status = 'off';
    this.problem = problem;
    this.waiting?.resolve(null);
    void this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
    if (device) this.release(device);
  }

  /** Lets go of a unit, unless it is already being used again. */
  private release(device: USBDevice): void {
    if (device.opened && this.current?.device !== device) this.closing = device.close().catch(() => {});
  }

  /** Makes sure the unit is talking to us and will let us download cards. Returns the problem if not. */
  private async checkSettings(device: USBDevice): Promise<string | null> {
    for (const rate of BAUD_RATES) {
      await setBaudRate(device, rate);
      if (!(await this.ask(device, CMD.SET_MASTER_MODE, [0x4d], true))) continue;
      const settings = await this.ask(device, CMD.GET_SYSTEM_VALUE, [0x00, 0x80]);
      return settings && !canDownload(settings.params)
        ? 'This unit is not set up to download cards. Use SPORTident Config+ to set it to Readout, with extended protocol and handshake on and auto send off.'
        : null;
    }
    await setBaudRate(device, BAUD_RATES[0]);
    return 'The SI unit is connected but not responding. Try unplugging it and plugging it in again.';
  }

  /** Sends a command and waits for the reply. Null if there isn't one in time. */
  private async ask(device: USBDevice, command: number, params: number[], wake = false): Promise<SiMessage | null> {
    const reply = new Promise<SiMessage | null>((done) => {
      const resolve = (m: SiMessage | null) => {
        clearTimeout(timer);
        this.waiting = null;
        done(m);
      };
      const timer = setTimeout(() => resolve(null), REPLY_TIMEOUT);
      this.waiting = { command, resolve };
    });
    await send(device, [...(wake ? [WAKEUP] : []), ...encodeMessage(command, params)]);
    return reply;
  }

  private async receive(connection: Connection): Promise<void> {
    const { device } = connection;
    const decoder = new SiDecoder();
    const { endpointNumber, packetSize } = endpoint(device, 'in');
    let failures = 0;
    while (this.current === connection) {
      try {
        const { data, status } = await device.transferIn(endpointNumber, packetSize);
        if (status === 'stall') await device.clearHalt('in', endpointNumber);
        failures = 0;
        if (!data?.byteLength) continue;
        const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        for (const message of decoder.feed(bytes)) this.handle(connection, message);
      } catch (e) {
        if (this.current !== connection) return;
        if (!device.opened || ++failures > 5) {
          this.close(`Lost the connection to the SI unit: ${describe(e)}`);
          return;
        }
        await pause(200);
      }
    }
  }

  private handle(connection: Connection, message: SiMessage): void {
    if (isCardDetected(message)) void this.download(connection, message);
    else if (message.command === CMD.CARD_REMOVED) {
      this.insertion++;
      this.waiting?.resolve(null);
    } else if (this.waiting?.command === message.command) this.waiting.resolve(message);
  }

  private async download(connection: Connection, detected: SiMessage): Promise<void> {
    const insertion = (this.latest = ++this.insertion);
    this.waiting?.resolve(null);
    this.status = 'reading';
    this.cardProblem = null;
    const { device } = connection;
    try {
      const card = await readCard(
        detected,
        async (command, params) => {
          for (let attempt = 0; attempt < 2 && this.insertion === insertion; attempt++) {
            const reply = await this.ask(device, command, params);
            // Two bytes of station code, then the block number if there is one, then the block.
            const data = reply?.params.slice(2 + params.length);
            if (data?.length === 128 && params.every((p, i) => reply!.params[2 + i] === p)) return data;
          }
          throw new Error('The card was taken out too soon. Put it in again.');
        },
        secondsOfDay(new Date()),
      );
      await this.onCard?.(card);
      if (this.insertion === insertion) await send(device, [ACK]);
    } catch (e) {
      if (this.current === connection && this.latest === insertion) this.cardProblem = describe(e);
    } finally {
      if (this.current === connection && this.latest === insertion) this.status = 'ready';
    }
  }

  /** The unit can't be used with the screen off, so keep it on while connected. */
  private keepAwake = () => {
    if (this.status === 'off' || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
    if (this.wakeLock && !this.wakeLock.released) return;
    navigator.wakeLock.request('screen').then(
      (lock) => {
        if (this.status !== 'off') this.wakeLock = lock;
        else void lock.release();
      },
      () => {}, // Refused, for example to save battery.
    );
  };
}

const isSiUnit = (d: USBDevice) => d.vendorId === USB_ID.vendorId && d.productId === USB_ID.productId;
const describe = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Where to read or write serial data. The number differs between versions of the chip (1 on some, 2 on others). */
function endpoint(device: USBDevice, direction: USBDirection): USBEndpoint {
  const { alternates } = device.configuration?.interfaces.find((i) => i.interfaceNumber === INTERFACE) ?? { alternates: [] };
  const found = alternates[0]?.endpoints.find((e) => e.direction === direction && e.type === 'bulk');
  if (!found) throw new Error(`This unit has no USB endpoint for data ${direction}.`);
  return found;
}

async function control(device: USBDevice, request: number, value: number, data?: BufferSource): Promise<void> {
  const setup: USBControlTransferParameters = { requestType: 'vendor', recipient: 'interface', request, value, index: INTERFACE };
  await (data ? device.controlTransferOut(setup, data) : device.controlTransferOut(setup));
}

async function setBaudRate(device: USBDevice, rate: number): Promise<void> {
  const data = new ArrayBuffer(4);
  new DataView(data).setUint32(0, rate, true);
  await control(device, 0x1e, 0, data);
}

async function send(device: USBDevice, bytes: number[]): Promise<void> {
  await device.transferOut(endpoint(device, 'out').endpointNumber, new Uint8Array(bytes));
}

export const siReader = new SiReader();
