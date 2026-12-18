/// <reference path="../../udbscript.d.ts" />

`#version 4`;

`#name Teleport-in room`;

`#description Turns the selected sectors (a room) into a teleport-in room against door fights: the room's monsters move into a pen outside the map and teleport onto a few pads in the room once the player crosses any entrance. Select the room's sectors (Sectors mode) and run. Doom/Boom format only (needs Boom: conveyor 252, line-to-line teleport 267, pass-use flag). Floating monsters stay in the room. Everything is undoable with Ctrl+Z.`;

`#scriptoptions

maxpads
{
	description = "Maximum number of pads";
	default = 6;
	type = 0;
}

entrygap
{
	description = "Minimum distance of a pad from an entrance";
	default = 192;
	type = 0;
}

padsize
{
	description = "Pad size (square, map units)";
	default = 64;
	type = 0;
}

dryrun
{
	description = "Only report what would be built, change nothing";
	default = false;
	type = 3;
}
`;

// ---------------------------------------------------------------------------------------------
// Monster table: type -> [name, radius, height]
const MONSTERS = {
	3004: ['zombieman', 20, 56], 9: ['shotgun guy', 20, 56], 65: ['chaingunner', 20, 56],
	3001: ['imp', 20, 56], 3002: ['demon', 30, 56], 58: ['spectre', 30, 56], 3006: ['lost soul', 16, 56],
	3005: ['cacodemon', 31, 56], 69: ['hell knight', 24, 64], 3003: ['baron of hell', 24, 64],
	68: ['arachnotron', 64, 64], 71: ['pain elemental', 31, 56], 66: ['revenant', 20, 56],
	67: ['mancubus', 48, 64], 64: ['arch-vile', 20, 56], 84: ['wolfenstein ss', 20, 56],
	16: ['cyberdemon', 40, 110], 7: ['spider mastermind', 128, 100]
};
const BOSSES = [16, 7];
// floating monsters stay in the room: a conveyor only carries things standing on the floor, and
// making it carry floaters (fake water) also carries teleport fog, which then loops onto the pads
const FLOATERS = [3005, 3006, 71];
const FLAT = 'FLAT1';

if (UDB.Map.isHexen || UDB.Map.isUDMF)
	UDB.die('This script works on Doom/Boom format maps only.');

const opts = UDB.ScriptOptions;
const room = UDB.Map.getSelectedSectors();
if (room.length == 0)
	UDB.die('Select the sectors of the room first (Sectors mode).');
const inRoom = new Set(room.map(s => s.index));

// ---------------------------------------------------------------------------------------------
// helpers
function pt(v) { return [v.x, v.y]; }
function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
function segDist(p, a, b) {
	const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
	let u = l2 == 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
	u = Math.max(0, Math.min(1, u));
	return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy);
}
function segsCross(p1, p2, q1, q2) {
	const o = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
	return o(p1, p2, q1) * o(p1, p2, q2) <= 0 && o(q1, q2, p1) * o(q1, q2, p2) <= 0;
}
function sectorAt(p) {
	for (const s of UDB.Map.getSectors())
		if (s.intersect(p)) return s;
	return null;
}
function roomSectorAt(p) {               // only the room's sectors (much faster than sectorAt)
	for (const s of room)
		if (s.intersect(p)) return s;
	return null;
}
function lineEnds(ld) { return [pt(ld.start.position), pt(ld.end.position)]; }
function findLine(p, q) {
	for (const ld of UDB.Map.getLinedefs()) {
		const [a, b] = lineEnds(ld);
		if ((dist(a, p) < 0.5 && dist(b, q) < 0.5) || (dist(a, q) < 0.5 && dist(b, p) < 0.5)) return ld;
	}
	return null;
}
function linesOnX(x, y0, y1) {            // lines lying on the vertical x between y0..y1
	return UDB.Map.getLinedefs().filter(ld => {
		const [a, b] = lineEnds(ld);
		return Math.abs(a[0] - x) < 0.5 && Math.abs(b[0] - x) < 0.5 &&
			Math.min(a[1], b[1]) >= Math.min(y0, y1) - 0.5 && Math.max(a[1], b[1]) <= Math.max(y0, y1) + 0.5;
	});
}
function rect(x0, y0, x1, y1) {
	return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
}
function setFlag(obj, flag, value) {
	try { obj.flags[flag] = value; } catch (e) { UDB.log('could not set flag ' + flag + ': ' + e); }
}
function hideSectorLines(s) {
	s.getSidedefs().forEach(sd => setFlag(sd.line, '128', true));
}
function closed(s) { return s.floorHeight >= s.ceilingHeight; }

