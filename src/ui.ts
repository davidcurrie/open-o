/** Gives a file to the person: saved to their downloads. */
export function download(name: string, type: string, content: BlobPart): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const canShareFiles = (): boolean => !!navigator.canShare?.({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] });

/** Offers a file to other apps: email, WhatsApp, Drive. */
export async function share(name: string, type: string, content: BlobPart): Promise<void> {
  const file = new File([content], name, { type });
  // Browsers only share some types. XML isn't one of them, but it is text.
  const shared = navigator.canShare({ files: [file] }) ? file : new File([content], `${name}.txt`, { type: 'text/plain' });
  try {
    await navigator.share({ files: [shared] });
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'AbortError')) throw e;
  }
}

export const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));
