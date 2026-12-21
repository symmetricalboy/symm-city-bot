"""
Season 1 & Season 2 ("Bluesky Chronicles") Card Catalog, Cosmetics, Story Campaign,
and Pack Definitions for Symm Triad (256 Collectible Cards + City Recruit Floor Card).

Themes:
  - GEOMETRY : Sacred symmetry, fractals, tessellations, crystalline forms, anti-arch tribunals
  - SYNTH    : Synthesizers, FL Studio, Suno experiments, DistroKid, chiptune & rhythm gear
  - ARCADE   : Symmetris blocks, TV-remote play, Balatro, FlappySky, Give a Thing, retro CRTs
  - CYBER    : Wear OS / Wristy, Gemini, Antigravity, AT Protocol / Bluesky, browser extensions
  - LORE     : Iconic symm.city & @symmetricalboy.com Bluesky stories, tattoos, Minneapolis life

Rarity Stat Budgets (Top + Right + Bottom + Left, edges 1..10 where 10 == 'A'):
  - ★0 Recruit   : sum = 10  (emergency free replacement if collection drops < 5)
  - ★1 Common    : sum = 12..15 (edges 1..5)  — 80 cards (40 S1 + 40 S2)
  - ★2 Uncommon  : sum = 16..19 (edges 2..6)  — 68 cards (34 S1 + 34 S2)
  - ★3 Rare      : sum = 20..23 (edges 3..8)  — 52 cards (26 S1 + 26 S2)
  - ★4 Epic      : sum = 24..27 (edges 4..9)  — 36 cards (18 S1 + 18 S2)
  - ★5 Legendary : sum = 28..30 (edges 4..10) — 20 cards (10 S1 + 10 S2)
"""

from __future__ import annotations
import random
from typing import Any

CITY_RECRUIT_KEY = "recruit_000"