// ---------------------------------------------------------------------------------------------
// 1. monsters of the room
const things = UDB.Map.getThings();
let mons = [], kept = [];
for (const t of things) {
	if (!(t.type in MONSTERS) || t.flags['16']) continue;
	if (!(t.flags['1'] || t.flags['2'] || t.flags['4'])) continue;
	const s = t.getSector();
	if (s == null || !inRoom.has(s.index)) continue;
	if (BOSSES.includes(t.type) || FLOATERS.includes(t.type)) { kept.push(t); continue; }
	mons.push(t);
}
if (mons.length == 0)
	UDB.die('No monsters in the selected sectors.');

// 2. entrances: lines from outside into the room the player can cross
const entries = [];
for (const ld of UDB.Map.getLinedefs()) {
	if (ld.front == null || ld.back == null) continue;
	const fIn = inRoom.has(ld.front.sector.index), bIn = inRoom.has(ld.back.sector.index);
	if (fIn == bIn) continue;
	if (ld.flags['1']) continue;
	const r = fIn ? ld.front.sector : ld.back.sector;
	const o = fIn ? ld.back.sector : ld.front.sector;
	if (r.floorHeight - o.floorHeight > 24) continue;
	if (!closed(o) && Math.min(r.ceilingHeight, o.ceilingHeight) - Math.max(r.floorHeight, o.floorHeight) < 56) continue;
	entries.push({ ld: ld, r: r, roomFront: fIn });
}
if (entries.length == 0)
	UDB.die('No entrance into the selected sectors found.');
const entrySegs = entries.map(e => lineEnds(e.ld));

// 3. pads: k-means over the monster positions, a clear spot near each cluster
const n = mons.length;
const k = Math.min(n, Math.max(Math.min(3, n), Math.min(opts.maxpads, Math.ceil(n / 6))));
const P = mons.map(t => pt(t.position));
let cents = [P[0]];
while (cents.length < k) {
	let best = null, bd = -1;
	for (const p of P) {
		const d = Math.min(...cents.map(c => dist(p, c)));
		if (d > bd) { bd = d; best = p; }
	}
	cents.push(best);
}
for (let it = 0; it < 20; it++) {
	const groups = cents.map(() => []);
	P.forEach(p => groups[cents.reduce((bi, c, i) => dist(p, c) < dist(p, cents[bi]) ? i : bi, 0)].push(p));
	cents = groups.map((g, i) => g.length ? [g.reduce((a, p) => a + p[0], 0) / g.length, g.reduce((a, p) => a + p[1], 0) / g.length] : cents[i]);
}
const members = cents.map(() => []);
mons.forEach(t => members[cents.reduce((bi, c, i) => dist(pt(t.position), c) < dist(pt(t.position), cents[bi]) ? i : bi, 0)].push(t));

