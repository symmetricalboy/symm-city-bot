"""
Curio Gift Shop Catalog for the symm.city Telegram Mini App.

128 distinct collectible Curios across 6 price tiers (75 CXP -> 100,000 CXP),
each available in 8 distinct Color Variants (128 × 8 = 1,024 combinations).
Users can buy Curios for their own Profile Curio Cabinet or gift them directly
(with a custom gift note) to any community member, or re-gift curios from their shelf!
"""

from __future__ import annotations

from typing import Any

CURIO_COLOR_VARIANTS: list[dict[str, Any]] = [
    {
        "key": "symm_lime",
        "label": "Symm Lime",
        "badge": "🟩",
        "hex": "#00ff66",
        "secondary": "#10b981",
        "glow": "rgba(0, 255, 102, 0.42)",
        "bg_tint": "linear-gradient(145deg, rgba(6, 78, 59, 0.55), rgba(10, 24, 18, 0.85))",
    },
    {
        "key": "cyber_cyan",
        "label": "Cyber Cyan",
        "badge": "💠",
        "hex": "#22d3ee",
        "secondary": "#0284c7",
        "glow": "rgba(34, 211, 238, 0.42)",
        "bg_tint": "linear-gradient(145deg, rgba(8, 51, 68, 0.58), rgba(12, 20, 38, 0.85))",
    },
    {
        "key": "royal_gold",
        "label": "Bullion Gold",
        "badge": "👑",
        "hex": "#fbbf24",
        "secondary": "#d97706",
        "glow": "rgba(251, 191, 36, 0.44)",
        "bg_tint": "linear-gradient(145deg, rgba(120, 53, 15, 0.52), rgba(24, 16, 10, 0.85))",
    },
    {
        "key": "sakura_rose",
        "label": "Sakura Rose",
        "badge": "🌸",
        "hex": "#f472b6",
        "secondary": "#db2777",
        "glow": "rgba(244, 114, 182, 0.44)",
        "bg_tint": "linear-gradient(145deg, rgba(112, 26, 117, 0.48), rgba(28, 12, 26, 0.85))",
    },
    {
        "key": "ultraviolet",
        "label": "Ultraviolet",
        "badge": "🔮",
        "hex": "#c084fc",
        "secondary": "#7c3aed",
        "glow": "rgba(192, 132, 252, 0.45)",
        "bg_tint": "linear-gradient(145deg, rgba(76, 29, 149, 0.55), rgba(18, 12, 36, 0.85))",
    },
    {
        "key": "crimson_ruby",
        "label": "Crimson Ruby",
        "badge": "♦️",
        "hex": "#fb7185",
        "secondary": "#e11d48",
        "glow": "rgba(251, 113, 133, 0.45)",
        "bg_tint": "linear-gradient(145deg, rgba(136, 19, 55, 0.52), rgba(28, 10, 18, 0.85))",
    },
    {
        "key": "solar_amber",
        "label": "Solar Amber",
        "badge": "🔥",
        "hex": "#fb923c",
        "secondary": "#ea580c",
        "glow": "rgba(251, 146, 60, 0.44)",
        "bg_tint": "linear-gradient(145deg, rgba(124, 45, 18, 0.52), rgba(26, 14, 10, 0.85))",
    },
    {
        "key": "obsidian_pearl",
        "label": "Obsidian Pearl",
        "badge": "🤍",
        "hex": "#e2e8f0",
        "secondary": "#94a3b8",
        "glow": "rgba(226, 232, 240, 0.38)",
        "bg_tint": "linear-gradient(145deg, rgba(51, 65, 85, 0.56), rgba(15, 23, 42, 0.88))",
    },
]

