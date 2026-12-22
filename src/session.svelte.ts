import { printer } from './device/printer.svelte.ts';
import { randomId } from './lib/model.ts';
import { receipt } from './lib/receipt.ts';
import { computeAll, fileCard, rank, type Placed, type Result } from './lib/results.ts';
import type { CardData, Entry, OEvent } from './lib/types.ts';
import { loadEvent, saveEvent } from './store.ts';

/** The last card downloaded, and what still needs deciding about it. */
export interface Download {
  readId: string;
  kind: 'filed' | 'repeat' | 'conflict' | 'several' | 'unknown';
  /** For a conflict: who already has a result with this card. */
  entryId: string | null;
}

/** The event that is open. Every change goes through change(), which saves it. */
export class Session {
  event = $state() as OEvent;
  saveProblem = $state<string | null>(null);
  last = $state<Download | null>(null);
  results = $derived(computeAll(this.event));
  private saving: Promise<void> = Promise.resolve();
  private release: () => void = () => {};

  private constructor(event: OEvent) {
    this.event = event;
  }

  /** Null if there is no such event. Throws if it is open in another tab, which would overwrite our changes. */
  static async open(id: string): Promise<Session | null> {
    const release = await lock(`open-o-${id}`);
    if (!release) throw new Error('This event is already open in another tab or window. Close it there first.');
    const event = await loadEvent(id).catch((e) => {
      release();
      throw e;
    });
    if (!event) {
      release();
      return null;
    }
    const session = new Session(event);
    session.release = release;
    return session;
  }

  async close(): Promise<void> {
    await this.saving;
    this.release();
  }

  /** Finishes when the change is safely stored. Rejects if it couldn't be, though it is still on screen. */
  change(update: (event: OEvent) => void): Promise<void> {
    update(this.event);
    const saved = this.saving.then(async () => {
      try {
        await saveEvent($state.snapshot(this.event) as OEvent);
        this.saveProblem = null;
      } catch (e) {
        this.saveProblem = `Could not save: ${e instanceof Error ? e.message : e}. Make a backup from the Event tab now.`;
        throw e;
      }
    });
    this.saving = saved.catch(() => {});
    // Callers that don't wait rely on saveProblem being shown.
    saved.catch(() => {});
    return saved;
  }

  /** Someone's result with their position so far. */
  placed(entryId: string): Placed | null {
    const result = this.results.get(entryId);
    if (!result) return null;
    return this.ranked(result).find((r) => r.entry.id === entryId) ?? { ...result, position: null, behind: null };
  }

  private ranked = (result: Result) =>
    result.course && result.status !== 'out' ? rank([...this.results.values()].filter((r) => r.course?.id === result.course!.id && r.status !== 'out')) : [];

  /** Stores a card from the unit. Finishes when it is saved, so that the unit only beeps then. */
  async download(card: CardData): Promise<void> {
    const filing = fileCard(this.event, card);
    if (filing.kind === 'repeat') {
      this.last = { readId: filing.read.id, kind: filing.entry ? 'repeat' : 'unknown', entryId: filing.entry?.id ?? null };
      if (filing.entry) this.printSlip(filing.entry.id);
      return;
    }
    const readId = randomId();
    const saved = this.change((event) => {
      event.reads.push({ ...card, id: readId, readAt: Date.now(), ignored: false });
      if (filing.kind === 'filed') event.entries.find((e) => e.id === filing.entry.id)!.readId = readId;
    });
    this.last = { readId, kind: filing.kind, entryId: filing.entry?.id ?? null };
    await saved;
    if (filing.kind === 'filed') this.printSlip(filing.entry.id);
  }

  /** Gives a download to someone, replacing any they had. */
  assign(readId: string, entry: Entry): void {
    const card = this.event.reads.find((r) => r.id === readId)!.card;
    void this.change((event) => {
      for (const e of event.entries) if (e.readId === readId) e.readId = null;
      const existing = event.entries.find((e) => e.id === entry.id);
      const replaced = event.reads.find((r) => r.id === existing?.readId);
      if (replaced) replaced.ignored = true;
      event.reads.find((r) => r.id === readId)!.ignored = false;
      if (existing) Object.assign(existing, { readId, card });
      else event.entries.push({ ...entry, readId, card });
    });
    if (this.last?.readId === readId) this.last = { readId, kind: 'filed', entryId: entry.id };
    this.printSlip(entry.id);
  }

  /** Downloads that don't belong to anyone yet, newest first. */
  unclaimed = $derived.by(() => {
    const claimed = new Set(this.event.entries.map((e) => e.readId));
    return this.event.reads.filter((r) => !r.ignored && !claimed.has(r.id)).reverse();
  });

  /** Prints automatically, if that is wanted and possible. */
  private printSlip(entryId: string): void {
    if (printer.settings.auto && printer.chosen) this.print(entryId);
  }

  print(entryId: string): void {
    const lines = this.slip(entryId);
    if (lines) void printer.print(lines);
  }

  slip(entryId: string) {
    const placed = this.placed(entryId);
    if (!placed) return null;
    const finishers = this.ranked(placed).filter((r) => r.position !== null).length;
    return receipt(this.event, placed, printer.settings.width, finishers);
  }
}

/** Holds a name that only one tab can have. Null if another tab keeps it: it's worth waiting for our own to finish. */
function lock(name: string): Promise<(() => void) | null> {
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(name, { signal: AbortSignal.timeout(1500) }, () => new Promise<void>((release) => resolve(release)))
      .catch((e) => (e instanceof DOMException && e.name === 'TimeoutError' ? resolve(null) : reject(e)));
  });
}
