# UDBScripts for Doom mapping

A collection of [UDBScript](https://github.com/UltimateDoomBuilder/UltimateDoomBuilder/tree/master/Source/Plugins/UDBScript) scripts for [Ultimate Doom Builder](https://github.com/UltimateDoomBuilder/UltimateDoomBuilder) (UDB): editor tools that automate repetitive or error-prone construction work in Doom maps. Each script works on the current selection, is one undo step, and has a dry-run option.

## Scripts

| Topic | Script | File | What it does |
| --- | --- | --- | --- |
| [Door fights](#door-fights) | [Teleport-in room](#teleport-in-room) | `door-fights/teleport_in_room.js` | Empties a room; its monsters teleport onto a few pads once the player is inside |
| [Door fights](#door-fights) | [Closets room](#closets-room) | `door-fights/closets_room.js` | Empties a room; its monsters wait in closets in its walls that open when the player enters |

---

## Requirements

- **Ultimate Doom Builder** with the UDBScript plugin (bundled with UDB). The scripts need UDBScript feature version 4 or later.
- The map format and game configuration each script needs are listed in its section. The current scripts need a map in **Doom format** with a **Boom** (or MBF21) game configuration, for example *Boom: Doom 2 (Doom format)*, and a Boom-compatible source port to play it (dsda-doom, Woof!, PrBoom+, GZDoom; complevel 9 or higher in the PrBoom family).

## Installation

Copy the script files (or whole topic folders) into the `UDBScript/Scripts` folder of your UDB installation:

```
<UDB folder>/UDBScript/Scripts/teleport_in_room.js
<UDB folder>/UDBScript/Scripts/closets_room.js
```

UDB picks new scripts up immediately. They appear in the **Scripts** docker panel at the side of the editor window, where you also set their options and run them. Subfolders show up as groups.

> **Flatpak:** UDBScript only reads scripts from inside the UDB installation folder. In the Flatpak version that folder is part of the read-only app image, so scripts cannot be added there. Use a regular (non-Flatpak) installation of UDB.

You can bind a hotkey to a script: right-click it in the docker, assign it to a script slot, then set a key for *Execute Script Slot x* in *Tools → Preferences → Controls*.

## General usage

1. **Work on a copy of your WAD** the first time you use a script.
2. Select what the script's section asks for.
3. Select the script in the Scripts docker and set its options. Run it once with **Dry run** set to `true`: it reports what it would do and changes nothing.
4. Set **Dry run** back to `false` and run it. A message at the end lists what was built and anything it could not do; the running-script window's log lists every step.
5. Check the result in the editor and test it in the game.

**Ctrl+Z** undoes a whole script run. If a script fails halfway, it undoes its own changes.

---

# Door fights

A **door fight** happens when a big room full of monsters is entered through a door: the monsters see the player in the doorway, wake up, and the player steps back and kills them one by one through the opening. It is safe for the player, dull, and wastes the room. Both scripts of this topic make the room start **empty** and fill it only once the player is inside.

| Choose **Teleport-in room** when | Choose **Closets room** when |
| --- | --- |
| The area is open: yards, canyons, lakes | The room is an enclosed hall |
| The walls back onto other rooms, or there is room for only a few closets | There is empty space behind straight walls |
| Many monsters must arrive, or the room has many entrances | You want the arrival to look built: walls sliding up, shooters stepping onto a gallery |
| You want to edit arrivals later without touching the room's walls | You will check the closet faces by eye |

> **Why not the ambush flag?** An ambush ("deaf") monster ignores noise only as long as it cannot see the player. When the player fires from the doorway, every ambush monster with a line of sight to him wakes, wherever it faces. Turning monsters away lets the player walk in unseen, but the first shot from the door still starts the door fight.

**Shared by both scripts**

- **Format**: Doom format with Boom features (conveyor 252 and the *pass use* line flag). Hexen-format and UDMF maps are refused.
- **Selection**: in **Sectors mode**, select **every sector of the room**: the floor, steps, ledges, platforms, galleries, everything the room's monsters stand on. Not the doors or the corridors leading in.
- **Monsters**: all monsters in the selected sectors, on any skill. Cyberdemons and spider masterminds stay where they are.
- **Entrances**: every line from outside into the room that the player can cross: not impassable, a step of at most 24 into the room, an opening of at least 56, or a door.
- **Triggers**: an entrance line without an action becomes the trigger itself. An entrance line that already has an action (a door face, for example) gets a thin **trigger strip** just inside the room instead: an 8-unit sector copying the room sector, whose inner edge is the trigger. All triggers get the *pass use* flag, so they never swallow the use key of a door or switch behind them.

## Teleport-in room

**File:** `door-fights/teleport_in_room.js` · **Select:** the room's sectors

The room's monsters move into a **pen** far outside the map. When the player crosses any entrance of the room, they teleport onto **3 to 6 pads** in the room, a few at a time.

```
 pen box (conveyor east)          barrier   pad lines       return strip (conveyor east)
 +--------------------------+------------+  126 (WR)   +------+------+------+------+------+
 | return  row 1: o o o o ->|  floor +32 |--> pad 1    |      |      |      |      |      |
 | spots   row 2: o o o   ->|  lowered   |--> pad 2    | 4 x 126 back to the return spots |
 |  x x    row 3: o o o o ->|  by W1 38  |--> pad 3    |      |      |      |      |      |
 +--------------------------+------------+             +------+------+------+------+------+
   control sector: special 252 (carry) on the pen tag, running east, pushes everything east
```

| Part | How it is built | What it does |
| --- | --- | --- |
| Pen box | One sector south-east of the map, the **pen tag** | Holds the monsters, one row per pad. Sealed: no sound or sight reaches them |
| Conveyor | A small control sector with a **252** line (carry, 64 long) on the pen tag | Pushes everything in the pen east, about 2 units per tic |
| Barrier | One strip per row, 32 wide, floor 32 higher, pen tag | Holds the monsters back until the room is entered |
| Triggers | Every entrance line of the room: **W1 38** (floor lower to lowest), pen tag, *pass use* | Lowers the barrier |
| Pad lines | The barrier's east edge, one segment per row: **126** (WR teleport, monsters only) | Sends each row's monsters to its pad |
| Pads | A square sector in the room (a copy of the room sector) with its own tag and a teleport destination thing | Where the monsters appear, facing the destination's angle |
| Return strip | Five strips east of the pad lines with four **126** lines to four return spots at the pen's west end | A monster whose pad is occupied rides on and is sent back to queue again |

Monsters arrive **asleep**: they wake when they see the player or when he fires. A pad takes the next monster once the previous one has walked off it, so the first few arrive at once and the rest follow in waves once the fight starts.

#### How the script chooses

In addition to the [shared rules](#door-fights) for monsters, entrances and triggers:

- **Pads**: the monsters are grouped by position (k-means); each group gets a pad near where it stood. A pad spot must be
  - inside the room, on an **untagged** sector (a pad sector gets its own tag, so on a tagged floor such as ice, mud, a sky transfer or a moving floor it would lose that effect),
  - clear of walls for the largest monster of its group,
  - at least *entrance distance* (default 192) from every entrance, so nothing appears in the player's face,
  - at least 128 units from the other pads.

#### Options

| Option | Default | Meaning |
| --- | --- | --- |
| Maximum number of pads | 6 | Upper limit; the script uses about one pad per 6 monsters, at least 3 |
| Minimum distance of a pad from an entrance | 192 | Larger: monsters appear deeper in the room |
| Pad size | 64 | Side of the pad square |
| Dry run | false | Report only |

#### Editing a teleport-in room later

| You want to | Do this |
| --- | --- |
| Add a monster | Place it in the pen box, in the row of the pad it should use (rows run west to east, one per pad). Keep it off the barrier and the return strip |
| Remove a monster | Delete it from the pen |
| Send a monster to another pad | Drag it into another row |
| Move a pad | Drag the pad sector together with its destination thing. Keep the tag. Keep the spot clear of walls for the biggest monster of that row |
| Add an entrance trigger | Any line the player crosses: special 38, the pen tag, *pass use* flag |
| Undo the whole room | Move the monsters back into the room and delete the pen; remove the 38 specials |

Do not change the pen's floor heights, the barrier height (32), the conveyor control line, or the direction of the pad and return lines (their front side must face west, into the pen: teleport lines only work when crossed from the front).

## Closets room

**File:** `door-fights/closets_room.js` · **Select:** the room's sectors

The room's monsters move into **closets in the room's walls**. When the player crosses any entrance, all closets open at once and the monsters come out.

```
             room
   ===========+--------+===========     <- the room's wall
              | slab   |                <- door slab, 16 deep, closed (floor = ceiling), closet tag
              +--------+
              |        |
              | closet |  96 / 128 / 144 deep
              |        |
              +--------+
```

| Part | How it is built | What it does |
| --- | --- | --- |
| Door face | The piece of your wall in front of the closet: your wall texture in the **upper** slot, rows continuing the wall's pattern, **secret** flag | Looks like wall while closed; the texture rides up with the door. The automap shows a plain wall |
| Door slab | A sector 16 deep, floor = ceiling = room floor, the **closet tag** | Opens to the closet's ceiling minus 4 |
| Closet | The room's floor, 128 high (or the room's height if lower) | Holds the monsters, facing into the room |
| Triggers | Every entrance: **W1 2** (open door, stays open), closet tag, *pass use* | Opens all closets |

Closet monsters keep their skill flags and have no ambush flag: once their door is open they come out at the player's first shot or when they see him.

#### How the script chooses

In addition to the [shared rules](#door-fights) for monsters, entrances and triggers:

- **Closet spots** are on the room's **straight, axis-aligned** one-sided walls without an action, in rooms at least 96 high, where the space behind the wall is completely empty: no other sector and no line nearby. A spot is used only if it is at least *entrance distance* (default 192) from every entrance and no solid decoration or barrel stands within *front clearance* (default 96) in front of it, where it would block the way out.
- **Sizes**: 192 wide × 128 deep (144 if the room has an arachnotron), or 128 × 96 where less space is free. Bigger closets and closets on different walls are preferred, until the closets hold all monsters or the maximum is reached.
- **Wall alignment**: UDB copies a line's texture offsets when it splits it, which would shift your wall's pattern behind each closet. The script recalculates the x offset of every piece of a split wall from the original wall, so the pattern continues exactly. The door face gets the y offset that matches the wall's rows.
- **Monsters**: biggest first, into the first closet with room. Monsters that do not fit stay in the room; the final message says how many.

#### Options

| Option | Default | Meaning |
| --- | --- | --- |
| Maximum number of closets | 6 | |
| Minimum distance of a closet from an entrance | 192 | Larger: the walls open deeper in the room |
| Free space needed in front of a closet | 96 | No solid decoration or barrel closer than this in front of a closet |
| Dry run | false | Report only |

#### After running

- **Check every closet face** in 3D mode: it should look like the wall around it. Change offsets or add a hint if you like.
- Closets take the flats of the room sector they open into.
- To change a closet's contents, drag monsters in or out of it. To remove a closet, delete its slab and closet sectors and redraw the wall (or undo the script run).

## Testing door-fight rooms

Both scripts check geometry while they build, but nothing replaces playing the room.

1. **Stand outside an entrance without moving**: the room must stay empty (teleports) or its walls closed (closets).
2. **Walk in**: the first monsters should appear within a second or two.
3. **Press use on every door and switch** near the room's entrances, from both sides. The triggers carry *pass use*, so they must not swallow the use key; if a door does not react, check that flag.
4. Run UDB's **map analysis** (F4) for unclosed sectors, overlapping lines and stuck things.
5. For a clean test of a teleport-in room, delete all monsters outside the pen in a test copy: otherwise normal monsters attack the test player and hide what the pen does.
6. To test the retry of a teleport-in room: in a test copy, block every pad but one with a solid decoration and the last one with a barrel; walk in and shoot the barrel. Monsters must still arrive there.

## Limitations

- **Doom format with Boom features only.** No Hexen format or UDMF (their action numbers and arguments differ).
- **Teleport pads need untagged floors.** If the whole room is tagged (ice, mud, sky transfer, moving floors), the teleport script stops with a message. Silent line-to-line teleports (Boom 267) would work there but need free-standing destination lines, which UDB's drawing function cannot create reliably from a script.
- **Closets need axis-aligned walls** with free space behind them. Diagonal walls are skipped.
- **Entrances the scripts cannot see** (teleporters into the room, lifts that rise into it from below the floor, jumps from ledges) get no trigger. Check the room's ways in yourself; add a trigger where one is missing.
- **Player starts and voodoo dolls** must not be inside the room: the triggers would never be crossed.
- **Bosses** (cyberdemon, spider mastermind) are never moved.
- **Rooms with timed set pieces** (voodoo-doll scripts, timed crushers, sinking stairs) are better left alone.

## Troubleshooting

| Message | Meaning |
| --- | --- |
| *Select the sectors of the room first* | Nothing selected in Sectors mode |
| *No monsters in the selected sectors* | Check the selection; monsters with no skill flag or multiplayer-only monsters are ignored |
| *No entrance into the selected sectors found* | The room is sealed or every way in is impassable or a step of more than 24 |
| *No clear pad spot found* | Floors tagged, too little room, or every spot too close to an entrance: lower *entrance distance* or select a bigger area |
| *No closet space found* | No straight wall with empty space behind it far enough from the entrances: use the teleport script instead |
| *NO TRIGGER for entrance lines …* | The script could not place a trigger there; add one by hand with the special and tag given in the message |
| *Drawing … failed* | UDB's drawing function refused the geometry; nothing was kept (the run is undone). Report the map and room |