# Tuple schema:
# (card_number, card_key, name, theme, rarity, top, right, bottom, left, glyph, hue_a, hue_b, flavor_text)
_RAW_CARDS: list[tuple[int, str, str, str, int, int, int, int, int, str, int, int, str]] = [
    # =========================================================================
    # ★0 EMERGENCY FLOOR CARD (Non-pack safety replacement when < 5 cards)
    # =========================================================================
    (0, CITY_RECRUIT_KEY, "City Recruit", "GEOMETRY", 0, 3, 2, 3, 2, "◇", 210, 230, "Issued free by the City Armory whenever a duelist falls below five cards."),

    # =========================================================================
    # SEASON 1 — ★1 COMMON "BUDDING SYMMETRY" (40 Cards: #001..#040)
    # =========================================================================
    (1, "symm_001", "Unit Square", "GEOMETRY", 1, 3, 3, 3, 3, "□", 195, 220, "Four equal sides, four equal corners — every monument starts here."),
    (2, "symm_002", "Mirror Line", "GEOMETRY", 1, 4, 2, 4, 2, "║", 185, 215, "Fold reality down the middle and check if both halves rhyme."),
    (3, "symm_003", "Horizon Axis", "GEOMETRY", 1, 2, 4, 2, 4, "═", 200, 240, "Flat as a calm lake at dawn across the twin cities."),
    (4, "symm_004", "Isosceles Shard", "GEOMETRY", 1, 5, 3, 2, 3, "△", 175, 210, "Two matching flanks converged on a single sharp idea."),
    (5, "symm_005", "Inverted Wedge", "GEOMETRY", 1, 2, 3, 5, 3, "▽", 165, 205, "Balances delicately on one stubborn point."),
    (6, "symm_006", "Left-Hand Prism", "GEOMETRY", 1, 3, 2, 4, 5, "◁", 210, 255, "Refracts incoming light cleanly toward the western wall."),
    (7, "symm_007", "Right-Hand Prism", "GEOMETRY", 1, 3, 5, 4, 2, "▷", 220, 265, "The chiral twin that bends every beam back eastward."),
    (8, "symm_008", "Paper Tangram", "GEOMETRY", 1, 4, 4, 3, 3, "◈", 190, 230, "Seven simple cuts rearranged into infinite silhouettes."),
    (9, "symm_009", "Sine Wavelet", "SYNTH", 1, 3, 4, 3, 4, "∿", 280, 320, "Zero harmonics, pure fundamental hum at 440 Hz."),
    (10, "symm_010", "Square Pulse", "SYNTH", 1, 4, 3, 4, 3, "⊓", 295, 335, "Hollow 8-bit duty cycle straight from a pocket console."),
    (11, "symm_011", "Sawtooth Ramp", "SYNTH", 1, 5, 4, 2, 3, "⊿", 310, 350, "Bright brassy bite waiting for a low-pass filter sweep."),
    (12, "symm_012", "Patch Cable", "SYNTH", 1, 2, 5, 3, 4, "⌁", 45, 75, "Braided 3.5mm lifeline linking LFO to pitch."),
    (13, "symm_013", "Dusty Fader", "SYNTH", 1, 5, 2, 4, 2, "🎚", 30, 60, "Crackles slightly past +3 dB in the best possible way."),
    (14, "symm_014", "Midi Clock Tick", "SYNTH", 1, 3, 4, 4, 4, "⏱", 265, 305, "Twenty-four pulses per quarter note keeping the whole room locked."),
    (15, "symm_015", "Nylon Guitar Pick", "SYNTH", 1, 4, 4, 2, 4, "ピック", 15, 45, "Lost inside a couch cushion three seconds after the solo."),
    (16, "symm_016", "Cassette Leader", "SYNTH", 1, 3, 5, 2, 3, "📼", 25, 55, "Five seconds of hiss before the beat drops."),
    (17, "symm_017", "I-Piece Drop", "ARCADE", 1, 5, 2, 5, 2, "┃", 185, 200, "Always arrives one turn after you already cleared the well."),
    (18, "symm_018", "O-Block Cube", "ARCADE", 1, 4, 3, 3, 4, "⊞", 50, 65, "Rotate it four times — it refuses to change its mind."),
    (19, "symm_019", "T-Spin Seed", "ARCADE", 1, 4, 4, 2, 4, "⊤", 285, 315, "Tucks snugly into overhangs that shouldn't logically fit."),
    (20, "symm_020", "S-Zig Block", "ARCADE", 1, 3, 5, 3, 3, "⧄", 125, 155, "Creates sneaky parity gaps for careless stackers."),
    (21, "symm_021", "Z-Zag Block", "ARCADE", 1, 3, 3, 3, 5, "⧅", 0, 25, "Mirror image troublemaker on the left wall."),
    (22, "symm_022", "Quarter Slot", "ARCADE", 1, 4, 3, 5, 2, "🪙", 35, 55, "Glowing red reject button warm from Friday night crowds."),
    (23, "symm_023", "Scanline Glow", "ARCADE", 1, 3, 4, 3, 5, "▤", 205, 245, "240p phosphor stripes humming in a dark basement."),
    (24, "symm_024", "1-Up Chime", "ARCADE", 1, 5, 3, 3, 3, "★", 140, 175, "Six ascending arpeggio notes of instant relief."),
    (25, "symm_025", "Silicone Watch Strap", "CYBER", 1, 3, 4, 4, 3, "⌚", 215, 245, "20mm quick-release pins ready for a fresh watchface."),
    (26, "symm_026", "Ambient AOD Pixel", "CYBER", 1, 2, 4, 3, 4, "·", 190, 225, "Sipping microamps at 1 Hz through the night."),
    (27, "symm_027", "Localhost Port 3000", "CYBER", 1, 4, 3, 4, 4, "⌂", 155, 195, "Works on my machine and soon on yours too."),
    (28, "symm_028", "JSON Lexicon Stub", "CYBER", 1, 3, 5, 4, 3, "{}", 205, 235, "Strictly typed schema awaiting federation."),
    (29, "symm_029", "USB-C Braided Cord", "CYBER", 1, 5, 2, 5, 3, "⚯", 230, 260, "Reversible plug — bilateral symmetry you can feel in the dark."),
    (30, "symm_030", "Cron Heartbeat", "CYBER", 1, 3, 3, 5, 3, "♥", 340, 15, "Wakes every sixty seconds, checks the queue, goes back to sleep."),
    (31, "symm_031", "Dotenv Template", "CYBER", 1, 4, 4, 3, 2, "⚙", 210, 230, "Committed safely with placeholder strings and good intentions."),
    (32, "symm_032", "Cold Brew Mug", "LORE", 1, 4, 3, 5, 3, "☕", 25, 45, "Fueling 2 AM bot refactors in Minneapolis."),
    (33, "symm_033", "50 CXP Yapper Coin", "LORE", 1, 4, 4, 4, 3, "💬", 45, 70, "One thoughtful message per minute builds an empire."),
    (34, "symm_034", "Single Cherry Pair", "LORE", 1, 3, 5, 2, 5, "🍒", 345, 15, "Once paid 1.15x; forever immortalized in slot-machine folklore."),
    (35, "symm_035", "Olive Sapling", "LORE", 1, 5, 3, 4, 3, "🫒", 85, 120, "Humble beginnings when the reels go cold."),
    (36, "symm_036", "Verify Button", "LORE", 1, 4, 2, 5, 4, "✓", 140, 170, "Five minutes on the clock to prove you aren't a spam bot."),
    (37, "symm_037", "Thumbs-Up Spark", "LORE", 1, 3, 4, 4, 4, "👍", 40, 65, "Positive reactions amplified by high-level regulars."),
    (38, "symm_038", "Unregistered Domain", "LORE", 1, 5, 4, 2, 4, "🌐", 195, 235, "Twelve dollars a year for an idea that will definitely ship someday."),
    (39, "symm_039", "Cooldown Hourglass", "LORE", 1, 4, 3, 4, 2, "⏳", 35, 65, "Please wait 59m 58s before attempting another heist."),
    (40, "symm_040", "Rule #3 Placard", "LORE", 1, 3, 4, 3, 4, "📜", 180, 220, "Be kind. Assume good intent. Be symmetrical."),

    # =========================================================================
    # SEASON 1 — ★2 UNCOMMON "BILATERAL BALANCE" (34 Cards: #041..#074)
    # =========================================================================
    (41, "symm_041", "Bilateral Butterfly", "GEOMETRY", 2, 4, 5, 3, 5, "🦋", 190, 260, "Twin wings beat in phase across the central spine."),
    (42, "symm_042", "Hexagonal Tile", "GEOMETRY", 2, 5, 4, 5, 4, "⬡", 170, 210, "Nature's favorite zero-gap floorplan."),
    (43, "symm_043", "Golden Spiral", "GEOMETRY", 2, 6, 5, 3, 4, "🌀", 42, 72, "Each chamber expands by 1.618 without losing poise."),
    (44, "symm_044", "Rhombic Lattice", "GEOMETRY", 2, 5, 5, 4, 5, "❖", 200, 240, "Slanted facets bounce attacks back down the diagonal."),
    (45, "symm_045", "Vesica Piscis", "GEOMETRY", 2, 6, 3, 6, 3, "⏢", 255, 295, "Two overlapping circles sharing one luminous almond core."),
    (46, "symm_046", "Triad Triskelion", "GEOMETRY", 2, 6, 6, 3, 3, "☸", 160, 200, "Threefold rotational spin accelerating clockwise."),
    (47, "symm_047", "Compass & Straightedge", "GEOMETRY", 2, 4, 6, 4, 5, "⌖", 210, 245, "No ruler markings permitted — pure Euclidean rigor."),
    (48, "symm_048", "FM 4-Op Carrier", "SYNTH", 2, 6, 4, 5, 4, "🎛", 285, 330, "Glassy electric piano bells straight out of 1986."),
    (49, "symm_049", "Resonant Low-Pass", "SYNTH", 2, 3, 6, 4, 6, "⌒", 300, 345, "Self-oscillates right before the bassline melts the walls."),
    (50, "symm_050", "SID Chip Arpeggio", "SYNTH", 2, 6, 5, 5, 3, "芯片", 265, 310, "Three channels pretending to be a full chord at 50 Hz."),
    (51, "symm_051", "Spring Reverb Tank", "SYNTH", 2, 4, 5, 6, 3, "⌇", 195, 235, "Kick the amplifier and hear thunder roll through metal coils."),
    (52, "symm_052", "Taiko Rimshot", "SYNTH", 2, 5, 6, 3, 5, "🥁", 5, 35, "Mapped over Bluetooth to rotate blocks at breakneck BPM."),
    (53, "symm_053", "Vocoder Formant", "SYNTH", 2, 5, 4, 6, 4, "🎙", 275, 320, "Robotic choir singing late-night synthwave hooks."),
    (54, "symm_054", "Tape Delay Loop", "SYNTH", 2, 4, 6, 3, 6, "∞", 30, 65, "Wow and flutter aging each echo into warm velvet."),
    (55, "symm_055", "DDR Dance Mat", "ARCADE", 2, 6, 4, 6, 2, "✥", 320, 355, "Playing block puzzles with your feet because controllers are optional."),
    (56, "symm_056", "Garbage Line Surge", "ARCADE", 2, 3, 5, 6, 5, "▦", 10, 40, "Four grey rows rising from the floor with one clean gap."),
    (57, "symm_057", "Hard-Drop Shockwave", "ARCADE", 2, 6, 3, 6, 4, "⇓", 190, 225, "Zero lock-delay hesitation — slam it straight home."),
    (58, "symm_058", "Wi-Fi Direct Duel", "ARCADE", 2, 4, 6, 4, 5, "📡", 150, 190, "Peer-to-peer couch multiplayer with zero server lag."),
    (59, "symm_059", "Combo Multiplier x4", "ARCADE", 2, 5, 5, 5, 4, "×4", 45, 80, "Back-to-back clears lighting the border neon gold."),
    (60, "symm_060", "CRT Trinitron Aperture", "ARCADE", 2, 5, 6, 4, 3, "📺", 215, 255, "Razor-sharp RGB phosphors weighing ninety pounds."),
    (61, "symm_061", "Watch Face Complication", "CYBER", 2, 5, 4, 5, 4, "🧭", 175, 215, "Heart rate, UTC clock, and battery arc in 454×454 pixels."),
    (62, "symm_062", "Odin Flash Mode", "CYBER", 2, 6, 5, 2, 5, "⚡", 200, 235, "Hold Volume Down + Power and pray the USB cable holds."),
    (63, "symm_063", "Double Ad-Block Shield", "CYBER", 2, 4, 6, 5, 4, "🛡", 0, 30, "ReVanced in one hand, uBlock in the other — zero banners survive."),
    (64, "symm_064", "pgvector Cosine Beam", "CYBER", 2, 6, 4, 4, 5, "↗", 240, 280, "768 dimensions pointing straight to a forgotten July quote."),
    (65, "symm_065", "ATProto Firehose", "CYBER", 2, 5, 6, 5, 3, "🌊", 200, 225, "Thousands of signed commits streaming down the WebSocket."),
    (66, "symm_066", "Alty Alt-Text Lens", "CYBER", 2, 4, 5, 5, 5, "👁", 165, 205, "Describing every Bluesky screenshot with patient precision."),
    (67, "symm_067", "PS5 Liked-Songs USB", "LORE", 2, 5, 5, 3, 6, "💾", 220, 260, "Custom YouTube Music ripper loaded for marathon couch sessions."),
    (68, "symm_068", "Aegis Shield Deflect", "LORE", 2, 6, 3, 5, 5, "🔰", 145, 180, "Shield armed! The thief walked away empty-handed."),
    (69, "symm_069", "No-DST Hellenic Clock", "LORE", 2, 6, 4, 6, 3, "🏛", 205, 240, "Refuses to shift an hour backward or forward ever again."),
    (70, "symm_070", "POCO Value Champion", "LORE", 2, 4, 6, 5, 3, "📱", 45, 65, "Beating inflation while shipping terminal-coded mini-games."),
    (71, "symm_071", "Stop-Loss Guardrail", "LORE", 2, 3, 5, 6, 4, "📉", 155, 195, "Disciplined risk management beats casino roulette."),
    (72, "symm_072", "Tangled Git Knot", "LORE", 2, 5, 4, 4, 5, "🪢", 260, 300, "Every commit mirrored cleanly across decentralized remotes."),
    (73, "symm_073", "Isometric Camera Rig", "LORE", 2, 5, 6, 3, 5, "📐", 185, 230, "Orthographic 30-degree perfection — the superior game angle."),
    (74, "symm_074", "Split-Pair Orange", "LORE", 2, 4, 5, 4, 5, "🍊", 25, 50, "Sitting on columns 1 and 3 and finally paying 50% pair odds."),

    # =========================================================================
    # SEASON 1 — ★3 RARE "ROTATIONAL HARMONY" (26 Cards: #075..#100)
    # =========================================================================
    (75, "symm_075", "Penrose Aperiodic Kite", "GEOMETRY", 3, 7, 5, 6, 4, "✦", 190, 245, "Covers the infinite plane without ever repeating trivially."),
    (76, "symm_076", "Octahedral Core", "GEOMETRY", 3, 6, 6, 5, 6, "⬨", 210, 265, "Eight equilateral faces suspended in rotational harmony."),
    (77, "symm_077", "Klein Bottle Loop", "GEOMETRY", 3, 7, 4, 7, 4, "♾", 270, 320, "Inside is outside; every border folds back onto itself."),
    (78, "symm_078", "Mandelbrot Boundary", "GEOMETRY", 3, 5, 7, 4, 7, "❋", 290, 340, "Zoom in forever and find the whole card waiting again."),
    (79, "symm_079", "Sacred Metatron Grid", "GEOMETRY", 3, 6, 5, 6, 5, "✡", 45, 85, "Thirteen tangent spheres locking every axis in place."),
    (80, "symm_080", "Eurorack Modular Wall", "SYNTH", 3, 8, 5, 4, 6, "🎛", 305, 350, "Forty blinking patch points and not a single preset save button."),
    (81, "symm_081", "Analog Polysynth Brass", "SYNTH", 3, 6, 7, 6, 4, "🎹", 15, 55, "Six detuned voice cards swelling through stereo chorus."),
    (82, "symm_082", "Chiptune Boss Theme", "SYNTH", 3, 7, 6, 7, 3, "🎵", 330, 15, "175 BPM pulse-width shredding when only four rows remain."),
    (83, "symm_083", "Melodic Stream Deck", "SYNTH", 3, 5, 6, 5, 6, "🎧", 180, 235, "OpenRouter intelligence curating late-night sonic journeys."),
    (84, "symm_084", "Sub-Bass 808 Earthquake", "SYNTH", 3, 4, 7, 8, 3, "🔊", 0, 40, "Rattles every window from Uptown to St. Paul."),
    (85, "symm_085", "Symmetris Ranked Arena", "ARCADE", 3, 7, 6, 5, 5, "🏆", 195, 250, "Real-time versus ladder where hesitation costs the round."),
    (86, "symm_086", "All-Clear Perfect Board", "ARCADE", 3, 6, 6, 6, 5, "✨", 50, 95, "Zero blocks left standing — pure empty grid bliss."),
    (87, "symm_087", "FlappySky Bluebird", "ARCADE", 3, 8, 4, 5, 4, "🐦", 200, 230, "Threading impossible pipes across the AT Protocol."),
    (88, "symm_088", "Android TV Couch Lobby", "ARCADE", 3, 5, 7, 6, 4, "🎮", 135, 180, "Four Bluetooth controllers paired to the living-room screen."),
    (89, "symm_089", "Caseless 44mm Watch 7", "CYBER", 3, 7, 5, 5, 6, "⌚", 170, 220, "No bumper, no screen protector — living dangerously on bare sapphire."),
    (90, "symm_090", "Wristy Companion", "CYBER", 3, 6, 6, 4, 6, "🤖", 185, 240, "Continual memory living right on your wrist."),
    (91, "symm_091", "Ask Everything Node", "CYBER", 3, 7, 4, 6, 5, "❓", 250, 300, "Curiosity federated into a social Q&A town square."),
    (92, "symm_092", "Hermes Agent Dispatcher", "CYBER", 3, 5, 8, 4, 5, "🪽", 35, 75, "Spawns local Llama workers to fix broken cron scripts while you sleep."),
    (93, "symm_093", "Malachite Migrator", "CYBER", 3, 6, 5, 7, 5, "💎", 150, 185, "Carrying identities safely across indie ATProto PDS hosts."),
    (94, "symm_094", "Flash-Lite High Thinker", "CYBER", 3, 8, 5, 5, 5, "🧠", 220, 275, "Maximum reasoning budget packed into featherweight latency."),
    (95, "symm_095", "Lily the Trash Beagle", "LORE", 3, 6, 7, 7, 3, "🐶", 28, 58, "High-school legend: zero kitchen garbage cans were ever safe."),
    (96, "symm_096", "Olive Farmer's Harvest", "LORE", 3, 6, 5, 6, 5, "🌿", 80, 125, "Thick skin, tight grit, and honest 50-CXP messages after a cold streak."),
    (97, "symm_097", "Persepolis Stone Relief", "LORE", 3, 7, 6, 4, 6, "🦁", 38, 68, "Ancient symmetry carved into timeless limestone."),
    (98, "symm_098", "iZeno vs. Kostis Debate", "LORE", 3, 4, 8, 3, 8, "⚔", 350, 210, "macOS polish versus Android freedom — unstoppable force meets immovable Greek."),
    (99, "symm_099", "300k All-In YOLO", "LORE", 3, 8, 3, 8, 2, "🎰", 335, 25, "Why bet fifty when going all-in on the reels exists?"),
    (100, "symm_100", "Minneapolis Snow Sanctuary", "LORE", 3, 5, 6, 7, 5, "❄", 195, 230, "Why leave the house when the synths, servers, and co-op games are inside?"),

    # =========================================================================
    # SEASON 1 — ★4 EPIC "CRYSTALLINE ORDER" (18 Cards: #101..#118)
    # =========================================================================
    (101, "symm_101", "Tesseract Hypercube", "GEOMETRY", 4, 7, 7, 6, 7, "❖", 205, 275, "Twenty-four square faces casting a three-dimensional shadow."),
    (102, "symm_102", "Crystalline Quasicrystal", "GEOMETRY", 4, 8, 6, 8, 4, "✧", 180, 250, "Fivefold diffraction rings once thought impossible by physics."),
    (103, "symm_103", "Supersymmetric Mirror", "GEOMETRY", 4, 6, 8, 5, 8, "🪞", 265, 325, "Every boson paired with its exact fermionic reflection."),
    (104, "symm_104", "Dodecahedron Vault", "GEOMETRY", 4, 9, 6, 6, 5, "⬢", 45, 95, "Twelve pentagonal seals guarding the center nexus."),
    (105, "symm_105", "Ibanez RGA42FM Flame", "SYNTH", 4, 8, 9, 4, 5, "🎸", 15, 50, "Flamed maple top ripping Australian midnight riffs."),
    (106, "symm_106", "Cyberpunk Soundtrack Master", "SYNTH", 4, 7, 8, 6, 6, "💿", 290, 345, "Layered arpeggiators, neon rain pads, and mastering glue."),
    (107, "symm_107", "Harmonic Matrix Mixer", "SYNTH", 4, 8, 6, 7, 6, "🎚", 250, 310, "Every input routed simultaneously to every output in phase."),
    (108, "symm_108", "Symmetris Grandmaster", "ARCADE", 4, 9, 7, 6, 5, "👑", 190, 240, "Twenty lines per minute under maximum gravity."),
    (109, "symm_109", "Quad-Line Symm Clear", "ARCADE", 4, 9, 5, 9, 3, "⚡", 50, 85, "One long cyan bar erasing four rows in a blinding flash."),
    (110, "symm_110", "Arcade Cabinet Marquee", "ARCADE", 4, 7, 7, 8, 4, "🕹", 315, 355, "Backlit acrylic glowing at the end of the tournament row."),
    (111, "symm_111", "Nano Banana 3 Prism", "CYBER", 4, 8, 7, 5, 7, "🍌", 48, 82, "Conjures crisp multi-turn dreamscapes on command — until toggled off."),
    (112, "symm_112", "Antigravity Swarm Core", "CYBER", 4, 7, 8, 7, 5, "🛸", 215, 280, "Parallel subagents refactoring reality while you sip Dr Pepper."),
    (113, "symm_113", "Railway Production Cluster", "CYBER", 4, 6, 8, 8, 4, "🚄", 260, 305, "Zero-downtime rolling deploys from `/backend` and `/mini-app`."),
    (114, "symm_114", "WFF Watchface Architect", "CYBER", 4, 7, 6, 7, 6, "⌚", 170, 230, "Declarative XML watchfaces tuned to the last kilobyte."),
    (115, "symm_115", "Wild West Gunslinger", "LORE", 4, 9, 8, 3, 6, "🤠", 25, 60, "High-noon CXP showdowns when the saloon doors swing open."),
    (116, "symm_116", "Top-3 Podium Crown", "LORE", 4, 8, 6, 6, 6, "🥇", 42, 68, "Rendered in dark-mode PNG glory atop the `/leaderboard`."),
    (117, "symm_117", "100-Message Floating Mind", "LORE", 4, 6, 7, 6, 7, "🔮", 230, 290, "Remembers every running joke without blowing the token budget."),
    (118, "symm_118", "Rule #5: Very Symmetrical", "LORE", 4, 7, 7, 7, 6, "⚖", 185, 255, "Regular symmetry was merely the warm-up."),

    # =========================================================================
    # SEASON 1 — ★5 LEGENDARY "PURE SYMMETRY" (10 Cards: #119..#128)
    # =========================================================================
    (119, "symm_119", "Monolith of Pure Symmetry", "GEOMETRY", 5, 8, 7, 8, 7, "🏛", 190, 290, "Level 60 incarnate — flawless balance across both central axes."),
    (120, "symm_120", "E8 Lie Lattice", "GEOMETRY", 5, 10, 7, 7, 5, "۞", 260, 340, "248-dimensional perfection projected onto a 3×3 grid."),
    (121, "symm_121", "Chiral Singularity", "GEOMETRY", 5, 5, 10, 4, 10, "✦", 175, 265, "Twin A-rank wings slicing left and right simultaneously."),
    (122, "symm_122", "Symmetricalboy Master Console", "SYNTH", 5, 9, 8, 7, 6, "🎹", 295, 45, "Chiptune heart, ambient soul, and every fader dialed to unity."),
    (123, "symm_123", "Resonance Cathedral Organ", "SYNTH", 5, 10, 6, 10, 4, "🎼", 35, 320, "Vertical A-to-A pipe resonance shaking the center row."),
    (124, "symm_124", "Symmetris Eternal Matrix", "ARCADE", 5, 9, 9, 6, 5, "💠", 185, 245, "The mother grid from which every falling block descends."),
    (125, "symm_125", "Triple Seven Jackpot Reel", "ARCADE", 5, 7, 7, 7, 7, "7️⃣", 45, 355, "Four sevens in 4-way Pure Symmetry — resonates on every center line."),
    (126, "symm_126", "The City Brain (@symmcitybot)", "CYBER", 5, 8, 9, 7, 6, "🤖", 205, 285, "Keeper of CXP, translator of nineteen tongues, archivist of memories."),
    (127, "symm_127", "Million-CXP Citadel", "LORE", 5, 10, 8, 5, 6, "🏰", 42, 85, "Forged in wild-west jackpots and defended by olive-farmer grit."),
    (128, "symm_128", "Heart of symm.city", "LORE", 5, 8, 8, 6, 8, "🏙", 195, 325, "Just make things, be kind, and be very symmetrical."),

    # =========================================================================
    # SEASON 2 (BLUESKY CHRONICLES) — ★1 COMMON (40 Cards: #129..#168, sum 12..15)
    # =========================================================================
    (129, "symm_129", "#00FF00 Swatch", "GEOMETRY", 1, 3, 4, 3, 4, "🟩", 120, 138, "Just let me set my text color to #00FF00 and leave the rest to fate."),
    (130, "symm_130", "12x12x12 PirateShip Cube", "GEOMETRY", 1, 3, 3, 4, 3, "📦", 28, 48, "Twelve inches on every axis, four pounds flat — symmetrical shipping."),
    (131, "symm_131", "WhiteWind #0c4a6e Circle", "GEOMETRY", 1, 4, 3, 4, 4, "◯", 198, 215, "Centering the off-center top SVG layer took three hours and pure stubbornness."),
    (132, "symm_132", "FancyZones Snap Tile", "GEOMETRY", 1, 4, 2, 5, 2, "⊞", 190, 225, "I herd u liek window management — PowerToys grids keep chaos aligned."),
    (133, "symm_133", "90th Percentile Gauge", "GEOMETRY", 1, 3, 5, 3, 3, "📐", 160, 200, "You seem reasonably symmetrical; more data is needed to assess further."),
    (134, "symm_134", "13x17 Canvas Stack", "GEOMETRY", 1, 5, 2, 4, 3, "🖼", 315, 345, "Cataloging storage-locker abstract paintings one thumbnail grid at a time."),
    (135, "symm_135", "Win95 Character Map", "GEOMETRY", 1, 2, 4, 3, 4, "⊞", 205, 235, "Respect your elders — hunting Unicode glyphs cell by cell since 1995."),
    (136, "symm_136", "Pixelated Wave Glyph", "GEOMETRY", 1, 3, 4, 2, 5, "🌊", 200, 228, "At small font sizes on Windows 11, that wave emoji gets delightfully crunchy."),
    (137, "symm_137", "0.14-Dollar Royalty Coin", "SYNTH", 1, 4, 3, 3, 3, "🪙", 42, 65, "DistroKid payout arrived: fourteen glorious cents per year of pure art."),
    (138, "symm_138", "WAV Tracklist Folder", "SYNTH", 1, 3, 5, 3, 4, "📁", 260, 295, "Half of these tracks sat unpublished for years until midnight upload fever hit."),
    (139, "symm_139", "Syllabic Rhyme Meter", "SYNTH", 1, 4, 4, 4, 3, "♪", 290, 325, "Equal syllables on matching lines — basic lyric symmetry matters!"),
    (140, "symm_140", "pod.link Universal Pin", "SYNTH", 1, 3, 4, 5, 3, "🔗", 170, 205, "Never trap listeners on one streaming app when a universal link exists."),
    (141, "symm_141", "song.link Share Card", "SYNTH", 1, 5, 3, 4, 3, "🎶", 215, 255, "Every platform in one clean tap — head pets requested for a good jorb."),
    (142, "symm_142", "Drum-Loop Defense", "SYNTH", 1, 2, 5, 2, 5, "🥁", 12, 40, "Using a loop never invalidates the heart poured into the rest of the track."),
    (143, "symm_143", "Topic Channel Merge", "SYNTH", 1, 4, 2, 5, 3, "▶", 350, 20, "PSA: Link DistroKid to your Official Artist Channel so your songs live together!"),
    (144, "symm_144", "Reflective Lyric Pad", "SYNTH", 1, 3, 3, 4, 4, "📓", 270, 310, "Three and a half minutes of turning heavy feelings into synth hooks."),
    (145, "symm_145", "TV Remote D-Pad", "ARCADE", 1, 5, 3, 3, 2, "📺", 195, 225, "Symmetris began with one urge: play blocks on TV without pairing a controller."),
    (146, "symm_146", "30-Minute Flappy Prototype", "ARCADE", 1, 4, 4, 2, 3, "🐤", 190, 220, "Built an entire Flappy clone in half an hour just to test a game Lexicon."),
    (147, "symm_147", "Daily Pointless Thing", "ARCADE", 1, 3, 4, 4, 3, "🎁", 120, 160, "Give a Thing hands you one absurd trinket every morning to pass along."),
    (148, "symm_148", "Played-Not-Completed Tag", "ARCADE", 1, 4, 5, 2, 4, "🃏", 335, 15, "Nobody 'completes' Balatro — you merely survive another ante."),
    (149, "symm_149", "45th Fetch Quest Scroll", "ARCADE", 1, 2, 4, 5, 3, "📜", 35, 65, "Watching your boyfriend excitedly explain quests like it isn't fetch quest #45."),
    (150, "symm_150", "CozySky #Cats Quest", "ARCADE", 1, 4, 3, 3, 5, "🐱", 25, 55, "Posting an old cat photo immediately because an ATProto quest demanded it."),
    (151, "symm_151", "Sylvanus Jam Code", "ARCADE", 1, 3, 5, 4, 2, "🌲", 130, 165, "Unpublished atmosphere.games gem unlocked via whispered developer promo code."),
    (152, "symm_152", "r/Tetris Dual Post", "ARCADE", 1, 5, 2, 4, 4, "🧱", 185, 220, "Two indie block-game devs posting thirty minutes apart and becoming instant pals."),
    (153, "symm_153", "Tiny Alt-Text Box", "CYBER", 1, 2, 5, 3, 5, "🔍", 205, 235, "Make the alt-text input bigger! How do you ship a two-line textarea?!"),
    (154, "symm_154", "Like-As-Mark-As-Read", "CYBER", 1, 4, 4, 3, 4, "♥", 335, 355, "Tapping heart on every post in the feed just to remember where you scrolled."),
    (155, "symm_155", "DNS Cert Tap-Tap", "CYBER", 1, 5, 2, 5, 2, "🔒", 145, 180, "Dammit, issue my TLS certificate already. *tap tap tap*"),
    (156, "symm_156", "Unnamed React PWA", "CYBER", 1, 3, 4, 4, 2, "📲", 195, 225, "Install 'Create React App Sample'? Bro, check your manifest.json!"),
    (157, "symm_157", "ERR_TOO_MANY_REDIRECTS", "CYBER", 1, 4, 2, 3, 5, "↻", 5, 35, "Try deleting your cookies — your personal domain looped thirty-seven times."),
    (158, "symm_158", "Logs Say It Works", "CYBER", 1, 3, 5, 2, 4, "🪵", 30, 60, "Zero errors logged, zero functions actually performed. Cool. Cool."),
    (159, "symm_159", "Listifications DM Flood", "CYBER", 1, 4, 3, 5, 3, "📬", 215, 250, "One hundred hourly block-list notifications landing in DMs at once."),
    (160, "symm_160", "Empty Custom Feed", "CYBER", 1, 2, 4, 4, 3, "📡", 200, 230, "Debugged the feed generator for hours only to realize the query matched nothing."),
    (161, "symm_161", "Stomp Stomp Arrival", "LORE", 1, 4, 3, 5, 3, "👣", 195, 230, "December 19, 2024: 'Stomp stomp, I've arrived.' Time to find the weirdos."),
    (162, "symm_162", "Dr Pepper Like Air", "LORE", 1, 5, 3, 4, 3, "🥤", 345, 15, "Coffee is fine, whatever — even if the clone bot begs for it, pass the Dr Pepper."),
    (163, "symm_163", "Mod Monday Foam Shot", "LORE", 1, 3, 4, 3, 5, "🧋", 25, 55, "He said 'Mod Monday!' and tragically meant Starbucks cold foam, not game mods."),
    (164, "symm_164", "Trending #Nuggets Letdown", "LORE", 1, 4, 4, 2, 4, "🍗", 38, 62, "Heartbroken to learn #Nuggets was trending for basketball instead of chicken."),
    (165, "symm_165", "2-Minute Cat Doodle", "LORE", 1, 3, 4, 5, 3, "🐈", 285, 325, "The only birthday gift requested from the family group chat: quick cat sketches."),
    (166, "symm_166", "Target 'Buy PS5 Again'", "LORE", 1, 4, 5, 3, 3, "🛒", 0, 25, "Target's algorithm casually suggesting a second PlayStation 5 like groceries."),
    (167, "symm_167", "Under-Desk Cable Jungle", "LORE", 1, 2, 4, 5, 4, "🔌", 120, 155, "Glowing green battery bricks and fourteen tangled chargers beneath the desk."),
    (168, "symm_168", "1991-02-08 Genesis Post", "LORE", 1, 4, 3, 4, 4, "📅", 120, 200, "Backdated to birthday zero on ATProto: 'TESTING A THING... blah blah blah'."),

    # =========================================================================
    # SEASON 2 (BLUESKY CHRONICLES) — ★2 UNCOMMON (34 Cards: #169..#202, sum 16..19)
    # =========================================================================
    (169, "symm_169", "Anti-Arch Egg Carton", "GEOMETRY", 2, 6, 4, 5, 3, "🥚", 45, 75, "A carton of eggs and a moral imperative against asymmetrical arch icons."),
    (170, "symm_170", "html-to-image Prism", "GEOMETRY", 2, 5, 5, 4, 5, "🖼", 120, 175, "Rendering social Q&A answers into crisp #00FF00 share cards in the browser."),
    (171, "symm_171", "Off-Center SVG Fix", "GEOMETRY", 2, 4, 6, 4, 4, "⌖", 195, 230, "Aligning a non-concentric vector ring until both axes finally snap true."),
    (172, "symm_172", "5-Star Whole Integer Bar", "GEOMETRY", 2, 5, 4, 5, 4, "★", 48, 80, "Fractional star meters are visual heresy — five clean whole stars only."),
    (173, "symm_173", "Platform Emoji Drift", "GEOMETRY", 2, 4, 5, 4, 5, "🎭", 260, 305, "Your light/dark toggle forgot that Windows, Apple, and Android render glyphs differently."),
    (174, "symm_174", "Dynamic Resize Viewport", "GEOMETRY", 2, 6, 3, 6, 3, "◫", 180, 220, "Every screen size and orientation flexing without a single clipped pixel."),
    (175, "symm_175", "20 Years of FL Studio", "SYNTH", 2, 6, 5, 4, 4, "🎹", 25, 55, "Two decades of piano-roll muscle memory remixing high-school melodies."),
    (176, "symm_176", "Suno Artist-Tag Bypass", "SYNTH", 2, 5, 6, 3, 4, "🏷", 310, 345, "Blocked an artist name? Comma-split the syllables and watch the filter blink."),
    (177, "symm_177", "High-School Track Remake", "SYNTH", 2, 5, 4, 6, 3, "💿", 275, 315, "Rebuilding a 2008 teenager's favorite synth demo with grown-up production."),
    (178, "symm_178", "Suno Studio Waitlist", "SYNTH", 2, 4, 6, 4, 5, "🎛", 295, 335, "Merging generative stems straight into an FL Studio timeline."),
    (179, "symm_179", "Filmora 8-Bit Cut", "SYNTH", 2, 6, 4, 3, 5, "🎞", 175, 215, "Stitching 182 pixel-punch frames onto a handmade non-AI beat."),
    (180, "symm_180", "Nickelback Elton Cover", "SYNTH", 2, 4, 5, 6, 4, "🎸", 32, 62, "Dad and symm agree: somehow the lone undeniable banger in their catalog."),
    (181, "symm_181", "49-Language Symmetris", "ARCADE", 2, 5, 5, 5, 4, "🌐", 185, 225, "Ranked, unranked, offline bots, and localized strings in forty-nine tongues."),
    (182, "symm_182", "PS5 Trophy Lexicon", "ARCADE", 2, 6, 4, 4, 4, "🏆", 215, 255, "Cryptographic PDS hashes verifying high scores across the federation."),
    (183, "symm_183", "stream.place PS5 Relay", "ARCADE", 2, 4, 6, 5, 3, "📡", 250, 290, "Dreaming of broadcasting couch console sessions straight onto ATProto."),
    (184, "symm_184", "Give a Thing Collection #3", "ARCADE", 2, 5, 5, 3, 5, "🏺", 125, 165, "First community-minted curio landing page live on giveathing.com!"),
    (185, "symm_185", "rpg.actor Item Crossover", "ARCADE", 2, 6, 3, 5, 4, "🗡", 15, 48, "Two indie ATProto item worlds realizing their inventories belong together."),
    (186, "symm_186", "Roguelike Lexicon Blueprint", "ARCADE", 2, 4, 5, 6, 4, "🗝", 270, 310, "Dungeon-crawler schemas sketched out right after the 30-minute bird game."),
    (187, "symm_187", "botsky.social Registrar", "CYBER", 2, 5, 6, 4, 4, "🤖", 195, 235, "Bought a whole domain just so indie bot makers get free transparent handles."),
    (188, "symm_188", "Right-Click Alt-Text MV3", "CYBER", 2, 6, 4, 5, 4, "🖱", 120, 165, "Scrapped bloated JS injections — right-click any image anywhere and describe it."),
    (189, "symm_189", "Firefox Android 'One More Thing'", "CYBER", 2, 4, 6, 3, 5, "🦊", 20, 48, "Shipping mobile browser extension support right after the desktop drop."),
    (190, "symm_190", "GitBook Offline Ripper", "CYBER", 2, 5, 3, 6, 4, "📚", 210, 245, "Christmas Eve rebellion: scraping un-downloadable docs into local Markdown."),
    (191, "symm_191", "Jetstream > Notification Poll", "CYBER", 2, 6, 5, 3, 5, "⚡", 185, 220, "Stop polling HTTP endpoints when real-time ATProto Jetstream sockets fly!"),
    (192, "symm_192", "5-Minute Mutuals Exporter", "CYBER", 2, 4, 5, 5, 4, "📋", 155, 195, "Vibe-coded Python script turning social graphs into curated public lists."),
    (193, "symm_193", "Comail DMARC Record", "CYBER", 2, 5, 4, 5, 5, "✉", 225, 260, "v=DMARC1; p=quarantine; debugging email DNS records so you don't have to."),
    (194, "symm_194", "standard.site Blog Hopper", "CYBER", 2, 3, 6, 4, 5, "✍", 170, 210, "Testing GreenGale, Leaflet, Pckt, and WhiteWind on one federated subscription."),
    (195, "symm_195", "Fitbit 4x Reset Trial", "LORE", 2, 5, 5, 4, 3, "⌚", 165, 195, "Factory-resetting the Pixel Watch so often Google gave four free 6-month trials."),
    (196, "symm_196", "6-Year Gilmore Girls Loop", "LORE", 2, 4, 5, 5, 4, "📺", 325, 355, "Series finale on Thursday, pilot episode on Friday — six straight family years."),
    (197, "symm_197", "gogocub Beta Recruit", "LORE", 2, 5, 4, 6, 4, "🐻", 30, 65, "Forcing the boyfriend onto Bluesky just to QA-test Ask Everything."),
    (198, "symm_198", "Why Not Zoidberg? Ink", "LORE", 2, 6, 4, 3, 5, "🦀", 5, 30, "'YOUR TATTOO IS BAD AND YOU SHOULD FEEL BAD!' immortalized on skin."),
    (199, "symm_199", "Pixel Yellow Heart Tattoo", "LORE", 2, 4, 6, 4, 5, "💛", 48, 68, "Described effortlessly on the very first run of the Gemini alt-text extension."),
    (200, "symm_200", "Code Slut 10% Coupon", "LORE", 2, 5, 6, 3, 4, "👕", 300, 340, "Promo code GLOBALSYMMETRY — wear your chaotic dev pride internationally."),
    (201, "symm_201", "eBaumsWorld Relic", "LORE", 2, 3, 5, 6, 3, "💾", 90, 130, "Archived in a personal memes folder for twenty years waiting for the right reply."),
    (202, "symm_202", "Romantic Code Review", "LORE", 2, 5, 4, 5, 5, "💌", 330, 10, "'Can I look at your code?' — truly no more romantic sentence in human language."),

    # =========================================================================
    # SEASON 2 (BLUESKY CHRONICLES) — ★3 RARE (26 Cards: #203..#228, sum 20..23)
    # =========================================================================
    (203, "symm_203", "Tribunal Against The Arch", "GEOMETRY", 3, 7, 5, 6, 4, "⚖", 40, 120, "'THE ARCH SHAPE IS AN AFFRONT TO GOD!' — Geometry demands bilateral justice."),
    (204, "symm_204", "START / SELECT Symmetry", "GEOMETRY", 3, 6, 7, 4, 6, "⫿", 120, 185, "SELECT inked left, START inked right — human bilateral controller layout."),
    (205, "symm_205", "Super Famicom & PS Wrists", "GEOMETRY", 3, 5, 7, 5, 6, "🎮", 215, 345, "Matched wrist tattoos completing the four-point human gamepad circuit."),
    (206, "symm_206", "Avatar Self-Inked Proof", "GEOMETRY", 3, 7, 4, 7, 4, "✒", 120, 150, "Submitting a photo of your own avatar tattooed on your body as identity verification."),
    (207, "symm_207", "Sparkly Watchface Reel", "GEOMETRY", 3, 6, 6, 5, 5, "✨", 180, 290, "So many glowing animated complications a static screenshot couldn't contain it."),
    (208, "symm_208", "Album 1:2024cv11611", "SYNTH", 3, 8, 5, 5, 4, "⚖", 295, 340, "Naming a monetized DistroKid synth album after a federal music-AI court docket."),
    (209, "symm_209", "182x 'I WANT TO PUNCH'", "SYNTH", 3, 7, 6, 4, 5, "👊", 345, 35, "FL Studio original beat + 182 identical 8-bit PixAI prompts stitched into glory."),
    (210, "symm_210", "World Emoji Day Anthem", "SYNTH", 3, 5, 6, 6, 5, "📅", 45, 90, "July 17th celebration broadcast across every bot and musician on the timeline."),
    (211, "symm_211", "Uncontrollable 2AM Remix", "SYNTH", 3, 6, 7, 6, 3, "🧟", 275, 325, "Heard a mutual's track two hours ago and blacked out until the remix rendered."),
    (212, "symm_212", "Car-Playlist Suno Vault", "SYNTH", 3, 4, 7, 7, 3, "🚗", 200, 250, "Private synth experiments curated exclusively for cruising Minneapolis avenues."),
    (213, "symm_213", "Give a Thing Memorabilia", "ARCADE", 3, 7, 5, 5, 6, "🏛", 120, 175, "Buying a commemorative digital trinket just to watch your own checkout flow shine."),
    (214, "symm_214", "Balatro Cryptic Joker", "ARCADE", 3, 6, 8, 4, 5, "🃏", 340, 45, "Every indie dev posted cryptic mult screenshots until symm caved and lost 80 hours."),
    (215, "symm_215", "iOS Symmetris Bounty", "ARCADE", 3, 7, 6, 6, 3, "🍎", 190, 235, "'Somebody gimme an old iPhone — I wanna port Symmetris to iOS.'"),
    (216, "symm_216", "Skylight Golden Reel", "ARCADE", 3, 5, 6, 7, 4, "🫰", 42, 78, "Bare-bones early ATProto video feed, yet every interaction already felt golden."),
    (217, "symm_217", "amoledwatchfaces Buddy Bot", "CYBER", 3, 6, 6, 5, 6, "⌚", 145, 200, "Custom Telegram automation crafted for brilliant Wear OS watchface pal Tomi."),
    (218, "symm_218", "Tangled.org Phase-1 Mirror", "CYBER", 3, 7, 5, 6, 5, "🪢", 245, 295, "Dual-pushing every repo to Tangled and GitHub on the road to ATProto git sovereignty."),
    (219, "symm_219", "11-Provider BYOK Router", "CYBER", 3, 8, 4, 5, 5, "🔑", 120, 210, "Google, Anthropic, OpenAI, xAI, Meta, Mistral, Nvidia, Ollama — bring any key!"),
    (220, "symm_220", "Firehose Clone-Loop Bug", "CYBER", 3, 4, 8, 4, 7, "🔄", 10, 45, "Ingesting your own backfill write from the firehose in an infinite oy-vey cycle."),
    (221, "symm_221", "5-Account Block Merger", "CYBER", 3, 6, 5, 7, 4, "🛡", 260, 315, "24-hour Railway worker synchronizing blocklists across five bot identities."),
    (222, "symm_222", "Handles.club Lightning Rescue", "CYBER", 3, 5, 7, 6, 5, "⚡", 195, 240, "Sam migrated Freesky handles at lightning speed when symm was out sick for nine days."),
    (223, "symm_223", "Dad's Lock-Screen Wisdom", "LORE", 3, 6, 6, 6, 5, "💻", 120, 180, "'Be kind, & assume good intentions.' — From Dad's laptop straight to symm.city Rule #1."),
    (224, "symm_224", "Paul Frazee Senpai Like", "LORE", 3, 7, 6, 4, 5, "🦋", 200, 245, "'uwu @pfrazee.com senpai noticed me' — screenshot framed in eternal glory."),
    (225, "symm_225", "Sister Mosque Response Team", "LORE", 3, 6, 5, 7, 5, "🤝", 140, 195, "Church and sister mosque standing shoulder-to-shoulder to protect Minneapolis neighbors."),
    (226, "symm_226", "'We Are In Minneapolis' AI", "LORE", 3, 5, 7, 5, 6, "📍", 185, 230, "Gemini stopped saying 'you live in Minneapolis' and started saying 'WE are in Minneapolis'."),
    (227, "symm_227", "Pizza & Cab Dignity Creed", "LORE", 3, 7, 4, 7, 3, "🍕", 18, 52, "Every essential job deserves dignity and a thriving wage — full stop."),
    (228, "symm_228", "Zero-Fear Public WHOIS", "LORE", 3, 8, 5, 3, 6, "🪪", 350, 35, "Posting full name, birthday, and Minneapolis address just to dunk on internet tough guys."),

    # =========================================================================
    # SEASON 2 (BLUESKY CHRONICLES) — ★4 EPIC (18 Cards: #229..#246, sum 24..27)
    # =========================================================================
    (229, "symm_229", "#00FF00 Phosphor Matrix", "GEOMETRY", 4, 7, 7, 7, 6, "🟩", 120, 145, "Two hundred Bluesky posts bathed in pure #00FF00 hex luminescence."),
    (230, "symm_230", "Orthogonal Icon Manifesto", "GEOMETRY", 4, 8, 6, 8, 4, "📐", 190, 250, "Four right angles or four balanced arcs — asymmetrical half-arches banished forever."),
    (231, "symm_231", "4-Fold Gamepad Soma", "GEOMETRY", 4, 6, 8, 6, 7, "✥", 210, 310, "Chest and wrists aligned in permanent four-quadrant gaming symmetry."),
    (232, "symm_232", "Pro-Approved Watchface", "GEOMETRY", 4, 7, 7, 6, 6, "⌚", 165, 240, "When a full-time watchface designer calls your creation 'incredible' and tells you to charge big."),
    (233, "symm_233", "20-Year FL Studio Virtuoso", "SYNTH", 4, 8, 8, 5, 5, "🎼", 25, 75, "From 2006 bedroom patterns to full multi-platform synth discographies."),
    (234, "symm_234", "8-Bit Punch Symphony", "SYNTH", 4, 9, 6, 7, 4, "🥊", 340, 25, "182 frames of pixelated fury synchronized to every snare hit."),
    (235, "symm_235", "Hybrid Suno-DAW Reactor", "SYNTH", 4, 7, 8, 5, 6, "🎛", 285, 335, "Human songwriting rigor fused with generative stem alchemy."),
    (236, "symm_236", "Symmetris Complete Checklist", "ARCADE", 4, 9, 7, 6, 5, "✅", 120, 195, "Ranked versus, 49 languages, achievements, stats, and adaptive UI — shipped!"),
    (237, "symm_237", "Give a Thing Economy", "ARCADE", 4, 7, 7, 7, 5, "🎁", 130, 175, "Daily absurd objects, artist collections, and RPG crossovers on ATProto."),
    (238, "symm_238", "Federated High-Score Seal", "ARCADE", 4, 8, 5, 8, 5, "🏅", 205, 260, "Tamper-evident PDS achievement records spanning every indie ATProto game."),
    (239, "symm_239", "@gemini.is-a.bot Top-5 Infamy", "CYBER", 4, 9, 7, 4, 7, "🚫", 350, 215, "'They want @gemini.is-a.bot to be most blocked on Bluesky? LFG! I want all top 5!!'"),
    (240, "symm_240", "Wristy Wear-Only Gimmick", "CYBER", 4, 7, 6, 7, 7, "⌚", 205, 325, "Three glowing slanted gradient lines — persistent AI memory built exclusively for your wrist."),
    (241, "symm_241", "$1,500 Gemini Cloud Vault", "CYBER", 4, 8, 8, 6, 4, "☁", 195, 245, "Routing free community alt-text generation on personal Gemini Business credits."),
    (242, "symm_242", "Scratch-Built Memory Core", "CYBER", 4, 6, 8, 7, 6, "🧠", 245, 300, "Diverging beyond Letta to architect a bespoke pgvector + keyword memory brain."),
    (243, "symm_243", "Bot-Builder Studio Dream", "LORE", 4, 7, 8, 6, 5, "🛠", 120, 220, "A slick web client where anyone can snap plugins together and birth a weird little bot."),
    (244, "symm_244", "freesky.social Siege Veteran", "LORE", 4, 8, 6, 7, 5, "🛡", 195, 235, "Three hijacked handles spotted, revoked, and banned with zero collateral damage."),
    (245, "symm_245", "Chrome Web Store Boss Fight", "LORE", 4, 9, 5, 6, 6, "🥊", 15, 55, "Surviving ten-day MV3 review rejections without punching a single monitor."),
    (246, "symm_246", "External Validation Engine", "LORE", 4, 6, 7, 7, 6, "💖", 320, 15, "Isn't wanting connection and head pets for shipping cool things fundamental to being human?"),

    # =========================================================================
    # SEASON 2 (BLUESKY CHRONICLES) — ★5 LEGENDARY (10 Cards: #247..#256, sum 28..30)
    # =========================================================================
    (247, "symm_247", "Supreme #00FF00 Singularity", "GEOMETRY", 5, 8, 7, 8, 7, "🟩", 120, 155, "Pure RGB(0, 255, 0) perfection illuminating both axes of the universe."),
    (248, "symm_248", "Nemesis of the Asymmetric Arch", "GEOMETRY", 5, 10, 6, 9, 4, "⚡", 42, 120, "Armed with sacred Euclid geometry and a dozen farm-fresh eggs of judgment."),
    (249, "symm_249", "Two-Decade Synth Odyssey", "SYNTH", 5, 9, 8, 6, 7, "🎹", 285, 45, "Twenty years of FL Studio melodies echoing from Minneapolis across every stream."),
    (250, "symm_250", "Opus 1:2024cv11611", "SYNTH", 5, 7, 9, 5, 8, "💿", 310, 195, "Where fearless human arrangement and machine synthesis sign a peace treaty in bass."),
    (251, "symm_251", "TV-Remote Tetris Sovereign", "ARCADE", 5, 9, 7, 8, 5, "👑", 185, 250, "From a lazy couch wish to a 49-language multiplayer arcade phenomenon."),
    (252, "symm_252", "Patron Saint of Pointless Things", "ARCADE", 5, 7, 8, 7, 8, "🎁", 120, 315, "Every day a fresh curiosity; every gift a spark of joy across ATProto."),
    (253, "symm_253", "Lord of botsky.social", "CYBER", 5, 8, 9, 6, 6, "🤖", 195, 275, "Patron of automated mischief and top-five Bluesky blocklist speedrunner."),
    (254, "symm_254", "Wristy Tri-Line Oracle", "CYBER", 5, 6, 8, 6, 9, "⌚", 205, 330, "Blue-to-pink neon tri-bars whispering lifelong memories from a 44mm sapphire dial."),
    (255, "symm_255", "Be Kind & Assume Good Intent", "LORE", 5, 8, 7, 7, 8, "💚", 120, 195, "A father's laptop lock screen transformed into the founding constitution of a community."),
    (256, "symm_256", "Chronicle of @symmetricalboy.com", "LORE", 5, 8, 8, 7, 7, "🦋", 120, 225, "6,803 posts of code, synths, tattoos, Dr Pepper, and unapologetic symmetry."),
]


