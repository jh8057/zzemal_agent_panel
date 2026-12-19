// Stand-in for the Swift trackpad helper: same line protocol, no real input.
// Echoes each input on stderr-free stdout as a pointer line, and reports Accessibility from an env var.
import { createInterface } from 'node:readline';

let x = 100;
let y = 100;
const out = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
out({ t: 'status', trusted: process.env.HELPER_TRUSTED !== '0' });
out({ t: 'pointer', x, y, width: 1000, height: 800 });
createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.t === 'move') {
    x += m.dx;
    y += m.dy;
  }
  if (m.t === 'text' && m.text === 'crash') process.exit(3);
  out({ t: 'pointer', x, y, width: 1000, height: 800 });
});