const allLines = UDB.Map.getLinedefs().map(ld => lineEnds(ld));
function padSpotOk(q, rmax, hmax, pads) {
	for (const p of pads) if (dist(q, p.pos) < 128) return false;
	for (const [a, b] of entrySegs) if (segDist(q, a, b) < opts.entrygap) return false;
	const clear = Math.max(rmax, opts.padsize / 2) * 1.415 + 2;
	for (const [a, b] of allLines) if (segDist(q, a, b) < clear) return false;
	const s = roomSectorAt(q);
	if (s == null || s.tag != 0) return false;                           // a tagged floor would lose its effect
	if (s.ceilingHeight - s.floorHeight < hmax + 4) return false;
	return s;
}
const pads = [];
for (let j = 0; j < cents.length; j++) {
	if (members[j].length == 0) continue;
	const rmax = Math.max(...members[j].map(t => MONSTERS[t.type][1]));
	const hmax = Math.max(...members[j].map(t => MONSTERS[t.type][2]));
	let found = null;
	const cands = members[j].map(t => pt(t.position)).concat(mons.map(t => pt(t.position)));
	cands.sort((a, b) => dist(a, cents[j]) - dist(b, cents[j]));
	outer:
	for (const c of cands)
		for (const d of [0, 8, 16, 24, 32])
			for (const dx of [-d, 0, d]) for (const dy of [-d, 0, d]) {
				const q = [Math.round(c[0] + dx), Math.round(c[1] + dy)];
				const s = padSpotOk(q, rmax, hmax, pads);
				if (s) { found = { pos: q, sector: s, angle: members[j][0].angle, mons: members[j] }; break outer; }
			}
	if (found) pads.push(found);
	else members[j].forEach(t => kept.push(t));
}
if (pads.length == 0)
	UDB.die('No clear pad spot found (pads need an untagged floor, room for the monsters, and ' + opts.entrygap + ' units to every entrance).');

// report
let report = 'Room: ' + room.length + ' sectors, ' + entries.length + ' entrance lines, ' + mons.length + ' monsters.\n';
pads.forEach((p, i) => report += 'Pad ' + (i + 1) + ' at (' + p.pos + '): ' + p.mons.length + ' monsters\n');
if (kept.length) report += kept.length + ' monsters stay in the room (bosses, floating monsters, or no pad spot for their group).\n';
UDB.log(report);
if (opts.dryrun) {
	UDB.showMessage(report + '\nDry run: nothing was changed.');
	UDB.exit('Dry run');
}

// ---------------------------------------------------------------------------------------------
// 4. tags
const NRET = 8;                                         // return lines per pen
const tags = UDB.Map.getMultipleNewTags(1 + pads.length + NRET);
const PEN = tags[0], PADTAG = tags.slice(1, 1 + pads.length), RET = tags.slice(1 + pads.length);

// 5. pads in the room: small square sectors copying the room sector, own tag, destination thing
pads.forEach((p, i) => {
	const h = opts.padsize / 2, [x, y] = p.pos;
	if (!UDB.Map.drawLines(rect(x - h, y - h, x + h, y + h)))
		UDB.die('Drawing pad ' + (i + 1) + ' failed.');
	const s = sectorAt([x, y]);
	p.sector.copyPropertiesTo(s);
	s.tag = PADTAG[i];
	if (s.special == 9) s.special = 0;
	else if (s.special & 128) s.special = s.special & ~128;      // no second secret
	hideSectorLines(s);
	const t = UDB.Map.createThing([x, y], 14);
	t.angle = p.angle;
	['1', '2', '4'].forEach(f => setFlag(t, f, true));
});

// 6. pen far south-east of the map
let maxX = -1e9, minY = 1e9;
UDB.Map.getVertices().forEach(v => { maxX = Math.max(maxX, v.position.x); minY = Math.min(minY, v.position.y); });
const X0 = Math.round(maxX / 64) * 64 + 1024;
const Ytop = Math.round(minY / 64) * 64 - 1024;
const rows = pads.map((p, i) => {
	const dmax = Math.max(...p.mons.map(t => 2 * MONSTERS[t.type][1]));
	const len = p.mons.reduce((a, t) => a + 2 * MONSTERS[t.type][1] + 16, 0) + 16;
	return { h: Math.ceil((dmax + 16) / 8) * 8, len: len, pad: p, tag: PADTAG[i] };
});
const RMAX = Math.max(...pads.map(p => Math.max(...p.mons.map(t => MONSTERS[t.type][1]))));
// rows plus an empty entry zone at the west end that holds the return exits (only monsters that
// just came back ever stand there, so an exit is hardly ever occupied)
// exits 64 + 2R + 8 apart: a monster that failed an exit because another one just came out there tries
// the next exit one return strip (64) later, when the other has moved 64 on
const EXIT_STEP = 64 + 2 * RMAX + 8;
const ZONE = (NRET - 1) * EXIT_STEP + 2 * RMAX + 32;
const width = Math.ceil((Math.max(...rows.map(r => r.len)) + 128 + ZONE) / 8) * 8;
const X1 = X0 + width, X2 = X1 + 32;
const XS = Array.from({ length: 10 }, (_, j) => X2 + 64 * j);   // 9 strips: 8 return lines, then the end
const Ybot = Ytop - rows.reduce((a, r) => a + r.h, 0);