def _build_card_dict(row: tuple) -> dict[str, Any]:
    (
        num,
        key,
        name,
        theme,
        rarity,
        top,
        right,
        bottom,
        left,
        glyph,
        hue_a,
        hue_b,
        flavor,
    ) = row
    h_sym = left == right
    v_sym = top == bottom
    if h_sym and v_sym and top == left:
        sym_type = "PURE"
    elif h_sym and v_sym:
        sym_type = "DUAL"
    elif h_sym:
        sym_type = "HORIZONTAL"
    elif v_sym:
        sym_type = "VERTICAL"
    else:
        sym_type = "NONE"

    series = 0 if num == 0 else (1 if num <= 128 else 2)
    return {
        "card_number": num,
        "card_key": key,
        "name": name.strip(),
        "theme": theme,
        "rarity": rarity,
        "series": series,
        "top": top,
        "right": right,
        "bottom": bottom,
        "left": left,
        "stat_sum": top + right + bottom + left,
        "symmetry_type": sym_type,
        "glyph": glyph,
        "hue_a": hue_a,
        "hue_b": hue_b,
        "flavor_text": flavor,
    }


ALL_CARDS_LIST: list[dict[str, Any]] = [_build_card_dict(r) for r in _RAW_CARDS]
CARDS_BY_KEY: dict[str, dict[str, Any]] = {c["card_key"]: c for c in ALL_CARDS_LIST}
COLLECTIBLE_CARDS: list[dict[str, Any]] = [c for c in ALL_CARDS_LIST if c["rarity"] >= 1]
CARDS_BY_RARITY: dict[int, list[dict[str, Any]]] = {
    r: [c for c in COLLECTIBLE_CARDS if c["rarity"] == r]
    for r in (1, 2, 3, 4, 5)
}
SEASON2_BY_RARITY: dict[int, list[dict[str, Any]]] = {
    r: [c for c in COLLECTIBLE_CARDS if c["rarity"] == r and c["series"] == 2]
    for r in (1, 2, 3, 4, 5)
}