# Ultra-rare unbuyable Color Variants exclusively dropped by Symm Slots reels
CURIO_SLOT_EXCLUSIVE_VARIANTS: list[dict[str, Any]] = [
    {
        "key": "glitch_prismatic",
        "label": "Glitch Prismatic (Slots Exclusive)",
        "badge": "🌈",
        "hex": "#00ffcc",
        "secondary": "#ff00a0",
        "glow": "rgba(0, 255, 204, 0.56)",
        "bg_tint": "linear-gradient(145deg, rgba(6, 78, 59, 0.62), rgba(112, 26, 117, 0.70), rgba(12, 18, 36, 0.90))",
        "slot_only": True,
    },
    {
        "key": "jackpot_777_foil",
        "label": "777 Jackpot Foil (Slots Exclusive)",
        "badge": "🎰",
        "hex": "#fde047",
        "secondary": "#ef4444",
        "glow": "rgba(250, 204, 21, 0.60)",
        "bg_tint": "linear-gradient(145deg, rgba(153, 27, 27, 0.62), rgba(146, 64, 14, 0.65), rgba(20, 10, 14, 0.90))",
        "slot_only": True,
    },
]

CURIO_ALL_COLOR_VARIANTS: list[dict[str, Any]] = [
    *CURIO_COLOR_VARIANTS,
    *CURIO_SLOT_EXCLUSIVE_VARIANTS,
]

CURIO_COLOR_BY_KEY: dict[str, dict[str, Any]] = {
    c["key"]: c for c in CURIO_ALL_COLOR_VARIANTS
}

CURIO_TIERS: dict[str, dict[str, Any]] = {
    "pocket": {"key": "pocket", "label": "Pocket Trinket", "order": 1},
    "studio": {"key": "studio", "label": "Studio Curio", "order": 2},
    "artisan": {"key": "artisan", "label": "Artisan Keepsake", "order": 3},
    "relic": {"key": "relic", "label": "Collector Relic", "order": 4},
    "monument": {"key": "monument", "label": "Grand Monument", "order": 5},
    "mythic": {"key": "mythic", "label": "Mythic Wonder", "order": 6},
}