function makeSector(poly, centre, floor, tag) {
	if (!UDB.Map.drawLines(poly)) UDB.die('Drawing the pen failed.');
	const s = sectorAt(centre);
	s.floorHeight = floor; s.ceilingHeight = 128;
	s.floorTexture = FLAT; s.ceilingTexture = FLAT;
	s.brightness = 144; s.special = 0; s.tag = tag;
	hideSectorLines(s);
	return s;
}
const pen = makeSector(rect(X0, Ybot, X1, Ytop), [X0 + 8, (Ytop + Ybot) / 2], 0, PEN);
let y = Ytop;
const barriers = rows.map(r => {
	const b = makeSector(rect(X1, y - r.h, X2, y), [X1 + 16, y - r.h / 2], 32, PEN);
	r.y0 = y - r.h; r.y1 = y; y -= r.h;
	return b;
});
const strips = Array.from({ length: 9 }, (_, j) => j).map(j => makeSector(rect(XS[j], Ybot, XS[j + 1], Ytop), [XS[j] + 32, (Ytop + Ybot) / 2], 0, PEN));

// pad teleport lines: the barrier rows' east edges, front side in the barrier (126 = WR monster teleport)
rows.forEach((r, i) => {
	const ld = findLine([X2, r.y1], [X2, r.y0]);
	if (ld == null) UDB.die('Pad line ' + (i + 1) + ' not found.');
	if (ld.front.sector.index != barriers[i].index) ld.flip();
	ld.action = 126; ld.tag = r.tag;
	setFlag(ld, '128', true);
});
// return lines between the strips: monster-only silent line-to-line teleports (267, front side west,
// running south), eight of them. Each has its own exit line with the same tag across the pen's full
// height in the entry zone at its west end, running north (opposite, so momentum keeps its direction): a monster comes
// out at the height it went in and keeps its row and pad. A monster only ends at the closed east end
// if all eight exits are occupied in the same pass. (An overflow loop around the pen was tried and
// jammed at its turns with crowds; no fake water either, so teleport fog is not carried.)
const exitStep = EXIT_STEP;
for (let j = 0; j < NRET; j++) {
	const lines = linesOnX(XS[j + 1], Ybot, Ytop);
	if (lines.length == 0) UDB.die('Return line ' + (j + 1) + ' not found.');
	lines.forEach(ld => {
		if (ld.front.sector.index != strips[j].index) ld.flip();
		ld.action = 267; ld.tag = RET[j];
		setFlag(ld, '128', true);
	});
	const xe = X0 + RMAX + 8 + j * exitStep;
	if (!UDB.Map.drawLines([[xe, Ybot + 4], [xe, Ytop - 4]])) UDB.die('Drawing exit line ' + (j + 1) + ' failed.');
	const ex = findLine([xe, Ybot + 4], [xe, Ytop - 4]);
	if (ex == null) UDB.die('Exit line ' + (j + 1) + ' not found.');
	if (ex.start.position.y > ex.end.position.y) ex.flip();      // runs north, front side east
	ex.action = 0; ex.tag = RET[j];
	setFlag(ex, '128', true);
}
// conveyor control sector: its north edge runs east, special 252 (carry) on the pen tag
const cy = Ybot - 320;
makeSector(rect(X0, cy, X0 + 64, cy + 64), [X0 + 32, cy + 32], 0, 0);
const ctl = findLine([X0, cy + 64], [X0 + 64, cy + 64]);
if (ctl == null) UDB.die('Conveyor control line not found.');
if (ctl.start.position.x > ctl.end.position.x)
	UDB.log('WARNING: the conveyor control line runs west; flip the control sector in the editor.');