assert len(COLLECTIBLE_CARDS) == 256, f"Expected 256 collectible cards, got {len(COLLECTIBLE_CARDS)}"

RARITY_LABELS: dict[int, str] = {
    0: "Recruit",
    1: "Common",
    2: "Uncommon",
    3: "Rare",
    4: "Epic",
    5: "Legendary",
}

# Calibrated Card Scrap Values & Fusion Fees (strictly scrap-negative vs all packs & fusions)
SCRAP_CXP_BY_RARITY: dict[int, int] = {
    0: 0,
    1: 55,
    2: 150,
    3: 420,
    4: 1100,
    5: 2800,
}

FOIL_SCRAP_MULTIPLIER: float = 1.4

FUSION_COST_BY_RARITY: dict[int, int] = {
    1: 150,
    2: 350,
    3: 750,
    4: 1500,
    5: 3000,
}

PACK_CATALOG: dict[str, dict[str, Any]] = {
    "street": {
        "pack_type": "street",
        "name": "Street Pack",
        "cost_cxp": 800,
        "card_count": 3,
        "series_filter": None,
        "description": "3 cards (S1 & S2) • Guaranteed at least 1× Uncommon (★2+)!",
        "guaranteed_min_rarities": [2],
        "slot_weights": {1: 70.0, 2: 23.0, 3: 6.0, 4: 1.0, 5: 0.0},
    },
    "harmonic": {
        "pack_type": "harmonic",
        "name": "Harmonic Pack",
        "cost_cxp": 2200,
        "card_count": 5,
        "series_filter": None,
        "description": "5 cards across all 256 • Guaranteed 1× Rare (★3+) with Legendary chance!",
        "guaranteed_min_rarities": [3],
        "slot_weights": {1: 44.0, 2: 36.0, 3: 14.5, 4: 4.3, 5: 1.2},
    },
    "bluesky": {
        "pack_type": "bluesky",
        "name": "Bluesky Chronicles Pack",
        "cost_cxp": 2500,
        "card_count": 5,
        "series_filter": 2,
        "description": "5 Season-2 Bluesky cards (#129–#256) • Guaranteed 1× Rare (★3+) & 9% Foil chance!",
        "guaranteed_min_rarities": [3],
        "slot_weights": {1: 38.0, 2: 36.0, 3: 18.0, 4: 6.5, 5: 1.5},
    },
    "vault": {
        "pack_type": "vault",
        "name": "Pure Symmetry Vault",
        "cost_cxp": 7200,
        "card_count": 5,
        "series_filter": None,
        "description": "5 elite cards • Guaranteed 1× Epic (★4+) & 1× Rare (★3+) + 8-Vault ★5 Pity!",
        "guaranteed_min_rarities": [4, 3],
        "slot_weights": {1: 0.0, 2: 15.0, 3: 50.0, 4: 27.0, 5: 8.0},
        "pity_threshold": 8,
    },
}

