/// <reference path="../udbscript.d.ts" />

`#version 4`;

`#name Closets room`;

`#description Moves the monsters of the selected sectors (a room) into closets in the room's walls that open when the player enters: against door fights. Select the room's sectors (Sectors mode) and run. The closets go into straight, axis-aligned walls with empty space behind them, away from the entrances. Doom/Boom format only. Everything is undoable with Ctrl+Z; check the closet faces afterwards.`;

`#scriptoptions

maxclosets
{
	description = "Maximum number of closets";
	default = 6;
	type = 0;
}

entrygap
{
	description = "Minimum distance of a closet from an entrance";
	default = 192;
	type = 0;
}

frontclear
{
	description = "Free space needed in front of a closet (no solid decoration)";
	default = 96;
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
const MONSTERS = {
	3004: ['zombieman', 20, 56], 9: ['shotgun guy', 20, 56], 65: ['chaingunner', 20, 56],
	3001: ['imp', 20, 56], 3002: ['demon', 30, 56], 58: ['spectre', 30, 56], 3006: ['lost soul', 16, 56],
	3005: ['cacodemon', 31, 56], 69: ['hell knight', 24, 64], 3003: ['baron of hell', 24, 64],
	68: ['arachnotron', 64, 64], 71: ['pain elemental', 31, 56], 66: ['revenant', 20, 56],
	67: ['mancubus', 48, 64], 64: ['arch-vile', 20, 56], 84: ['wolfenstein ss', 20, 56],
	16: ['cyberdemon', 40, 110], 7: ['spider mastermind', 128, 100]
};
const BOSSES = [16, 7];
// solid decorations and barrels (type -> radius): they must not stand in front of a closet
const SOLID = { 25: 16, 26: 16, 27: 16, 28: 16, 29: 16, 30: 16, 31: 16, 32: 16, 33: 16, 35: 16, 36: 16, 37: 16,
	41: 16, 42: 16, 43: 16, 44: 16, 45: 16, 46: 16, 47: 16, 48: 16, 54: 32, 55: 16, 56: 16, 57: 16,
	70: 16, 85: 16, 86: 16, 2028: 16, 2035: 10 };

if (UDB.Map.isHexen || UDB.Map.isUDMF)
	UDB.die('This script works on Doom/Boom format maps only.');

const opts = UDB.ScriptOptions;
const room = UDB.Map.getSelectedSectors();
if (room.length == 0)
	UDB.die('Select the sectors of the room first (Sectors mode).');
const inRoom = new Set(room.map(s => s.index));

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
	for (const s of UDB.Map.getSectors()) if (s.intersect(p)) return s;
	return null;
}
function roomSectorAt(p) {
	for (const s of room) if (s.intersect(p)) return s;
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
function setFlag(obj, flag, value) {
	try { obj.flags[flag] = value; } catch (e) { UDB.log('could not set flag ' + flag + ': ' + e); }
}
function closed(s) { return s.floorHeight >= s.ceilingHeight; }
function mod(a, m) { return ((a % m) + m) % m; }

// ---------------------------------------------------------------------------------------------
// 1. monsters of the room
let mons = [], kept = [];
for (const t of UDB.Map.getThings()) {
	if (!(t.type in MONSTERS) || t.flags['16']) continue;
	if (!(t.flags['1'] || t.flags['2'] || t.flags['4'])) continue;
	const s = t.getSector();
	if (s == null || !inRoom.has(s.index)) continue;
	if (BOSSES.includes(t.type)) { kept.push(t); continue; }
	mons.push(t);
}
if (mons.length == 0)
	UDB.die('No monsters in the selected sectors.');
const needDeep = mons.some(t => MONSTERS[t.type][1] > 48);

// 2. entrances
const entries = [];
for (const ld of UDB.Map.getLinedefs()) {
	if (ld.front == null || ld.back == null) continue;
	const fIn = inRoom.has(ld.front.sector.index), bIn = inRoom.has(ld.back.sector.index);
	if (fIn == bIn || ld.flags['1']) continue;
	const r = fIn ? ld.front.sector : ld.back.sector, o = fIn ? ld.back.sector : ld.front.sector;
	if (r.floorHeight - o.floorHeight > 24) continue;
	if (!closed(o) && Math.min(r.ceilingHeight, o.ceilingHeight) - Math.max(r.floorHeight, o.floorHeight) < 56) continue;
	entries.push({ ld: ld, r: r, roomFront: fIn });
}
if (entries.length == 0)
	UDB.die('No entrance into the selected sectors found.');
const entrySegs = entries.map(e => lineEnds(e.ld));
const allLines = UDB.Map.getLinedefs().map(ld => lineEnds(ld));
const solids = UDB.Map.getThings().filter(t => t.type in SOLID && !t.flags['16']);

// 3. closet slots on the room's solid walls
function rectClear(x0, y0, x1, y1) {
	const m = 4;
	for (const [a, b] of allLines) {
		if (Math.max(a[0], b[0]) < x0 - m || Math.min(a[0], b[0]) > x1 + m ||
			Math.max(a[1], b[1]) < y0 - m || Math.min(a[1], b[1]) > y1 + m) continue;
		return false;
	}
	return sectorAt([(x0 + x1) / 2, (y0 + y1) / 2]) == null;     // no line nearby and the middle is void
}
const slots = [];
for (const ld of UDB.Map.getLinedefs()) {
	if (ld.back != null || ld.front == null || !inRoom.has(ld.front.sector.index) || ld.action != 0 || ld.tag != 0) continue;
	const R = ld.front.sector;
	if (R.ceilingHeight - R.floorHeight < 96) continue;
	const [a, b] = lineEnds(ld);
	const L = dist(a, b);
	if (L < 160) continue;
	const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
	if (!(Math.abs(u[0]) == 1 || Math.abs(u[1]) == 1)) continue;        // axis-aligned walls only
	const n = [-u[1], u[0]];                                             // outward: the room is on the right
	for (const [w, depth] of [[192, needDeep ? 144 : 128], [128, 96]]) {
		let d = 32;
		while (d + w <= L - 32) {
			const p0 = [a[0] + u[0] * d, a[1] + u[1] * d], p1 = [a[0] + u[0] * (d + w), a[1] + u[1] * (d + w)];
			const f0 = [p0[0] + n[0] * (16 + depth), p0[1] + n[1] * (16 + depth)], f1 = [p1[0] + n[0] * (16 + depth), p1[1] + n[1] * (16 + depth)];
			const xs = [p0[0], p1[0], f0[0], f1[0]], ys = [p0[1], p1[1], f0[1], f1[1]];
			let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
			if (n[0] > 0) x0 += 8; if (n[0] < 0) x1 -= 8; if (n[1] > 0) y0 += 8; if (n[1] < 0) y1 -= 8;   // keep the wall itself out
			const centre = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
			let ok = entrySegs.every(([e0, e1]) => segDist(centre, e0, e1) >= opts.entrygap);
			if (ok) ok = !solids.some(t => {
				const rel = [t.position.x - a[0], t.position.y - a[1]];
				const along = rel[0] * u[0] + rel[1] * u[1], inward = -(rel[0] * n[0] + rel[1] * n[1]);
				const r = SOLID[t.type];
				return along > d - r && along < d + w + r && inward > -r && inward < opts.frontclear + r;
			});
			if (ok) ok = rectClear(x0, y0, x1, y1);
			if (ok) {
				slots.push({ ld: ld, a: a, u: u, n: n, d: d, w: w, depth: depth, centre: centre, room: R, box: [x0, y0, x1, y1] });
				d += w + 32;
			} else d += 32;
		}
	}
}
function capacity(s) { return Math.max(1, Math.floor((s.w - 8) / 48) * Math.floor((s.depth - 8) / 48)); }
const chosen = [];
let cap = 0;
while (slots.length && cap < mons.length + 2 && chosen.length < opts.maxclosets) {
	let best = null, bestScore = null;
	for (const s of slots) {
		const overlap = chosen.some(c => !(s.box[2] + 16 < c.box[0] || c.box[2] + 16 < s.box[0] || s.box[3] + 16 < c.box[1] || c.box[3] + 16 < s.box[1]))
			|| chosen.some(c => c.ld.index == s.ld.index && Math.abs(c.d - s.d) < Math.max(c.w, s.w) + 32);
		if (overlap) continue;
		const far = chosen.length ? Math.min(...chosen.map(c => dist(c.centre, s.centre))) : 1e9;
		const score = (s.w == 192 ? 1e6 : 0) + Math.min(far, 2000);
		if (best == null || score > bestScore) { best = s; bestScore = score; }
	}
	if (best == null) break;
	chosen.push(best);
	slots.splice(slots.indexOf(best), 1);
	cap += capacity(best);
}
if (chosen.length == 0)
	UDB.die('No closet space found: closets need a straight axis-aligned wall with empty space behind it, ' +
		opts.entrygap + ' units from every entrance and nothing solid in front.');

let report = 'Room: ' + room.length + ' sectors, ' + entries.length + ' entrance lines, ' + mons.length + ' monsters.\n';
chosen.forEach((c, i) => report += 'Closet ' + (i + 1) + ' at (' + c.centre.map(Math.round) + '), ' + c.w + ' wide, ' + c.depth + ' deep\n');
UDB.log(report);
if (opts.dryrun) {
	UDB.showMessage(report + '\nDry run: nothing was changed.');
	UDB.exit('Dry run');
}

// ---------------------------------------------------------------------------------------------
// 4. build the closets
const TAG = UDB.Map.getNewTag();
// remember every wall line's texture data before drawing (drawing splits them)
const walls = {};
chosen.forEach(c => {
	if (walls[c.ld.index]) return;
	const sd = c.ld.front;
	walls[c.ld.index] = { a: c.a, u: c.u, len: dist(...lineEnds(c.ld)), room: c.room, tex: sd.middleTexture,
		xo: sd.offsetX, yo: sd.offsetY, lowerUnpegged: !!c.ld.flags['16'] };
});
const closets = [];
chosen.forEach((c, i) => {
	const W = walls[c.ld.index], R = c.room;
	const at = (along, out) => [Math.round(c.a[0] + c.u[0] * along + c.n[0] * out), Math.round(c.a[1] + c.u[1] * along + c.n[1] * out)];
	const q0 = at(c.d, 0), q1 = at(c.d + c.w, 0), q2 = at(c.d + c.w, 16), q3 = at(c.d, 16);
	const q4 = at(c.d + c.w, 16 + c.depth), q5 = at(c.d, 16 + c.depth);
	if (!UDB.Map.drawLines([q0, q1, q2, q3, q0])) UDB.die('Drawing the door slab of closet ' + (i + 1) + ' failed.');
	const slab = sectorAt([(q0[0] + q2[0]) / 2, (q0[1] + q2[1]) / 2]);
	if (!UDB.Map.drawLines([q3, q2, q4, q5, q3])) UDB.die('Drawing closet ' + (i + 1) + ' failed.');
	const closet = sectorAt([(q3[0] + q4[0]) / 2, (q3[1] + q4[1]) / 2]);
	const floor = R.floorHeight, ceil = Math.min(floor + 128, R.ceilingHeight);
	slab.floorHeight = floor; slab.ceilingHeight = floor;
	slab.floorTexture = R.floorTexture; slab.ceilingTexture = R.ceilingTexture;
	slab.brightness = R.brightness; slab.special = 0; slab.tag = TAG;
	closet.floorHeight = floor; closet.ceilingHeight = ceil;
	closet.floorTexture = R.floorTexture; closet.ceilingTexture = R.ceilingTexture;
	closet.brightness = Math.max(96, R.brightness - 32); closet.special = 0; closet.tag = 0;
	// door face: the wall's texture in the upper slot, rows continuing the wall
	const H = UDB.Data.getTextureInfo(W.tex).height || 128;
	const face = findLine(q0, q1);
	if (face == null) UDB.die('Door face of closet ' + (i + 1) + ' not found.');
	const roomSide = face.front.sector.index == slab.index ? face.back : face.front;
	const slabSide = roomSide == face.front ? face.back : face.front;
	roomSide.middleTexture = '-'; roomSide.lowerTexture = '-';
	roomSide.upperTexture = W.tex;
	roomSide.offsetY = W.lowerUnpegged ? W.yo : mod(R.ceilingHeight - (floor + H) + W.yo, H);
	slabSide.upperTexture = '-'; slabSide.middleTexture = '-'; slabSide.lowerTexture = '-';
	face.applySidedFlags();
	setFlag(face, '1', false); setFlag(face, '8', false); setFlag(face, '16', false); setFlag(face, '32', true);
	// tracks, slab back line, closet walls
	slab.getSidedefs().forEach(sd => {
		const ld = sd.line;
		if (ld.index == face.index) return;
		if (sd.other == null) {                                    // a door track
			sd.middleTexture = W.tex;
			setFlag(ld, '16', true); setFlag(ld, '128', true);
		} else {                                                   // the line to the closet
			sd.other.upperTexture = W.tex;
			setFlag(ld, '128', true);
		}
	});
	closet.getSidedefs().forEach(sd => {
		if (sd.other == null) { sd.middleTexture = W.tex; setFlag(sd.line, '128', true); }
	});
	const facing = mod(Math.round(Math.atan2(-c.n[1], -c.n[0]) * 180 / Math.PI / 45) * 45, 360);
	closets.push({ c: c, P: q3, u: c.u, n: c.n, w: c.w, depth: c.depth, facing: facing, ceil: ceil - floor, placed: [], ids: [] });
});
// re-align the x offsets of every piece of each split wall (UDB copies the offsets when splitting)
Object.keys(walls).forEach(k => {
	const W = walls[k];
	for (const ld of UDB.Map.getLinedefs()) {
		const [a, b] = lineEnds(ld);
		const ra = [a[0] - W.a[0], a[1] - W.a[1]], rb = [b[0] - W.a[0], b[1] - W.a[1]];
		const perpA = Math.abs(ra[0] * W.u[1] - ra[1] * W.u[0]), perpB = Math.abs(rb[0] * W.u[1] - rb[1] * W.u[0]);
		if (perpA > 0.5 || perpB > 0.5) continue;
		const alA = ra[0] * W.u[0] + ra[1] * W.u[1], alB = rb[0] * W.u[0] + rb[1] * W.u[1];
		if (Math.min(alA, alB) < -0.5 || Math.max(alA, alB) > W.len + 0.5) continue;
		const sd = [ld.front, ld.back].find(s => s != null && s.sector.index == W.room.index);
		if (sd == null) continue;
		sd.offsetX = W.xo + Math.round(Math.min(alA, alB));
	}
});

// 5. monsters: biggest first, first closet with room
mons.sort((p, q) => MONSTERS[q.type][1] - MONSTERS[p.type][1]);
for (const t of mons) {
	const r = MONSTERS[t.type][1], h = MONSTERS[t.type][2];
	let done = false;
	for (const c of closets.slice().sort((p, q) => p.ids.length - q.ids.length)) {
		if (c.ceil < h + 4) continue;
		for (let out = r + 4; out <= c.depth - r && !done; out += 4)
			for (let along = r + 4; along <= c.w - r && !done; along += 4) {
				const x = c.P[0] + c.u[0] * along + c.n[0] * out, y = c.P[1] + c.u[1] * along + c.n[1] * out;
				if (c.placed.every(([qx, qy, qr]) => Math.abs(x - qx) >= r + qr + 4 || Math.abs(y - qy) >= r + qr + 4)) {
					c.placed.push([x, y, r]); c.ids.push(t);
					t.position = [Math.round(x), Math.round(y)];
					t.angle = c.facing;
					done = true;
				}
			}
		if (done) break;
	}
	if (!done) kept.push(t);
}

// 6. triggers: W1 2 (open door, stay) on the closet tag, with pass use
let direct = 0, strip = 0;
const missing = [];
for (const e of entries) {
	const ld = e.ld;
	if (ld.action == 0 && ld.tag == 0) {
		ld.action = 2; ld.tag = TAG; setFlag(ld, '512', true);
		direct++;
		continue;
	}
	const [a, b] = lineEnds(ld);
	const L = dist(a, b);
	if (L < 32) { missing.push(ld.index); continue; }
	const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
	let nx = uy, ny = -ux;
	if (!e.roomFront) { nx = -nx; ny = -ny; }
	let done = false;
	for (const d of [8, 16, 24, 32, 48, 64]) {
		const poly = [[a[0] + ux * 8 + nx * d, a[1] + uy * 8 + ny * d], [b[0] - ux * 8 + nx * d, b[1] - uy * 8 + ny * d],
			[b[0] - ux * 8 + nx * (d + 8), b[1] - uy * 8 + ny * (d + 8)], [a[0] + ux * 8 + nx * (d + 8), a[1] + uy * 8 + ny * (d + 8)]]
			.map(q => [Math.round(q[0]), Math.round(q[1])]);
		const mid = [(poly[0][0] + poly[2][0]) / 2, (poly[0][1] + poly[2][1]) / 2];
		const s = roomSectorAt(mid);
		if (s == null || !poly.every(q => { const t = roomSectorAt(q); return t != null && t.index == s.index; })) continue;
		let hit = false;
		for (const ld2 of UDB.Map.getLinedefs()) {
			const [c, d2] = lineEnds(ld2);
			for (let i = 0; i < 4 && !hit; i++) if (segsCross(poly[i], poly[(i + 1) % 4], c, d2)) hit = true;
			if (hit) break;
		}
		if (hit || !UDB.Map.drawLines(poly.concat([poly[0]]))) continue;
		const ts = sectorAt(mid);
		s.copyPropertiesTo(ts);
		ts.getSidedefs().forEach(sd => setFlag(sd.line, '128', true));
		const inner = findLine(poly[3], poly[2]);
		if (inner) { inner.action = 2; inner.tag = TAG; setFlag(inner, '512', true); }
		strip++; done = true;
		break;
	}
	if (!done) missing.push(ld.index);
}

let msg = report + '\nBuilt: ' + closets.length + ' closets on tag ' + TAG + '; ' + (mons.length - kept.filter(t => mons.includes(t)).length) +
	' monsters moved in.\nTriggers: ' + direct + ' entrance lines, ' + strip + ' trigger strips.';
const left = kept.filter(t => mons.includes(t));
if (left.length) msg += '\n' + left.length + ' monsters did not fit and stay in the room.';
if (missing.length) msg += '\nNO TRIGGER for entrance lines ' + missing.join(', ') + ': add one by hand (W1 2, tag ' + TAG + ', pass use).';
msg += '\nCheck the closet faces in 3D mode (they continue the wall texture), then test in the game.';
UDB.log(msg);
UDB.showMessage(msg);
