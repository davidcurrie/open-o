# Open-O

Run an orienteering event from an Android phone or tablet: import courses and entries, download SI cards, print splits and
publish results. It is an installable web app (Svelte + Vite). There is no server: each event is stored on one device, and
everything works without a signal once the app has been opened.

## What it does

- **Courses** from IOF XML 3.0 or 2.0.3 (Condes, Purple Pen, OCAD), or typed in. Line and score courses can be mixed in one event.
- **Entries** from a Racesignup `.xlsx` or `.csv`, keeping club, age class and membership number. Importing a newer file
  updates people who haven't downloaded, and never removes anyone. Entries can also be added on the day.
- **Download** from a SPORTident USB unit: SI-Card 5, 6, 8, 9, 10, 11, SIAC and pCard. A card that isn't entered can be
  given to someone, or made into a new entry with the course worked out from the punches.
- **Splits slips** on a Bluetooth receipt printer, automatically if wanted.
- **Results** by course or age class, with or without splits, as PDF, a web page or IOF XML 3.0.

## Rules worth knowing

- The start time is the start punch, or the allocated start if there isn't one. The Event tab can swap this round.
- Extra punches never matter on a line course. A missing control, or one in the wrong order, is a mispunch.
- Score controls are worth what the course file says. Without that, the tens of the code: 45 is worth 40. The time limit (60
  minutes), penalty (10 points for each minute or part of one) and points can be changed for each course.
- Equal scores are separated by time.
- **Age class** comes from Racesignup's Class column if it looks like one (M21, W55), and otherwise from Age Category. At
  colour-coded events the Class column holds the course name.
- **Age class in IOF XML**: grouped by age class, it is the `<Class>`. Grouped by course, the course takes that place and IOF
  XML has nowhere else for it, so it goes in an `<Extensions>` element that other programs will ignore.

## Equipment

- Chrome on Android: 138 or later for the printer. Web apps can't use USB or Bluetooth serial on iPhones and iPads.
- A SPORTident unit **with a USB cable**, using a USB-C (OTG) adapter. It must be in Readout mode, with extended protocol and
  handshake on and auto send off. The app warns if it isn't, but never changes the unit's settings. The unit beeps only once the
  download is saved.
- A receipt printer that uses Bluetooth Classic (serial port profile) and ESC/POS, paired in Android's settings first. Accents
  are left off slips, as printers don't agree on how to print them.

The unit and printer code has only been tested against simulated devices so far, so **try it with real ones before relying on
it at an event**.

## Deploying

Pushing to `main` runs the tests, then publishes to GitHub Pages at https://davidcurrie.github.io/open-o/
(`.github/workflows/deploy.yml`). This needs **Settings > Pages > Source** set to **GitHub Actions** once. The site is public,
but it holds only the app: events never leave the device they are on.

An installed app picks up a new version the next time it is opened with a signal, and asks on the home screen before switching.

## Development

Requires Node 22.18 or later.

```sh
npm install
npm run dev
npm test
npm run check   # types
npm run build   # static files in dist/, for any HTTPS site
```

USB, Bluetooth and offline use need HTTPS (or localhost).

- `src/lib/`: everything that doesn't need a browser screen or a device: matching punches, results, imports, exports, the SPORTident protocol.
- `src/device/`: the SI unit (WebUSB) and printer (Web Serial).
- `src/views/`, `src/session.svelte.ts`, `src/store.ts`: the screens, the open event, and storage (IndexedDB).

To check exports against the official schema too, get `IOF.xsd` from the
[IOF data standard](https://github.com/international-orienteering-federation/datastandard-v3), then run
`IOF_XSD=path/to/IOF.xsd npm test` (needs `xmllint`).
