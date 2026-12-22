import { additionalText, columns, describeGroup, splitCells, splitHeader, subtitle, type TableOptions } from './exportTable.ts';
import { groupResults, type Placed, type ResultGroup } from './results.ts';
import { escapeXml as esc } from './exportXml.ts';
import type { OEvent } from './types.ts';

const STYLE = `
body{font:15px/1.35 system-ui,sans-serif;margin:1rem;color:#111;background:#fff}
h1{margin:0;font-size:1.5rem}h2{margin:1.75rem 0 .1rem;font-size:1.2rem}p{margin:.1rem 0 .5rem;color:#555}
nav a{display:inline-block;margin:.25rem .75rem .25rem 0}
.scroll{overflow-x:auto}
table{border-collapse:collapse}
th,td{padding:.25rem .55rem;border-bottom:1px solid #ddd;text-align:left;vertical-align:top;white-space:nowrap}
th{background:#f4f4f5;font-size:.85rem}
.n{text-align:right;font-variant-numeric:tabular-nums}
.leg{color:#666;font-size:.85rem}.missing{color:#b91c1c}
.visits{white-space:normal}.visits span{display:inline-block;min-width:5.2rem;margin:0 .4rem .3rem 0;font-variant-numeric:tabular-nums}
@media print{body{margin:0;font-size:10px}nav{display:none}.scroll{overflow:visible}tr{break-inside:avoid}}
`;

/** One page that needs nothing else, to put on a website or send to people. */
export function exportHtml(event: OEvent, { grouping, splits }: TableOptions): string {
  const groups = groupResults(event, grouping);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(event.name)} – ${splits ? 'splits' : 'results'}</title>
<style>${STYLE}</style>
</head>
<body>
<h1>${esc(event.name)}</h1>
<p>${esc(subtitle(event))}</p>
<nav>${groups.map((g, i) => `<a href="#g${i}">${esc(g.title)}</a>`).join('')}</nav>
${groups.map((g, i) => section(g, i, splits)).join('\n')}
</body>
</html>
`;
}

function section(g: ResultGroup, index: number, splits: boolean): string {
  const cols = columns(g);
  const header = splits ? splitHeader(g) : [];
  const scored = g.course.kind === 'score';
  const extras = splits && !scored && g.results.some((r) => r.additional.length);
  const heads = [
    ...cols.map((c) => `<th${c.numeric ? ' class="n"' : ''}>${c.title}</th>`),
    ...header.map((h) => `<th class="n">${esc(h)}</th>`),
    ...(splits && scored ? ['<th>Controls visited</th>'] : []),
    ...(extras ? ['<th>Other punches</th>'] : []),
  ];
  const row = (r: Placed) => {
    const cells = splits ? splitCells(r) : [];
    const values = cols.map((c) => `<td${c.numeric ? ' class="n"' : ''}>${esc(c.value(r))}</td>`);
    if (splits && scored) {
      const visits = cells.map((c) => `<span><b>${esc(c.label)}</b><br>${c.total}<br><i class="leg">${c.leg}</i></span>`);
      values.push(`<td class="visits">${visits.join('')}${r.additional.length ? `<br>${esc(additionalText(r))}` : ''}</td>`);
    } else if (splits) {
      values.push(
        ...header.map((_, i) => {
          const c = cells[i];
          return c ? `<td class="n${c.missing ? ' missing' : ''}">${c.total}<br><span class="leg">${c.leg}</span></td>` : '<td></td>';
        }),
      );
      if (extras) values.push(`<td>${esc(additionalText(r))}</td>`);
    }
    return `<tr>${values.join('')}</tr>`;
  };
  return `<section>
<h2 id="g${index}">${esc(g.title)}</h2>
<p>${esc(describeGroup(g))}</p>
<div class="scroll"><table>
<thead><tr>${heads.join('')}</tr></thead>
<tbody>
${g.results.map(row).join('\n')}
</tbody>
</table></div>
</section>`;
}