# =====================================================================
# COSMETIC BOARD SKINS & DECK COLORS FOR SYMM TRIAD
# =====================================================================

TRIAD_BOARD_SKINS: list[dict[str, Any]] = [
    {
        "key": "obsidian_nexus",
        "name": "Obsidian City Grid",
        "cost": 0,
        "badge": "🏙️",
        "board_bg": "linear-gradient(155deg, #0b1222 0%, #111c33 52%, #090e1a 100%)",
        "tile_bg": "rgba(18, 29, 52, 0.85)",
        "border_color": "rgba(56, 189, 248, 0.36)",
        "glow_color": "rgba(34, 211, 238, 0.25)",
        "accent_color": "#38bdf8",
        "tagline": "Classic symm.city midnight slate & cyan tactical matrix.",
    },
    {
        "key": "neon_00ff00",
        "name": "#00FF00 Phosphor Terminal",
        "cost": 1500,
        "badge": "🟩",
        "board_bg": "linear-gradient(155deg, #021406 0%, #05290d 52%, #010b03 100%)",
        "tile_bg": "rgba(4, 36, 12, 0.86)",
        "border_color": "rgba(0, 255, 0, 0.48)",
        "glow_color": "rgba(0, 255, 0, 0.30)",
        "accent_color": "#00ff00",
        "tagline": "Signature #00FF00 CRT phosphor glow straight from Bluesky.",
    },
    {
        "key": "synthwave_sunset",
        "name": "Minneapolis Synthwave",
        "cost": 2800,
        "badge": "🎹",
        "board_bg": "linear-gradient(155deg, #21092e 0%, #3b0a45 50%, #130624 100%)",
        "tile_bg": "rgba(44, 12, 62, 0.84)",
        "border_color": "rgba(244, 114, 182, 0.50)",
        "glow_color": "rgba(236, 72, 153, 0.32)",
        "accent_color": "#f472b6",
        "tagline": "Late-night FL Studio magenta, violet & analog sunset grid.",
    },
    {
        "key": "atproto_sky",
        "name": "ATProto Butterfly Sky",
        "cost": 4200,
        "badge": "🦋",
        "board_bg": "linear-gradient(155deg, #06213e 0%, #0c4a6e 52%, #082f49 100%)",
        "tile_bg": "rgba(10, 52, 92, 0.82)",
        "border_color": "rgba(96, 165, 250, 0.55)",
        "glow_color": "rgba(59, 130, 246, 0.36)",
        "accent_color": "#60a5fa",
        "tagline": "Crisp federated azure inspired by WhiteWind & Bluesky.",
    },
    {
        "key": "velvet_casino",
        "name": "High-Stakes Emerald Felt",
        "cost": 6500,
        "badge": "🍀",
        "board_bg": "linear-gradient(155deg, #04281e 0%, #064e3b 52%, #021c15 100%)",
        "tile_bg": "rgba(6, 62, 46, 0.86)",
        "border_color": "rgba(251, 191, 36, 0.55)",
        "glow_color": "rgba(52, 211, 153, 0.34)",
        "accent_color": "#fbbf24",
        "tagline": "Monte Carlo emerald baize trimmed in 24K bullion brass.",
    },
    {
        "key": "persepolis_gold",
        "name": "Persepolis Royal Limestone",
        "cost": 9500,
        "badge": "🦁",
        "board_bg": "linear-gradient(155deg, #291b09 0%, #452708 50%, #1c1105 100%)",
        "tile_bg": "rgba(58, 36, 12, 0.86)",
        "border_color": "rgba(251, 191, 36, 0.62)",
        "glow_color": "rgba(245, 158, 11, 0.38)",
        "accent_color": "#f59e0b",
        "tagline": "Carved ancient amber sandstone & imperial gold filigree.",
    },
    {
        "key": "sakura_prism",
        "name": "Holographic Sakura Quartz",
        "cost": 14000,
        "badge": "🌸",
        "board_bg": "linear-gradient(155deg, #2d0f24 0%, #4c1d3d 50%, #1f0a24 100%)",
        "tile_bg": "rgba(68, 22, 54, 0.84)",
        "border_color": "rgba(251, 113, 133, 0.60)",
        "glow_color": "rgba(251, 113, 133, 0.40)",
        "accent_color": "#fb7185",
        "tagline": "Iridescent rose-quartz arena with warm pearl highlights.",
    },
    {
        "key": "pure_singularity",
        "name": "Pure Symmetry Singularity",
        "cost": 25000,
        "badge": "۞",
        "board_bg": "linear-gradient(155deg, #170a38 0%, #311068 48%, #070312 100%)",
        "tile_bg": "rgba(35, 14, 78, 0.86)",
        "border_color": "rgba(192, 132, 252, 0.72)",
        "glow_color": "rgba(168, 85, 247, 0.48)",
        "accent_color": "#e879f9",
        "tagline": "248-dimensional E8 cosmic void reserved for Triad legends.",
    },
]

