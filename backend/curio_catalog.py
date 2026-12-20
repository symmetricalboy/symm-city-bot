"""
Curio Gift Shop Catalog for the symm.city Telegram Mini App.

64 distinct collectible Curios across 6 price tiers (75 CXP -> 250,000 CXP),
each available in 8 distinct Color Variants (64 × 8 = 512 combinations).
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

CURIO_COLOR_BY_KEY: dict[str, dict[str, Any]] = {
    c["key"]: c for c in CURIO_COLOR_VARIANTS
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

    # --- Tier 2: Studio Curios (14 items, 350 – 950 CXP) ---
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

    # --- Tier 3: Artisan Keepsakes (12 items, 1,200 – 3,200 CXP) ---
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

    # --- Tier 4: Collector Relics (10 items, 4,200 – 9,800 CXP) ---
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

    # --- Tier 5: Grand Monuments (8 items, 12,500 – 38,000 CXP) ---
    ("marble_torus", "Sculpted Carrara Möbius Torus", "♾️", "monument", 12500, "Continuous marble ribbon with no beginning and no end."),
    ("diamond_skull", "Faceted Crystal Cranium", "💀", "monument", 15500, " Precision-cut 144-facet rock crystal reflecting ambient neon."),
    ("grand_synthesizer", "Polyphonic Analog Flagship", "🎛️", "monument", 19000, "Walnut-cheeked 16-voice analog beast from the #00FF00 basement."),
    ("faberge_nexus", "Imperial Symmetry Egg", "🥚", "monument", 22500, "Guilloché enamel shell opening to reveal a miniature clockwork city."),
    ("levitating_monolith", "Mag-Lev Obsidian Monolith", "⬛", "monument", 26000, "Hovers silently 20mm above an electromagnetic symmetry plinth."),
    ("celestial_armillary", "Grand Sovereign Armillary", "🌐", "monument", 30000, "Seven concentric meridian rings crowning a library study."),
    ("phoenix_automaton", "Clockwork Singing Phoenix", "🦅", "monument", 34000, "Unfurls 48 articulated metal feathers on the strike of midnight."),
    ("crown_of_order", "Diadem of Crystalline Order", "👑", "monument", 38000, "Eight-spired ceremonial crown set with symmetrical cabochons."),

    # --- Tier 6: Mythic Wonders (6 items, 55,000 – 250,000 CXP) ---
    ("quantum_tesseract", "4D Hypercube Projection Rig", "❖", "mythic", 55000, "Suspended inner-and-outer cube lattice casting fourth-dimensional shadows."),
    ("heart_of_symm_city", "The Pulsing City Core", "🏙️", "mythic", 80000, "Miniature living skyline of symm.city whose towers beat with chat activity."),
    ("aegis_throne", " Miniature Sovereign Throne", "🪑", "mythic", 110000, "High-backed geometric throne reserved for legendary benefactors."),
    ("eternal_lotus", "Zero-Point Diamond Lotus", "🪷", "mythic", 150000, "Sixteen floating crystal petals rotating perpetually without friction."),
    ("e8_polytope_orb", "248-Dimensional Gosset Orb", "۞", "mythic", 200000, "Laser-etched crystal sphere encoding all 240 roots of the E8 Lie lattice."),
    ("omega_singularity", "The Pure Symmetry Singularity", "✨", "mythic", 250000, "Ultimate status trophy of symm.city — invariant under every transformation in the universe."),
]

assert len(_RAW_CURIOS) == 64, f"Expected 64 curios, got {len(_RAW_CURIOS)}"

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
