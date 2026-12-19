"""
Season 1 Card Catalog & Pack Definitions for Symm Triad (128 Collectible Cards + City Recruit Floor Card).

Themes:
  - GEOMETRY : Sacred symmetry, fractals, tessellations, crystalline forms
  - SYNTH    : Synthesizers, chiptune chips, modular audio, guitars & rhythm gear
  - ARCADE   : Symmetris blocks, retro CRT shaders, multiplayer arcade relics
  - CYBER    : Wear OS smartwatches, AI agents, AT Protocol / Bluesky, cloud infra
  - LORE     : Iconic symm.city community jokes, monuments, rivalries & stories

Rarity Stat Budgets (Top + Right + Bottom + Left, edges 1..10 where 10 == 'A'):
  - ★0 Recruit   : sum = 10  (emergency free replacement if collection drops < 5)
  - ★1 Common    : sum = 12..15 (edges 1..5)  — 40 cards (#001..#040)
  - ★2 Uncommon  : sum = 16..19 (edges 2..6)  — 34 cards (#041..#074)
  - ★3 Rare      : sum = 20..23 (edges 3..8)  — 26 cards (#075..#100)
  - ★4 Epic      : sum = 24..27 (edges 4..9)  — 18 cards (#101..#118)
  - ★5 Legendary : sum = 28..30 (edges 4..10) — 10 cards (#119..#128)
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
    # ★1 COMMON — "BUDDING SYMMETRY" (40 Cards: #001..#040, stat sum 12..15)
    # =========================================================================
    (1, "symm_001", "Unit Square", "GEOMETRY", 1, 3, 3, 3, 3, "□", 195, 220, "Four equal sides, four equal corners — every monument starts here."),
    (2, "symm_002", "Mirror Line", "GEOMETRY", 1, 4, 2, 4, 2, "║", 185, 215, "Fold reality down the middle and check if both halves rhyme."),
    (3, "symm_003", "Horizon Axis", "GEOMETRY", 1, 2, 4, 2, 4, "═", 200, 240, "Flat as a calm lake at dawn across the twin cities."),
    (4, "symm_004", "Isosceles Shard", "GEOMETRY", 1, 5, 3, 2, 3, "△", 175, 210, "Two matching flanks converged on a single sharp idea."),
    (5, "symm_005", "Inverted Wedge", "GEOMETRY", 1, 2, 3, 5, 3, "▽", 165, 205, "Balances delicately on one stubborn point."),
    (6, "symm_006", "Left-Hand Prism", "GEOMETRY", 1, 3, 2, 4, 5, "◁", 210, 255, "Refracts incoming light cleanly toward the western wall."),
    (7, "symm_007", "Right-Hand Prism", "GEOMETRY", 1, 3, 5, 4, 2, "▷", 220, 265, "The chiral twin that bends every beam back eastward."),
    (8, "symm_008", "Paper Tangram", "GEOMETRY", 1, 4, 4, 3, 3, "◈", 190, 230, "Seven simple cuts rearranged into infinite silhouettes."),
    (9, "symm_009", " Sine Wavelet", "SYNTH", 1, 3, 4, 3, 4, "∿", 280, 320, "Zero harmonics, pure fundamental hum at 440 Hz."),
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
    (22, "symm_022", "Quarter Slot", "ARCADE", 1, 4, 3, 5, 2, "🪙", 35, 55, " glowing red reject button warm from Friday night crowds."),
    (23, "symm_023", "Scanline Glow", "ARCADE", 1, 3, 4, 3, 5, "▤", 205, 245, "240p phosphor stripes humming in a dark basement."),
    (24, "symm_024", "1-Up Chime", "ARCADE", 1, 5, 3, 3, 3, "★", 140, 175, "Six ascending arpeggio notes of instant relief."),
    (25, "symm_025", "Silicone Watch Strap", "CYBER", 1, 3, 4, 4, 3, "⌚", 215, 245, "20mm quick-release pins ready for a fresh watchface."),
    (26, "symm_026", "Ambient AOD Pixel", "CYBER", 1, 2, 4, 3, 4, "·", 190, 225, "Sipping microamps at 1 Hz through the night."),
    (27, "symm_027", "Localhost Port 3000", "CYBER", 1, 4, 3, 4, 4, "⌂", 155, 195, "Works on my machine and soon on yours too."),
    (28, "symm_028", "JSON Lexicon Stub", "CYBER", 1, 3, 5, 4, 3, "{}", 205, 235, "Strictly typed schema awaiting federation."),
    (29, "symm_029", "USB-C Braided Cord", "CYBER", 1, 5, 2, 5, 3, "⚯", 230, 260, "Reversible plug — bilateral symmetry you can feel in the dark."),
    (30, "symm_030", " Cron Heartbeat", "CYBER", 1, 3, 3, 5, 3, "♥", 340, 15, "Wakes every sixty seconds, checks the queue, goes back to sleep."),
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
    # ★2 UNCOMMON — "BILATERAL BALANCE" (34 Cards: #041..#074, stat sum 16..19)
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
    (68, "symm_068", "10% Shield Deflect", "LORE", 2, 6, 3, 5, 5, "🔰", 145, 180, "Shield detected! Thief walked away empty-handed."),
    (69, "symm_069", "No-DST Hellenic Clock", "LORE", 2, 6, 4, 6, 3, "🏛", 205, 240, "Refuses to shift an hour backward or forward ever again."),
    (70, "symm_070", "POCO Value Champion", "LORE", 2, 4, 6, 5, 3, "📱", 45, 65, "Beating inflation while shipping terminal-coded mini-games."),
    (71, "symm_071", "Stop-Loss Guardrail", "LORE", 2, 3, 5, 6, 4, "📉", 155, 195, "Disciplined risk management beats casino roulette."),
    (72, "symm_072", "Tangled Git Knot", "LORE", 2, 5, 4, 4, 5, "🪢", 260, 300, "Every commit mirrored cleanly across decentralized remotes."),
    (73, "symm_073", "Isometric Camera Rig", "LORE", 2, 5, 6, 3, 5, "📐", 185, 230, "Orthographic 30-degree perfection — the superior game angle."),
    (74, "symm_074", "Split-Pair Orange", "LORE", 2, 4, 5, 4, 5, "🍊", 25, 50, "Sitting on columns 1 and 3 and finally paying 50% pair odds."),

    # =========================================================================
    # ★3 RARE — "ROTATIONAL HARMONY" (26 Cards: #075..#100, stat sum 20..23)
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
    (84, "symm_084", "Sub-Bass 808 Earthquake", "SYNTH", 3, 4, 7, 8, 3, "🔊", 0, 40, "rattles every window from Uptown to St. Paul."),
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
    (99, "symm_099", "300k All-In YOLO", "LORE", 3, 8, 3, 8, 2, "🎰", 335, 25, "Why bet fifty when `/gamble all` exists?"),
    (100, "symm_100", "Minneapolis Snow Sanctuary", "LORE", 3, 5, 6, 7, 5, "❄", 195, 230, "Why leave the house when the synths, servers, and co-op games are inside?"),

    # =========================================================================
    # ★4 EPIC — "CRYSTALLINE ORDER" (18 Cards: #101..#118, stat sum 24..27)
    # =========================================================================
    (101, "symm_101", "Tesseract Hypercube", "GEOMETRY", 4, 7, 7, 6, 7, "❖", 205, 275, "Twenty-four square faces casting a three-dimensional shadow."),
    (102, "symm_102", "Crystalline Quasicrystal", "GEOMETRY", 4, 8, 6, 8, 4, "✧", 180, 250, "Fivefold diffraction rings once thought impossible by physics."),
    (103, "symm_103", "Supersymmetric Mirror", "GEOMETRY", 4, 6, 8, 5, 8, "🪞", 265, 325, "Every boson paired with its exact fermionic reflection."),
    (104, "symm_104", "Dodecahedron Vault", "GEOMETRY", 4, 9, 6, 6, 5, "⬢", 45, 95, "Twelve pentagonal seals guarding the center nexus."),
    (105, "symm_105", "Ibanez RGA42FM Flame", "SYNTH", 4, 8, 9, 4, 5, "🎸", 15, 50, "Flamed maple top ripping Australian midnight riffs."),
    (106, "symm_106", "Cyberpunk Soundtrack Master", "SYNTH", 4, 7, 8, 6, 6, "💿", 290, 345, "Layered arpeggiators, neon rain pads, and mastering glue."),
    (107, "symm_107", "Harmonic Matrix Mixer", "SYNTH", 4, 8, 6, 7, 6, "🎚", 250, 310, "Every input routed simultaneously to every output in phase."),
    (108, "symm_108", "Symmetris Grandmaster", "ARCADE", 4, 9, 7, 6, 5, "👑", 190, 240, " Twenty lines per minute under maximum gravity."),
    (109, "symm_109", "Quad-Line Symm Clear", "ARCADE", 4, 9, 5, 9, 3, "⚡", 50, 85, "One long cyan bar erasing four rows in a blinding flash."),
    (110, "symm_110", "Arcade Cabinet Marquee", "ARCADE", 4, 7, 7, 8, 4, "🕹", 315, 355, "Backlit acrylic glowing at the end of the tournament row."),
    (111, "symm_111", "Nano Banana 3 Prism", "CYBER", 4, 8, 7, 5, 7, "🍌", 48, 82, "Conjures crisp multi-turn dreamscapes on command — until toggled off."),
    (112, "symm_112", "Antigravity Swarm Core", "CYBER", 4, 7, 8, 7, 5, "🛸", 215, 280, "Parallel subagents refactoring reality while you sip coffee."),
    (113, "symm_113", "Railway Production Cluster", "CYBER", 4, 6, 8, 8, 4, "🚄", 260, 305, "Zero-downtime rolling deploys from `/backend` and `/mini-app`."),
    (114, "symm_114", "WFF Watchface Architect", "CYBER", 4, 7, 6, 7, 6, "⌚", 170, 230, "Declarative XML watchfaces tuned to the last kilobyte."),
    (115, "symm_115", "Wild West Gunslinger", "LORE", 4, 9, 8, 3, 6, "🤠", 25, 60, "High-noon CXP showdowns when the saloon doors swing open."),
    (116, "symm_116", "Top-3 Podium Crown", "LORE", 4, 8, 6, 6, 6, "🥇", 42, 68, "Rendered in dark-mode PNG glory atop the `/leaderboard`."),
    (117, "symm_117", "100-Message Floating Mind", "LORE", 4, 6, 7, 6, 7, "🔮", 230, 290, "Remembers every running joke without blowing the token budget."),
    (118, "symm_118", "Rule #5: Very Symmetrical", "LORE", 4, 7, 7, 7, 6, "⚖", 185, 255, "Regular symmetry was merely the warm-up."),

    # =========================================================================
    # ★5 LEGENDARY — "PURE SYMMETRY" (10 Cards: #119..#128, stat sum 28..30)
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

    return {
        "card_number": num,
        "card_key": key,
        "name": name.strip(),
        "theme": theme,
        "rarity": rarity,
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

assert len(COLLECTIBLE_CARDS) == 128, f"Expected 128 collectible cards, got {len(COLLECTIBLE_CARDS)}"

RARITY_LABELS: dict[int, str] = {
    0: "Recruit",
    1: "Common",
    2: "Uncommon",
    3: "Rare",
    4: "Epic",
    5: "Legendary",
}

SCRAP_CXP_BY_RARITY: dict[int, int] = {
    0: 0,
    1: 45,
    2: 140,
    3: 420,
    4: 1100,
    5: 2800,
}

PACK_CATALOG: dict[str, dict[str, Any]] = {
    "street": {
        "pack_type": "street",
        "name": "Street Pack",
        "cost_cxp": 500,
        "card_count": 3,
        "description": "3 cards • Guaranteed at least 1× Uncommon (★2+)!",
        "guaranteed_min_rarities": [2],
        "slot_weights": {1: 70.0, 2: 23.0, 3: 6.0, 4: 1.0, 5: 0.0},
    },
    "harmonic": {
        "pack_type": "harmonic",
        "name": "Harmonic Pack",
        "cost_cxp": 2000,
        "card_count": 5,
        "description": "5 cards • Guaranteed at least 1× Rare (★3+) with Legendary chance!",
        "guaranteed_min_rarities": [3],
        "slot_weights": {1: 42.0, 2: 36.0, 3: 16.0, 4: 5.0, 5: 1.0},
    },
    "vault": {
        "pack_type": "vault",
        "name": "Pure Symmetry Vault",
        "cost_cxp": 7500,
        "card_count": 5,
        "description": "5 cards • Guaranteed 1× Epic (★4+) & 1× Rare (★3+) + 12-Vault ★5 Pity!",
        "guaranteed_min_rarities": [4, 3],
        "slot_weights": {1: 0.0, 2: 20.0, 3: 52.0, 4: 23.0, 5: 5.0},
        "pity_threshold": 12,
    },
}


def format_rank(val: int) -> str:
    return "A" if val >= 10 else str(val)


def roll_starter_card_keys(rng: random.Random | None = None) -> list[str]:
    """
    Roll an 8-card Starter Kit for a new player:
    6 distinct ★1 Commons (covering north/south/east/west & symmetric traits) + 2 distinct ★2 Uncommons.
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
    Every pulled card also has a 6% chance (12% in Vault) to drop as a Prismatic Foil!
    """
    if pack_type not in PACK_CATALOG:
        raise ValueError(f"Unknown pack_type: {pack_type}")

    r = rng or random
    cfg = PACK_CATALOG[pack_type]
    count: int = cfg["card_count"]
    weights_map: dict[int, float] = cfg["slot_weights"]
    guarantees: list[int] = list(cfg["guaranteed_min_rarities"])
    foil_prob = 0.12 if pack_type == "vault" else 0.06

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
            if new_pity >= cfg.get("pity_threshold", 12):
                rarities[0] = 5
                new_pity = 0

    r.shuffle(rarities)
    pulled: list[tuple[str, bool]] = []
    for rar in rarities:
        card = r.choice(CARDS_BY_RARITY[rar])
        is_foil = r.random() < foil_prob
        pulled.append((card["card_key"], is_foil))

    return pulled, new_pity