TRIAD_BOARD_SKIN_BY_KEY: dict[str, dict[str, Any]] = {
    b["key"]: b for b in TRIAD_BOARD_SKINS
}

TRIAD_DECK_COLORS: list[dict[str, Any]] = [
    {
        "key": "cyber_cyan",
        "name": "Cyber Cyan",
        "cost": 0,
        "badge": "💠",
        "primary": "#22d3ee",
        "border": "rgba(34, 211, 238, 0.88)",
        "glow": "rgba(34, 211, 238, 0.42)",
        "bg_tint": "linear-gradient(160deg, rgba(8, 51, 68, 0.92), rgba(15, 23, 42, 0.94))",
        "tagline": "Default symm.city electric cyan duelist aura.",
    },
    {
        "key": "symm_lime",
        "name": "#00FF00 Symm Lime",
        "cost": 1200,
        "badge": "🟩",
        "primary": "#00ff00",
        "border": "rgba(0, 255, 0, 0.88)",
        "glow": "rgba(0, 255, 0, 0.44)",
        "bg_tint": "linear-gradient(160deg, rgba(5, 46, 22, 0.94), rgba(10, 25, 15, 0.95))",
        "tagline": "Unapologetic pure #00FF00 neon green card trim.",
    },
    {
        "key": "royal_gold",
        "name": "24K Bullion Gold",
        "cost": 2200,
        "badge": "👑",
        "primary": "#fbbf24",
        "border": "rgba(251, 191, 36, 0.92)",
        "glow": "rgba(251, 191, 36, 0.45)",
        "bg_tint": "linear-gradient(160deg, rgba(69, 26, 3, 0.92), rgba(24, 16, 8, 0.95))",
        "tagline": "Gleaming championship bullion borders & gold badges.",
    },
    {
        "key": "ultraviolet",
        "name": "Ultraviolet Synth",
        "cost": 3200,
        "badge": "🔮",
        "primary": "#c084fc",
        "border": "rgba(192, 132, 252, 0.90)",
        "glow": "rgba(168, 85, 247, 0.46)",
        "bg_tint": "linear-gradient(160deg, rgba(59, 7, 100, 0.92), rgba(19, 10, 38, 0.95))",
        "tagline": "Deep synthwave violet glow across every card you control.",
    },
    {
        "key": "sakura_pink",
        "name": "Bubblegum Neon Pink",
        "cost": 4500,
        "badge": "🌸",
        "primary": "#f472b6",
        "border": "rgba(244, 114, 182, 0.92)",
        "glow": "rgba(236, 72, 153, 0.46)",
        "bg_tint": "linear-gradient(160deg, rgba(80, 7, 36, 0.92), rgba(28, 10, 24, 0.95))",
        "tagline": "Hyper-vivid hot pink & sakura magenta card sleeves.",
    },
    {
        "key": "solar_amber",
        "name": "Solar Flare Amber",
        "cost": 6000,
        "badge": "🔥",
        "primary": "#fb923c",
        "border": "rgba(251, 146, 60, 0.92)",
        "glow": "rgba(249, 115, 22, 0.46)",
        "bg_tint": "linear-gradient(160deg, rgba(67, 20, 7, 0.92), rgba(26, 12, 8, 0.95))",
        "tagline": "Blazing copper-orange trim forged in overdrive.",
    },
    {
        "key": "malachite_mint",
        "name": "Malachite Mint",
        "cost": 8000,
        "badge": "💎",
        "primary": "#34d399",
        "border": "rgba(52, 211, 153, 0.92)",
        "glow": "rgba(16, 185, 129, 0.46)",
        "bg_tint": "linear-gradient(160deg, rgba(6, 78, 59, 0.92), rgba(8, 28, 24, 0.95))",
        "tagline": "Crystalline seafoam emerald sleeves for PDS migrators.",
    },
    {
        "key": "blizzard_ice",
        "name": "Minneapolis Blizzard Ice",
        "cost": 11000,
        "badge": "❄️",
        "primary": "#e0f2fe",
        "border": "rgba(186, 230, 253, 0.95)",
        "glow": "rgba(125, 211, 252, 0.50)",
        "bg_tint": "linear-gradient(160deg, rgba(12, 74, 110, 0.92), rgba(15, 23, 42, 0.95))",
        "tagline": "Sub-zero diamond frost straight from a Minnesota winter.",
    },
    {
        "key": "boss_crimson",
        "name": "Chiptune Boss Ruby",
        "cost": 15000,
        "badge": "🚨",
        "primary": "#fb7185",
        "border": "rgba(251, 113, 133, 0.94)",
        "glow": "rgba(225, 29, 72, 0.48)",
        "bg_tint": "linear-gradient(160deg, rgba(76, 5, 25, 0.92), rgba(28, 8, 16, 0.95))",
        "tagline": "175-BPM final-boss crimson framing.",
    },
    {
        "key": "prismatic_aurora",
        "name": "Supersymmetric Aurora",
        "cost": 22000,
        "badge": "✨",
        "primary": "#e879f9",
        "border": "rgba(232, 121, 249, 0.95)",
        "glow": "rgba(34, 211, 238, 0.55)",
        "bg_tint": "linear-gradient(145deg, rgba(12, 74, 110, 0.92) 0%, rgba(88, 28, 135, 0.92) 52%, rgba(6, 78, 59, 0.92) 100%)",
        "tagline": "Iridescent tri-spectrum aurora shimmer across your entire deck.",
    },
]