ctl.action = 252; ctl.tag = PEN;
// two more carrier lines inside the control sector: carriers on one tag add up, three times the speed
// (a single 64-long line moves monsters about 2 units per tic, so late monsters took very long)
[20, 40].forEach(dy => {
	const p = [X0 + 2, cy + 64 - dy], q = [X0 + 62, cy + 64 - dy];
	if (!UDB.Map.drawLines([p, q])) UDB.die('Drawing an extra carrier line failed.');
	const c = findLine(p, q);
	if (c == null) UDB.die('Extra carrier line not found.');
	if (c.start.position.x > c.end.position.x) c.flip();       // runs east
	c.action = 252; c.tag = PEN;
	setFlag(c, '128', true);
});

// 7. monsters into the rows (west of the barrier, one row per pad)
rows.forEach(r => {
	let x = X1 - 8;
	// big monsters (mancubus, arachnotron) at the back of their row: in front of smaller ones they
	// were seen to stop the whole row behind them
	const order = r.pad.mons.slice().sort((a, b) => (MONSTERS[a.type][1] >= 48) - (MONSTERS[b.type][1] >= 48) || MONSTERS[a.type][1] - MONSTERS[b.type][1]);
	order.forEach(t => {
		const rad = MONSTERS[t.type][1];
		x -= rad;
		t.position = [x, Math.round((r.y0 + r.y1) / 2)];
		x -= rad + 16;
	});
});

// 8. triggers: W1 38 (floor lower to lowest) on the pen tag, with pass use
let direct = 0, strip = 0;
const missing = [];
for (const e of entries) {
	const ld = e.ld;
	if (ld.action == 0 && ld.tag == 0) {
		ld.action = 38; ld.tag = PEN;
		setFlag(ld, '512', true);
		direct++;
		continue;
	}
	// a thin trigger strip inside the room, parallel to the entrance line
	const [a, b] = lineEnds(ld);
	const L = dist(a, b);
	if (L < 32) { missing.push(ld.index); continue; }
	const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
	let nx = uy, ny = -ux;                          // right of start->end = front side
	if (!e.roomFront) { nx = -nx; ny = -ny; }
	let done = false;
	for (const d of [8, 16, 24, 32, 48, 64]) {
		const p0 = [a[0] + ux * 8 + nx * d, a[1] + uy * 8 + ny * d];
		const p1 = [b[0] - ux * 8 + nx * d, b[1] - uy * 8 + ny * d];
		const p2 = [p1[0] + nx * 8, p1[1] + ny * 8], p3 = [p0[0] + nx * 8, p0[1] + ny * 8];
		const poly = [p0, p1, p2, p3].map(q => [Math.round(q[0]), Math.round(q[1])]);
		const mid = [(poly[0][0] + poly[2][0]) / 2, (poly[0][1] + poly[2][1]) / 2];
		const s = roomSectorAt(mid);
		if (s == null) continue;
		if (!poly.every(q => { const t = roomSectorAt(q); return t != null && t.index == s.index; })) continue;
		let hit = false;
		for (const ld2 of UDB.Map.getLinedefs()) {
			const [c, d2] = lineEnds(ld2);
			for (let i = 0; i < 4; i++) if (segsCross(poly[i], poly[(i + 1) % 4], c, d2)) { hit = true; break; }
			if (hit) break;
		}
		if (hit) continue;
		if (!UDB.Map.drawLines(poly.concat([poly[0]]))) continue;
		const ts = sectorAt(mid);
		s.copyPropertiesTo(ts);
		hideSectorLines(ts);
		const inner = findLine(poly[3], poly[2]);
		if (inner) {
			inner.action = 38; inner.tag = PEN;
			setFlag(inner, '512', true);
		}
		strip++; done = true;
		break;
	}
	if (!done) missing.push(ld.index);
}

let msg = report + '\nBuilt: pen tag ' + PEN + ' (the trigger tag), pad tags ' + PADTAG.join(', ') + ', return tags ' + RET.join(', ') +
	'.\nPen box at x ' + X0 + '..' + X1 + ', y ' + Ybot + '..' + Ytop + '.\nTriggers: ' + direct + ' entrance lines, ' + strip + ' trigger strips.';
if (missing.length)
	msg += '\nNO TRIGGER for entrance lines ' + missing.join(', ') + ': add one by hand (W1 38, tag ' + PEN + ', pass use).';
msg += '\nTest it: walk in and watch the pads; press use on doors next to the triggers.';
UDB.log(msg);
UDB.showMessage(msg);