_RAW_CURIOS: list[tuple[str, str, str, str, int, str]] = [
    # --- Tier 1: Pocket Trinkets (14 items, 75 – 250 CXP) ---
    ("paper_crane", "Origami Symmetry Crane", "🦢", "pocket", 75, "Crisp bilateral paper folds balanced to a razor point."),
    ("arcade_token", "Stamped Arcade Token", "🪙", "pocket", 90, "Warm brass token retrieved from a 1998 Minneapolis coin-op."),
    ("lucky_clover_pin", "Enamel Four-Leaf Pin", "🍀", "pocket", 110, "Rotational C4 clover lapel pin for extra reel luck."),
    ("dice_pair", "Weighted Polyhedral Pair", "🎲", "pocket", 125, "Twin translucent gaming dice with silver-inlaid pips."),
    ("floppy_disk", "3.5-Inch Synth Patch Disk", "💾", "pocket", 140, "Holds 1.44 MB of vintage FM bass presets."),
    ("guitar_pick", "Celluloid Synth Pick", "🎸", "pocket", 150, "Beveled tortoise-edge plectrum worn smooth from arpeggios."),
    ("espresso_cup", "Midnight Espresso Demitasse", "☕", "pocket", 165, "Tiny porcelain fuel vessel for 3 AM coding sprints."),
    ("keycap_artisan", "Resin Artisan Keycap", "⌨️", "pocket", 180, "Double-shot mechanical keycap suspending metallic flakes."),
    ("tangram_tile", "Polished Tangram Rhombus", "🔷", "pocket", 195, "Precision-milled acrylic tile cut at exact 45-degree angles."),
    ("cassette_charm", "Micro Cassette Charm", "📼", "pocket", 210, "Miniature chrome-bias tape loop with spinning hubs."),
    ("butterfly_clip", "ATProto Butterfly Pin", "🦋", "pocket", 220, "Federated sky-wing brooch humming on open protocols."),
    ("succulent_pot", "Geometric Desk Succulent", "🪴", "pocket", 230, "Low-poly ceramic planter housing an immortal echeveria."),
    ("compass_charm", "Draftsman Pocket Compass", "🧭", "pocket", 240, "Brass scribing compass calibrated for golden spirals."),
    ("fortune_bell", "Shrine Harmony Bell", "🔔", "pocket", 250, "Clear-ringing miniature bell that wards off bad RNG."),
    ("rubber_duck_dev", "Cyber Rubber Duck", "🦆", "pocket", 80, "Patiently listens to 3 AM bug explanations without judgment."),
    ("tamagotchi_egg", "90s Pocket Critter", "🥚", "pocket", 95, "Beeps urgently at 2 AM demanding digital snacks."),
    ("boba_keychain", "Neon Boba Keychain", "🧋", "pocket", 115, "Tiny acrylic cup with floating glossy tapioca pearls."),
    ("usb_crystal", "Glass USB-C Thumbdrive", "🔌", "pocket", 130, "Holds 64 GB of lossless synthwave bootlegs."),
    ("matchbook_retro", "Skyline Matchbook", "🔥", "pocket", 145, "Foil-stamped souvenir from a neon rooftop lounge."),
    ("fidget_bearing", "Ceramic Spin Bearing", "⚙️", "pocket", 160, "Whisper-quiet ABEC-9 gyro spinner for deep thought."),
    ("sticker_sheet", "Holo Sticker Sheet", "✨", "pocket", 175, "Die-cut iridescent vinyl decals for your laptop lid."),
    ("pocky_box_mini", "Matcha Biscuit Pack", "🍵", "pocket", 190, "Pocket-sized late-night snack pack with crisp symmetry."),
    ("polaroid_charm", "Instant Photo Charm", "📷", "pocket", 205, "Develops a tiny glowing cityscape when shaken."),
    ("yo_yo_alloy", "Anodized Alloy Yo-Yo", "🪀", "pocket", 225, "CNC-machined butterfly yo-yo balanced to 0.01 grams."),
    ("enamel_ramen_pin", "Steaming Bowl Pin", "🍜", "pocket", 235, "Hard-enamel lapel pin celebrating midnight noodles."),
    ("origami_fox", "Folded Kitsune Charm", "🦊", "pocket", 245, "Sharp geometric fox folded from metallic foil paper."),
    ("laser_pointer", "Pocket Alignment Laser", "🔦", "pocket", 260, "Projects a crisp crosshair to check picture-frame symmetry."),
    ("lucky_cat_mini", "Micro Maneki-Neko", "🐱", "pocket", 275, "Solar-powered beckoning paw waving in extra CXP."),

    # --- Tier 2: Studio Curios (28 items, 340 – 980 CXP) ---
    ("lava_lamp", " Wax-Drop Lava Lamp", "🫧", "studio", 350, "Hypnotic rising blobs in a brushed aluminum desktop rocket."),
    ("vinyl_45", "7-Inch Chiptune Single", "💿", "studio", 400, "Pressed at 45 RPM with a locked-groove square-wave outro."),
    ("neon_cactus", "Desk Neon Sign", "⚡", "studio", 450, "Hand-bent glass gas tube casting a soft late-night halo."),
    ("snow_globe", "Minneapolis Blizzard Globe", "❄️", "studio", 500, "Shake to unleash a miniature Lake Street snowstorm."),
    ("metronome_wood", "Pendulum Studio Metronome", "⏱️", "studio", 550, "Clicks faithfully from 60 BPM lo-fi up to 175 BPM boss fights."),
    ("prism_block", "Optical Dispersion Prism", "🌈", "studio", 600, "Crown-glass triangular prism splitting white light into pure spectrum."),
    ("pocket_synth", "PCB Pocket Synthesizer", "🎛️", "studio", 650, "Exposed circuit-board micro-sequencer with tactile click buttons."),
    ("bonsai_wire", "Copper-Wire Bonsai", "🌳", "studio", 700, "Hand-twisted metallic branches rooted in polished river slate."),
    ("hourglass_mag", "Ferrofluid Hourglass", "⏳", "studio", 750, "Magnetic droplets assemble into hexagonal spikes as time falls."),
    ("kaleidoscope_brass", "Mirror-Tube Kaleidoscope", "🔭", "studio", 800, "Three internal front-surface mirrors generating infinite D6 stars."),
    ("pixel_heart", "8-Bit Heart Lightbox", "💖", "studio", 840, "Stepped pixel heart diffuser glowing at full life capacity."),
    ("ramen_bowl", "Midnight Ramen Miniature", "🍜", "studio", 880, "Hand-painted ceramic bowl complete with floating narutomaki."),
    ("retro_gamepad", "Translucent Shell Controller", "🎮", "studio", 920, "See-through 90s console pad showing every trace on the PCB."),
    ("tuning_fork_set", "432Hz Resonance Fork", "🎼", "studio", 950, "Mounted acoustic resonator humming in pure harmonic sympathy."),
    ("desk_newton_cradle", "Chrome Newton Cradle", "⚪", "studio", 360, "Five mirror-steel spheres clacking in hypnotic momentum."),
    ("mini_crt_tv", "Palmtop CRT Monitor", "📺", "studio", 410, "Tiny curved phosphor screen looping retro scanlines."),
    ("plasma_coaster", "Inductive Glow Coaster", "☕", "studio", 460, "Lights up in a neon ring whenever you set down your mug."),
    ("sand_pendulum", "Harmonic Sand Pendulum", "⏳", "studio", 510, "Swings quietly to trace Lissajous curves in fine quartz sand."),
    ("cassette_walkman", "Clear-Shell Tape Player", "🎧", "studio", 560, "Exposed brass gears turning a chrome mixtape at 1.875 IPS."),
    ("desk_terrarium_orb", "Moss Marimo Sphere", "🫧", "studio", 610, "Velvety aquatic moss ball bobbing gently in distilled water."),
    ("mini_drum_machine", "16-Step Micro Beatbox", "🥁", "studio", 660, "Palm-sized analog clap and cowbell generator."),
    ("storm_glass", "FitzRoy Storm Glass", "🧪", "studio", 710, "Sealed camphor crystal ampoule that predicts incoming vibes."),
    ("pixel_clock", "Matrix LED Desk Clock", "⏰", "studio", 760, "Crisp 8x32 diffused pixel array scrolling live chat stats."),
    ("origami_lamp", "Pleated Paper Lamp", "🏮", "studio", 810, "Folded geometric shade casting warm architectural shadows."),
    ("mini_vending", "Desktop Soda Dispenser", "🥤", "studio", 860, "Dispenses icy micro-cans of neon citrus fizz."),
    ("geode_bookend", "Split Amethyst Geode", "💎", "studio", 910, "Twin crystalline halves bookending your shelf in symmetry."),
    ("theremin_mini", "Optical Pocket Theremin", "📡", "studio", 960, "Wave your hand near the antenna for eerie sci-fi vibrato."),
    ("cyber_snow_lamp", "Aurora Fiber Lamp", "🌌", "studio", 980, "Hundred optical filaments blooming with shifting northern lights."),

    # --- Tier 3: Artisan Keepsakes (24 items, 1,150 – 3,400 CXP) ---
    ("crystal_dodeca", "Quartz Dodecahedron", "💎", "artisan", 1200, "Twelve pentagonal faces polished to museum clarity."),
    ("nixie_clock", "IN-14 Nixie Tube Clock", "🕰️", "artisan", 1350, "Warm Soviet-era cold-cathode digits glowing inside glass vacuum tubes."),
    ("music_box", "Cylinder Mechanical Music Box", "🎶", "artisan", 1500, " Brass-pinned comb playing an 18-note symmetrical canon."),
    ("terrarium_geo", "Wardian Glass Icosahedron", "🌿", "artisan", 1700, "Lead-soldered 20-sided glass conservatory filled with Cushion Moss."),
    ("astrolabe_disc", "Engraved Brass Astrolabe", "🪐", "artisan", 1900, "Rotating celestial rete mapping the stars above symm.city."),
    ("ceramic_owl", "Mid-Century Geometric Owl", "🦉", "artisan", 2100, "Symmetrical stoneware night-watcher glazed with metallic luster."),
    ("tesla_sphere", "Desktop Plasma Sphere", "🔮", "artisan", 2300, "Tendrils of noble-gas lightning race toward your fingertips."),
    ("mechanical_orrery", "Clockwork Inner-Planet Orrery", "☀️", "artisan", 2500, "Interlocking brass gears orbiting in Keplerian proportion."),
    ("stained_lantern", "Tiffany Symmetry Lantern", "🏮", "artisan", 2700, "Sixty-four leaded stained-glass facets radiating stained jewel light."),
    ("samurai_origami", "Folded Titanium Kabuto", "🪖", "artisan", 2900, "Laser-scored sheet metal folded into a gleaming miniature helm."),
    ("reel_deck_mini", "Miniature Reel-to-Reel Deck", "🎙️", "artisan", 3050, "Twin metal NAB reels spinning 1/4-inch analog master tape."),
    ("jade_seal", "Carved Symmetry Chop Seal", "🧧", "artisan", 3200, "Square stone stamp engraved with a rotational palindrome crest."),
    ("kinetic_sculpture", "Double-Pendulum Rig", "🌀", "artisan", 1250, "Precision-balanced brass arms tracing chaotic infinity loops."),
    ("glass_jellyfish", "Handblown Glow Jelly", "🪼", "artisan", 1420, "Suspended borosilicate medusa with phosphorescent tentacles."),
    ("mechanical_key_pad", "CNC Brass Macro Pad", "⌨️", "artisan", 1580, "Heavy milled 3x3 tactile keypad with rotary encoder knob."),
    ("porcelain_koi", "Twin Glazed Koi Pair", "🐟", "artisan", 1760, "Yin-yang porcelain fish swimming in eternal rotational balance."),
    ("sundial_ring", "Equatorial Brass Sundial", "☀️", "artisan", 1950, "Folding astronomical pocket ring calibrated for northern latitudes."),
    ("hologram_fan", "Persistence-of-Vision Orb", "💫", "artisan", 2150, "Spinning micro-LED blades conjuring floating 3D wireframes."),
    ("crystal_chess_king", "Dichroic Chess King", "♟️", "artisan", 2350, "Faceted optical-glass sovereign piece refracting cyan and rose."),
    ("bonsai_crystal", "Amethyst Wire Tree", "🌳", "artisan", 2550, "Silver-braided canopy sparkling with raw quartz blossoms."),
    ("vintage_camera_mini", "Twin-Lens Mini Camera", "📷", "artisan", 2750, "Precision die-cast TLR miniature with working waist-level finder."),
    ("obsidian_mirror", "Polished Scrying Disc", "🪞", "artisan", 2950, "Volcanic black glass ground to a flawless optical plane."),
    ("brass_sextant", "Navigator Pocket Sextant", "🧭", "artisan", 3150, "Vernier-scale marine instrument for charting neon horizons."),
    ("porcelain_tea_set", "Symmetry Gongfu Set", "🫖", "artisan", 3400, "Matched matte-black teapot and twin handleless tasting cups."),

    # --- Tier 4: Collector Relics (20 items, 4,100 – 10,500 CXP) ---
    ("modular_rack", "Eurorack Osc Skiff", "🎹", "relic", 4200, "Patch-cable jungle pulsing with self-generating West Coast synthesis."),
    ("meteorite_cube", "Widmanstätten Meteorite Cube", "☄️", "relic", 4800, " Acid-etched nickel-iron octahedrite forged four billion years ago."),
    ("hologram_obelisk", "Dichroic Glass Obelisk", "🗼", "relic", 5400, "Shifts hues at every viewing angle using vacuum-deposited oxides."),
    ("cyber_katana", "Mini High-Frequency Tanto", "🗡️", "relic", 6000, "Display stand holding a mirror-polished geometric carbon blade."),
    ("golden_gramophone", "Horn Acoustic Gramophone", "📯", "relic", 6700, "Fluted morning-glory horn etched with floral symmetry filigree."),
    ("klein_bottle", "Borosilicate Klein Bottle", "🧪", "relic", 7400, "Zero-volume, one-sided non-orientable glass topological marvel."),
    ("arcade_cab_mini", "1/6-Scale Symm Slots Cabinet", "🎰", "relic", 8100, "Working OLED marquee & clicky micro-lever on your trophy shelf."),
    ("persepolis_griffin", "Winged Persepolis Griffin", "🦁", "relic", 8700, "Relief-carved ceremonial guardian inspired by ancient capitals."),
    ("bismuth_hopper", "Lab-Grown Bismuth Step-Crystal", "🌀", "relic", 9300, "Iridescent concentric rectangular spirals formed at 271°C."),
    ("chrono_gyroscope", "Triple-Gimbal Gyroscope", "🧭", "relic", 9800, "Spins at 12,000 RPM, defying gravity on a pinpoint pedestal."),
    ("ferrofluid_speaker", "Ferrofluid Visualizer", "🔊", "relic", 4400, "Liquid magnetic spikes dancing live to every bassline."),
    ("amber_fossil", "Prehistoric Circuit Amber", "🪨", "relic", 5000, "Golden resin slab suspending a gleaming geometric relic."),
    ("vacuum_tube_amp", "Class-A Tube Preamp", "📻", "relic", 5600, "Matched pair of glowing triodes warming up digital audio."),
    ("damascus_compass", "Damascus Rose Compass", "🧭", "relic", 6300, "Pattern-welded steel housing with sapphire jewel bearing."),
    ("tiffany_globe", "Leaded Cyber-Globe", "🌍", "relic", 7000, "Illuminated stained-glass sphere tracing fiber-optic cables."),
    ("automaton_bird", "Singing Brass Songbird", "🐦", "relic", 7700, "Opens its silver beak to trill a crisp chiptune arpeggio."),
    ("sapphire_prism", "Lab-Grown Sapphire Cube", "🔷", "relic", 8400, "Flawless corundum cube splitting laser beams into twin rays."),
    ("mini_pinball", "1/6-Scale Neon Pinball", "🕹️", "relic", 9000, "Working steel-ball desktop cabinet with glowing bumpers."),
    ("quantum_dice_set", "Tungsten Polyhedral Set", "🎲", "relic", 9600, "Ultra-dense machined metal RPG dice with laser-etched numerals."),
    ("hologram_bonsai", "Laser-Etched Crystal Tree", "🌲", "relic", 10500, "Subsurface point-cloud bonsai floating inside optical glass."),

    # --- Tier 5: Grand Monuments (16 items, 12,000 – 26,000 CXP) ---
    ("marble_torus", "Sculpted Carrara Möbius Torus", "♾️", "monument", 12000, "Continuous marble ribbon with no beginning and no end."),
    ("diamond_skull", "Faceted Crystal Cranium", "💀", "monument", 14000, " Precision-cut 144-facet rock crystal reflecting ambient neon."),
    ("grand_synthesizer", "Polyphonic Analog Flagship", "🎛️", "monument", 16000, "Walnut-cheeked 16-voice analog beast from the #00FF00 basement."),
    ("faberge_nexus", "Imperial Symmetry Egg", "🥚", "monument", 18000, "Guilloché enamel shell opening to reveal a miniature clockwork city."),
    ("levitating_monolith", "Mag-Lev Obsidian Monolith", "⬛", "monument", 20000, "Hovers silently 20mm above an electromagnetic symmetry plinth."),
    ("celestial_armillary", "Grand Sovereign Armillary", "🌐", "monument", 22000, "Seven concentric meridian rings crowning a library study."),
    ("phoenix_automaton", "Clockwork Singing Phoenix", "🦅", "monument", 23800, "Unfurls 48 articulated metal feathers on the strike of midnight."),
    ("crown_of_order", "Diadem of Crystalline Order", "👑", "monument", 25200, "Eight-spired ceremonial crown set with symmetrical cabochons."),
    ("obsidian_orrery", "Grand Eclipse Orrery", "🌑", "monument", 13000, "Blackened titanium rings modeling lunar and solar alignments."),
    ("crystal_cathedral", "Faceted Glass Spire", "🏰", "monument", 15000, "Architectural quartz miniature refracting twin rainbow halos."),
    ("cyber_harp", "Laser-Stringed Harp", "🎵", "monument", 17000, "Twelve visible light beams that chime when plucked mid-air."),
    ("platinum_astrolabe", "Sovereign Planisphere", "🪐", "monument", 19000, "Mirror-finished platinum star disc mapped to 12 constellations."),
    ("clockwork_dragon", "Articulated Mecha Dragon", "🐉", "monument", 21000, "Two hundred interlocking brass scales coiled around a quartz core."),
    ("emerald_sphinx", "Carved Malachite Sphinx", "🦁", "monument", 22800, "Banded green stone guardian watching over your curio cabinet."),
    ("magnetic_fountain", "Zero-G Ferrofluid Fountain", "⛲", "monument", 24500, "Sculpted liquid metal arches suspended by invisible coils."),
    ("imperial_scepter", "Scepter of Symmetry", "⚜️", "monument", 26000, "Dual-ended ceremonial baton balanced to the exact millimeter."),

    # --- Tier 6: Mythic Wonders (12 items, 32,000 – 100,000 CXP) ---
    ("quantum_tesseract", "4D Hypercube Projection Rig", "❖", "mythic", 32000, "Suspended inner-and-outer cube lattice casting fourth-dimensional shadows."),
    ("heart_of_symm_city", "The Pulsing City Core", "🏙️", "mythic", 44000, "Miniature living skyline of symm.city whose towers beat with chat activity."),
    ("aegis_throne", " Miniature Sovereign Throne", "🪑", "mythic", 56000, "High-backed geometric throne reserved for legendary benefactors."),
    ("eternal_lotus", "Zero-Point Diamond Lotus", "🪷", "mythic", 68000, "Sixteen floating crystal petals rotating perpetually without friction."),
    ("e8_polytope_orb", "248-Dimensional Gosset Orb", "۞", "mythic", 82000, "Laser-etched crystal sphere encoding all 240 roots of the E8 Lie lattice."),
    ("omega_singularity", "The Pure Symmetry Singularity", "✨", "mythic", 92000, "Ultimate status trophy of symm.city — invariant under every transformation in the universe."),
    ("dyson_miniature", "Pocket Dyson Swarm", "☀️", "mythic", 38000, "Micro-star orbited by sixty-four gleaming solar collector rings."),
    ("timekeeper_heart", "Chrono-Lattice Engine", "⏱️", "mythic", 50000, "Tourbillon mechanism ticking backward and forward simultaneously."),
    ("celestial_monolith", "Starlight Spire Shard", "🗼", "mythic", 62000, "Humming prism fragment fallen from the edge of the ATProto cosmos."),
    ("prism_leviathan", "Holo-Crystal Leviathan", "🐋", "mythic", 75000, "Translucent sky-whale drifting serenely inside a gravity bell jar."),
    ("mirror_multiverse", "Infinite Kaleidoscope Core", "🪞", "mythic", 88000, "Peer inside to glimpse a million parallel symm.city skylines."),
    ("genesis_polyhedron", "The Primordial 600-Cell", "💠", "mythic", 100000, "Four-dimensional regular polychoron radiating pure architectural perfection."),
]

assert len(_RAW_CURIOS) == 128, f"Expected 128 curios, got {len(_RAW_CURIOS)}"
assert len({c[0] for c in _RAW_CURIOS}) == 128, "Duplicate curio key detected!"

CURIOS_CATALOG: list[dict[str, Any]] = [
    {
        "shape_id": idx,
        "number": idx + 1,
        "key": key,
        "name": name.strip(),
        "icon": icon,
        "tier": tier,
        "tier_label": CURIO_TIERS[tier]["label"],
        "tier_order": CURIO_TIERS[tier]["order"],
        "price_cxp": price,
        "description": desc.strip(),
    }
    for idx, (key, name, icon, tier, price, desc) in enumerate(_RAW_CURIOS)
]

CURIO_BY_KEY: dict[str, dict[str, Any]] = {c["key"]: c for c in CURIOS_CATALOG}