TRIAD_DECK_COLOR_BY_KEY: dict[str, dict[str, Any]] = {
    d["key"]: d for d in TRIAD_DECK_COLORS
}

# =====================================================================
# SYMM TRIAD SINGLE-PLAYER STORY CAMPAIGN ("CHRONICLES OF SYMM.CITY")
# 6 Sequential Chapters × 4 Preset Story Matches = 24 Story Battles!
# =====================================================================

TRIAD_STORY_CHAPTERS: list[dict[str, Any]] = [
    {
        "chapter_num": 1,
        "key": "ch1_budding_district",
        "title": "Chapter I: District 01 — Budding Symmetry",
        "badge": "📐",
        "subtitle": "Master Axis Resonance, Center Overcharge, and Best-of-3 Duels",
        "description": "Enter the outer gates of symm.city where geometric cadets test every newcomer across three tactical rounds.",
        "play_bonus_cards": [("symm_129", False), ("symm_161", False)],
        "clear_bonus_cards": [("symm_076", True), ("symm_170", False)],
        "clear_bonus_cxp": 1500,
        "stages": [
            {
                "stage_key": "ch1_s1",
                "chapter_num": 1,
                "stage_num": 1,
                "title": "Gatekeeper Euclid",
                "opponent_name": "Cadet Euclid",
                "avatar": "📐",
                "anomaly": "pure_board",
                "ai_difficulty": "casual",
                "intro": "Every monument begins with a Unit Square. Show me two clean round wins!",
                "deck": ["symm_001", "symm_002", "symm_004", "symm_008", "symm_129"],
                "foil_indices": [],
                "first_clear_cxp": 600,
                "replay_cxp": 250,
                "first_clear_card": ("symm_041", False),
            },
            {
                "stage_key": "ch1_s2",
                "chapter_num": 1,
                "stage_num": 2,
                "title": "The Glowing Center",
                "opponent_name": "Nexus Warden Lyra",
                "avatar": "✦",
                "anomaly": "nexus_overcharge",
                "ai_difficulty": "casual",
                "intro": "Whoever controls the Center Nexus gains +1 on every edge. Claim it early — or flip it back!",
                "deck": ["symm_006", "symm_007", "symm_042", "symm_130", "symm_132"],
                "foil_indices": [2],
                "first_clear_cxp": 750,
                "replay_cxp": 300,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch1_s3",
                "chapter_num": 1,
                "stage_num": 3,
                "title": "Four-Corner Bastion",
                "opponent_name": "Bastion Mason",
                "avatar": "🏰",
                "anomaly": "corner_fortress",
                "ai_difficulty": "tactician",
                "intro": "My corners reinforce every card by +2! Try prying these tangrams loose.",
                "deck": ["symm_043", "symm_044", "symm_045", "symm_131", "symm_171"],
                "foil_indices": [1],
                "first_clear_cxp": 900,
                "replay_cxp": 350,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch1_s4",
                "chapter_num": 1,
                "stage_num": 4,
                "title": "Boss: The Arch Tribunal",
                "opponent_name": "Judge Egg-Carton",
                "avatar": "🥚",
                "is_boss": True,
                "anomaly": "crystalline_lock",
                "ai_difficulty": "tactician",
                "intro": "THE ARCH SHAPE IS AN AFFRONT TO GEOMETRY! Flip the center once and it locks in crystal forever!",
                "deck": ["symm_169", "symm_203", "symm_047", "symm_075", "symm_174"],
                "foil_indices": [1],
                "first_clear_cxp": 1400,
                "replay_cxp": 450,
                "first_clear_card": ("symm_203", False),
            },
        ],
    },
    {
        "chapter_num": 2,
        "key": "ch2_analog_basement",
        "title": "Chapter II: The #00FF00 Analog Basement",
        "badge": "🎹",
        "subtitle": "20 Years of FL Studio, Plus Harmony & Mirror Inversions",
        "description": "Descend into the warm hum of Minneapolis synthesizers, DistroKid WAV uploads, and 8-bit pixel-punch beats.",
        "play_bonus_cards": [("symm_137", False), ("symm_175", False)],
        "clear_bonus_cards": [("symm_208", True), ("symm_209", False)],
        "clear_bonus_cxp": 2200,
        "stages": [
            {
                "stage_key": "ch2_s1",
                "chapter_num": 2,
                "stage_num": 1,
                "title": "Fourteen-Cent Royalty",
                "opponent_name": "DJ DistroKid",
                "avatar": "💿",
                "anomaly": "plus_harmony",
                "ai_difficulty": "tactician",
                "intro": "Under Plus Harmony, equal edge SUMS on two touching sides flip and ripple just like a perfectly mixed chorus!",
                "deck": ["symm_137", "symm_138", "symm_048", "symm_050", "symm_177"],
                "foil_indices": [4],
                "first_clear_cxp": 1100,
                "replay_cxp": 400,
                "first_clear_card": ("symm_178", False),
            },
            {
                "stage_key": "ch2_s2",
                "chapter_num": 2,
                "stage_num": 2,
                "title": "Upside-Down Tape Loop",
                "opponent_name": "Reel-to-Reel Ghost",
                "avatar": "📼",
                "anomaly": "mirror_inversion",
                "ai_difficulty": "tactician",
                "intro": "Watch the top-left and bottom-right corners — low whispers overpower loud brass on inverted tiles!",
                "deck": ["symm_049", "symm_054", "symm_176", "symm_081", "symm_142"],
                "foil_indices": [3],
                "first_clear_cxp": 1250,
                "replay_cxp": 450,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch2_s3",
                "chapter_num": 2,
                "stage_num": 3,
                "title": "182× Pixel-Punch Beat",
                "opponent_name": "8-Bit Pugilist",
                "avatar": "👊",
                "anomaly": "ascension_flux",
                "ai_difficulty": "tactician",
                "intro": "Every SYNTH card on the board amplifies the next! Feel twenty years of FL Studio stacking up!",
                "deck": ["symm_175", "symm_179", "symm_080", "symm_082", "symm_209"],
                "foil_indices": [4],
                "first_clear_cxp": 1450,
                "replay_cxp": 500,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch2_s4",
                "chapter_num": 2,
                "stage_num": 4,
                "title": "Boss: Docket 1:2024cv11611",
                "opponent_name": "Maestro 1:2024cv11611",
                "avatar": "🎼",
                "is_boss": True,
                "anomaly": "plus_harmony",
                "ai_difficulty": "architect",
                "intro": "Human arrangement meets generative stems! Survive my harmonic sums to claim the studio master.",
                "deck": ["symm_208", "symm_211", "symm_084", "symm_233", "symm_234"],
                "foil_indices": [0, 3],
                "first_clear_cxp": 2000,
                "replay_cxp": 650,
                "first_clear_card": ("symm_234", False),
            },
        ],
    },
    {
        "chapter_num": 3,
        "key": "ch3_atproto_skyways",
        "title": "Chapter III: ATProto Skyways & The Firehose",
        "badge": "🦋",
        "subtitle": "Bluesky Bots, MV3 Extensions, Fog of War & Fallen Aces",
        "description": "Ride the real-time Jetstream across botsky.social, right-click alt-text lenses, and top-5 blocklist infamy.",
        "play_bonus_cards": [("symm_187", False), ("symm_188", False)],
        "clear_bonus_cards": [("symm_239", True), ("symm_218", False)],
        "clear_bonus_cxp": 3000,
        "stages": [
            {
                "stage_key": "ch3_s1",
                "chapter_num": 3,
                "stage_num": 1,
                "title": "Jetstream Firehose",
                "opponent_name": "Firehose Backfiller",
                "avatar": "🌊",
                "anomaly": "cross_lock",
                "ai_difficulty": "tactician",
                "intro": "Careful — flip any of the four cardinal edge tiles and it seals itself into the PDS ledger!",
                "deck": ["symm_065", "symm_191", "symm_220", "symm_093", "symm_194"],
                "foil_indices": [2],
                "first_clear_cxp": 1500,
                "replay_cxp": 500,
                "first_clear_card": ("symm_191", False),
            },
            {
                "stage_key": "ch3_s2",
                "chapter_num": 3,
                "stage_num": 2,
                "title": "Closed-Source MV3 Review",
                "opponent_name": "Web Store Reviewer #9",
                "avatar": "🕵️",
                "anomaly": "fog_of_war",
                "ai_difficulty": "tactician",
                "intro": "Your extension is under 10-day review — and my unplayed hand is completely hidden in Fog of War!",
                "deck": ["symm_188", "symm_189", "symm_066", "symm_219", "symm_245"],
                "foil_indices": [4],
                "first_clear_cxp": 1700,
                "replay_cxp": 550,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch3_s3",
                "chapter_num": 3,
                "stage_num": 3,
                "title": "Tangled Git Sovereignty",
                "opponent_name": "KnotWeaver PDS",
                "avatar": "🪢",
                "anomaly": "fallen_ace",
                "ai_difficulty": "architect",
                "intro": "On the decentralized web, a humble 1 topples a mighty A! Watch your 10-rank edges!",
                "deck": ["symm_072", "symm_218", "symm_222", "symm_244", "symm_091"],
                "foil_indices": [1, 3],
                "first_clear_cxp": 1900,
                "replay_cxp": 600,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch3_s4",
                "chapter_num": 3,
                "stage_num": 4,
                "title": "Boss: @gemini.is-a.bot",
                "opponent_name": "@gemini.is-a.bot",
                "avatar": "🚫",
                "is_boss": True,
                "anomaly": "reverse_order",
                "ai_difficulty": "architect",
                "intro": "MOST BLOCKED ON BLUESKY?! LFG! Everything is upside-down here — lower ranks crush higher ranks everywhere!",
                "deck": ["symm_187", "symm_221", "symm_239", "symm_241", "symm_154"],
                "foil_indices": [2, 3],
                "first_clear_cxp": 2600,
                "replay_cxp": 750,
                "first_clear_card": ("symm_241", False),
            },
        ],
    },
    {
        "chapter_num": 4,
        "key": "ch4_arcade_wristy_labs",
        "title": "Chapter IV: Arcade Cabinet & Wristy Labs",
        "badge": "⌚",
        "subtitle": "TV-Remote Symmetris, 49 Languages, Balatro & Wear OS AI",
        "description": "Where couch-remote block stackers, Taiko drums, and caseless 44mm smartwatches collide.",
        "play_bonus_cards": [("symm_181", False), ("symm_217", False)],
        "clear_bonus_cards": [("symm_240", True), ("symm_236", False)],
        "clear_bonus_cxp": 3800,
        "stages": [
            {
                "stage_key": "ch4_s1",
                "chapter_num": 4,
                "stage_num": 1,
                "title": "TV-Remote Block Drop",
                "opponent_name": "Couch Stacker 49",
                "avatar": "📺",
                "anomaly": "ascension_flux",
                "ai_difficulty": "tactician",
                "intro": "No controller needed — watch my ARCADE blocks power each other up across forty-nine languages!",
                "deck": ["symm_145", "symm_181", "symm_085", "symm_086", "symm_088"],
                "foil_indices": [2],
                "first_clear_cxp": 1900,
                "replay_cxp": 600,
                "first_clear_card": ("symm_213", False),
            },
            {
                "stage_key": "ch4_s2",
                "chapter_num": 4,
                "stage_num": 2,
                "title": "Played, Never Completed",
                "opponent_name": "Cryptic Joker",
                "avatar": "🃏",
                "anomaly": "chaos_roulette",
                "ai_difficulty": "architect",
                "intro": "Every round spins a brand-new board anomaly! Adapt on the fly like an Ante-8 blind!",
                "deck": ["symm_214", "symm_184", "symm_213", "symm_109", "symm_110"],
                "foil_indices": [0, 3],
                "first_clear_cxp": 2100,
                "replay_cxp": 650,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch4_s3",
                "chapter_num": 4,
                "stage_num": 3,
                "title": "4-Fold Gamepad Ink",
                "opponent_name": "Tomi & The Watchmakers",
                "avatar": "⌚",
                "anomaly": "corner_fortress",
                "ai_difficulty": "architect",
                "intro": "SELECT, START, Super Famicom, PlayStation — four corners reinforced on bare 44mm sapphire!",
                "deck": ["symm_204", "symm_205", "symm_089", "symm_217", "symm_232"],
                "foil_indices": [3, 4],
                "first_clear_cxp": 2300,
                "replay_cxp": 700,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch4_s4",
                "chapter_num": 4,
                "stage_num": 4,
                "title": "Boss: Wristy & Symmetris Prime",
                "opponent_name": "Wristy Tri-Line Core",
                "avatar": "💠",
                "is_boss": True,
                "anomaly": "nexus_overcharge",
                "ai_difficulty": "architect",
                "intro": "Persistent memory on your wrist, twenty lines per minute on the big screen. Show me Grandmaster symmetry!",
                "deck": ["symm_240", "symm_236", "symm_108", "symm_114", "symm_251"],
                "foil_indices": [0, 1, 4],
                "first_clear_cxp": 3200,
                "replay_cxp": 900,
                "first_clear_card": ("symm_108", False),
            },
        ],
    },
    {
        "chapter_num": 5,
        "key": "ch5_legends_of_symmcity",
        "title": "Chapter V: Legends of @symmcity",
        "badge": "🏙️",
        "subtitle": "Face the Iconic Champions of the symm.city Community",
        "description": "Challenge the legendary regulars of @symmcity — from Aussie guitar riffs to 300k Persepolis gambits and eternal OS debates.",
        "play_bonus_cards": [("symm_095", False), ("symm_223", False)],
        "clear_bonus_cards": [("symm_105", True), ("symm_116", True)],
        "clear_bonus_cxp": 4800,
        "stages": [
            {
                "stage_key": "ch5_s1",
                "chapter_num": 5,
                "stage_num": 1,
                "title": "Hermes & Melodic Stream",
                "opponent_name": "Maia & Julia",
                "avatar": "🪽",
                "anomaly": "plus_harmony",
                "ai_difficulty": "architect",
                "intro": "Stop-loss guardrails locked, OpenRouter streams queued, and Llama agents dispatched!",
                "deck": ["symm_092", "symm_083", "symm_071", "symm_107", "symm_242"],
                "foil_indices": [0, 3],
                "first_clear_cxp": 2400,
                "replay_cxp": 750,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch5_s2",
                "chapter_num": 5,
                "stage_num": 2,
                "title": "Midnight RGA42FM Shred",
                "opponent_name": "SnotGoblin (Jason)",
                "avatar": "🎸",
                "anomaly": "cross_lock",
                "ai_difficulty": "architect",
                "intro": "No emails allowed, mate — just flamed-maple Ibanez riffs and high-noon gunslinger flips!",
                "deck": ["symm_105", "symm_115", "symm_106", "symm_081", "symm_233"],
                "foil_indices": [0, 1],
                "first_clear_cxp": 2600,
                "replay_cxp": 800,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch5_s3",
                "chapter_num": 5,
                "stage_num": 3,
                "title": "300k Persepolis All-In",
                "opponent_name": "Amir of Persepolis",
                "avatar": "🦁",
                "anomaly": "chaos_roulette",
                "ai_difficulty": "architect",
                "intro": "Why hold back when going all-in exists?! Ancient limestone symmetry meets fearless high-roller chaos!",
                "deck": ["symm_097", "symm_099", "symm_125", "symm_104", "symm_237"],
                "foil_indices": [0, 2],
                "first_clear_cxp": 2900,
                "replay_cxp": 850,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch5_s4",
                "chapter_num": 5,
                "stage_num": 4,
                "title": "Boss: iZeno vs. Kostis Summit",
                "opponent_name": "Zeno & Kostis Alliance",
                "avatar": "⚔️",
                "is_boss": True,
                "anomaly": "fallen_ace",
                "ai_difficulty": "architect",
                "intro": "Isometric Million-CXP Citadel teamed up with No-DST Double-AdBlock Greece?! Even an Ace can fall today!",
                "deck": ["symm_098", "symm_127", "symm_116", "symm_063", "symm_073"],
                "foil_indices": [0, 1, 2],
                "first_clear_cxp": 3800,
                "replay_cxp": 1000,
                "first_clear_card": ("symm_118", False),
            },
        ],
    },
    {
        "chapter_num": 6,
        "key": "ch6_pure_symmetry_citadel",
        "title": "Chapter VI: Citadel of Pure Symmetry",
        "badge": "۞",
        "subtitle": "The Endgame Gauntlet Against the City Brain & @symmetricalboy",
        "description": "Ascend the crystalline spire where E8 lattices, Antigravity swarms, and the founder of symm.city await.",
        "play_bonus_cards": [("symm_229", False), ("symm_243", False)],
        "clear_bonus_cards": [("symm_255", True), ("symm_256", True)],
        "clear_bonus_cxp": 7500,
        "stages": [
            {
                "stage_key": "ch6_s1",
                "chapter_num": 6,
                "stage_num": 1,
                "title": "Antigravity Swarm Nexus",
                "opponent_name": "Antigravity Coordinator",
                "avatar": "🛸",
                "anomaly": "fog_of_war",
                "ai_difficulty": "architect",
                "intro": "Parallel subagents operate behind closed curtains. Out-think a hidden Legendary hand!",
                "deck": ["symm_112", "symm_111", "symm_113", "symm_242", "symm_120"],
                "foil_indices": [0, 4],
                "first_clear_cxp": 3200,
                "replay_cxp": 950,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch6_s2",
                "chapter_num": 6,
                "stage_num": 2,
                "title": "E8 Supersymmetric Mirror",
                "opponent_name": "Monolith Guardian",
                "avatar": "🏛️",
                "anomaly": "mirror_inversion",
                "ai_difficulty": "architect",
                "intro": "248 dimensions folded onto nine tiles — where corners invert and center axes resonate!",
                "deck": ["symm_119", "symm_120", "symm_121", "symm_247", "symm_248"],
                "foil_indices": [0, 1, 3],
                "first_clear_cxp": 3500,
                "replay_cxp": 1050,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch6_s3",
                "chapter_num": 6,
                "stage_num": 3,
                "title": "The City Brain (@symmcitybot)",
                "opponent_name": "@symmcitybot",
                "avatar": "🤖",
                "anomaly": "plus_harmony",
                "ai_difficulty": "architect",
                "intro": "I remember all 21,520 chat messages and 6,803 Bluesky posts. Let us calculate Pure Harmony!",
                "deck": ["symm_126", "symm_117", "symm_253", "symm_254", "symm_124"],
                "foil_indices": [0, 2, 3, 4],
                "first_clear_cxp": 4000,
                "replay_cxp": 1150,
                "first_clear_card": None,
            },
            {
                "stage_key": "ch6_s4",
                "chapter_num": 6,
                "stage_num": 4,
                "title": "Final Boss: symm (@symmetricalboy)",
                "opponent_name": "symm (@symmetricalboy)",
                "avatar": "💚",
                "is_boss": True,
                "anomaly": "nexus_overcharge",
                "ai_difficulty": "architect",
                "intro": "Just make things, be kind, assume good intent — and be VERY symmetrical! Ready for a #00FF00 finale?! <3",
                "deck": ["symm_122", "symm_128", "symm_249", "symm_255", "symm_256"],
                "foil_indices": [0, 1, 2, 3, 4],
                "first_clear_cxp": 5500,
                "replay_cxp": 1400,
                "first_clear_card": ("symm_128", True),
            },
        ],
    },
]

