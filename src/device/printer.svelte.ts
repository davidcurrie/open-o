import { escPos, type ReceiptLine } from '../lib/receipt.ts';

/** The Bluetooth Serial Port Profile, which receipt printers use. */
const SERIAL_PORT_PROFILE = '00001101-0000-1000-8000-00805f9b34fb';
const TIMEOUT = 15_000;

interface Settings {
  /** Characters on a line: 32 on 58 mm paper, 48 on 80 mm. */
  width: number;
  /** Print a slip after every download. */
  auto: boolean;
}

function loadSettings(): Settings {
  try {
    return { width: 32, auto: true, ...JSON.parse(localStorage.getItem('printer') ?? '{}') };
  } catch {
    return { width: 32, auto: true };
  }
}

const describe = (e: unknown) => (e instanceof Error ? e.message : String(e));

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('it is not responding. Is it switched on and nearby?')), TIMEOUT);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** A Bluetooth receipt printer that has been paired in the device's settings. */
class Printer {
  readonly supported = 'serial' in navigator;
  settings = $state(loadSettings());
  /** Whether one has been chosen. It is connected to when there is something to print. */
  chosen = $state(false);
  busy = $state(false);
  problem = $state<string | null>(null);
  private port: SerialPort | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor() {
    if (!this.supported) return;
    void navigator.serial.getPorts().then(
      (ports) => {
        // Only Bluetooth ports: on a computer, the SI unit can be a serial port too.
        this.port ??= ports.find((p) => p.getInfo().bluetoothServiceClassId) ?? null;
        this.chosen = this.port !== null;
      },
      () => {},
    );
  }

  saveSettings(): void {
    try {
      localStorage.setItem('printer', JSON.stringify(this.settings));
    } catch {
      // Private browsing: they last until the app is closed.
    }
  }

  /** Asks which printer to use. Must be called from a tap. */
  async choose(): Promise<void> {
    try {
      const port = await navigator.serial.requestPort({ filters: [{ bluetoothServiceClassId: SERIAL_PORT_PROFILE }] });
      if (port !== this.port) await this.disconnect();
      this.port = port;
      this.chosen = true;
      this.problem = null;
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) this.problem = describe(e);
    }
  }

  /** Prints after anything already waiting. Never throws: look at `problem`. */
  print(lines: readonly ReceiptLine[]): Promise<void> {
    const bytes = escPos(lines);
    this.queue = this.queue.then(async () => {
      this.busy = true;
      try {
        await withTimeout(this.write(bytes));
        this.problem = null;
      } catch (e) {
        await this.disconnect();
        this.problem = `Could not print: ${describe(e)}`;
      }
      this.busy = false;
    });
    return this.queue;
  }

  private async write(bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    if (!this.port) throw new Error('no printer has been chosen.');
    const open = this.port.writable !== null;
    try {
      await this.send(this.port, bytes);
    } catch (e) {
      // Printers go to sleep and drop the connection, which only shows up on writing. A fresh one may work.
      if (!open) throw e;
      await this.port.close().catch(() => {});
      await this.send(this.port, bytes);
    }
  }

  private async send(port: SerialPort, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    if (!port.writable) await port.open({ baudRate: 9600 }); // Bluetooth ignores the speed, but it has to be given.
    const writer = (this.writer = port.writable!.getWriter());
    try {
      await writer.write(bytes);
    } finally {
      writer.releaseLock();
      this.writer = null;
    }
  }

  /** Gives up on anything part-way through. Doesn't wait long, as the printer may have gone. */
  private async disconnect(): Promise<void> {
    const port = this.port;
    const closed = (async () => {
      await this.writer?.abort().catch(() => {});
      await port?.close().catch(() => {});
    })();
    await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 2000))]);
  }
}

export const printer = new Printer();