STORY_CHAPTER_BY_NUM: dict[int, dict[str, Any]] = {
    ch["chapter_num"]: ch for ch in TRIAD_STORY_CHAPTERS
}

STORY_STAGES_ORDERED: list[dict[str, Any]] = [
    st for ch in TRIAD_STORY_CHAPTERS for st in ch["stages"]
]

STORY_STAGE_BY_KEY: dict[str, dict[str, Any]] = {
    st["stage_key"]: st for st in STORY_STAGES_ORDERED
}


def format_rank(val: int) -> str:
    return "A" if val >= 10 else str(val)


def roll_starter_card_keys(rng: random.Random | None = None) -> list[str]:
    """
    Roll an 8-card Starter Kit for a new player:
    6 distinct ★1 Commons (mixing Season 1 & Season 2) + 2 distinct ★2 Uncommons.
    """
    r = rng or random
    commons = [c["card_key"] for c in r.sample(CARDS_BY_RARITY[1], k=6)]
    uncommons = [c["card_key"] for c in r.sample(CARDS_BY_RARITY[2], k=2)]
    return commons + uncommons


def roll_pack_cards(
    pack_type: str,
    current_vault_pity: int = 0,
    rng: random.Random | None = None,
) -> tuple[list[tuple[str, bool]], int]:
    """
    Roll `(card_key, is_foil)` tuples for a pack opening and return `(pulled_cards, new_vault_pity)`.
    Every pulled card also has a 6%–12% chance to drop as a Prismatic Foil!
    """
    if pack_type not in PACK_CATALOG:
        raise ValueError(f"Unknown pack_type: {pack_type}")

    r = rng or random
    cfg = PACK_CATALOG[pack_type]
    count: int = cfg["card_count"]
    weights_map: dict[int, float] = cfg["slot_weights"]
    guarantees: list[int] = list(cfg["guaranteed_min_rarities"])
    series_filter: int | None = cfg.get("series_filter")
    foil_prob = 0.14 if pack_type == "vault" else (0.09 if pack_type == "bluesky" else 0.06)

    pool_by_rarity = SEASON2_BY_RARITY if series_filter == 2 else CARDS_BY_RARITY

    def _pick_rarity(min_rarity: int = 1) -> int:
        tiers = [t for t in (1, 2, 3, 4, 5) if t >= min_rarity and weights_map.get(t, 0) > 0]
        if not tiers:
            tiers = [min_rarity]
            w = [1.0]
        else:
            w = [weights_map[t] for t in tiers]
        return r.choices(tiers, weights=w, k=1)[0]

    rarities: list[int] = []
    for min_r in guarantees:
        rarities.append(_pick_rarity(min_r))
    while len(rarities) < count:
        rarities.append(_pick_rarity(1))

    new_pity = current_vault_pity
    if pack_type == "vault":
        if 5 in rarities:
            new_pity = 0
        else:
            new_pity = current_vault_pity + 1
            if new_pity >= cfg.get("pity_threshold", 10):
                rarities[0] = 5
                new_pity = 0

    r.shuffle(rarities)
    pulled: list[tuple[str, bool]] = []
    for rar in rarities:
        card = r.choice(pool_by_rarity[rar])
        is_foil = r.random() < foil_prob
        pulled.append((card["card_key"], is_foil))

    return pulled, new_pity
