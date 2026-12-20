"""
Catalog of 128 unique, witty, humorous Citizen Titles for symm.city.

Every title label is strictly <= 16 characters (and plain text without emoji)
so it can be assigned both on Citizen Profiles AND as a Telegram Group Member
Tag via `setChatMemberTag`!
"""

from __future__ import annotations

from typing import Any

# Tuple format: (key, label_max_16_chars, tier, cost_cxp, tagline)
_RAW_TITLES: list[tuple[str, str, str, int, str]] = [
    # =====================================================================
    # STARTER TITLES (0 CXP — 8 Free Titles)
    # =====================================================================
    ("local_weirdo", "Local Weirdo", "starter", 0, "Proudly keeping the chat strange since day one."),
    ("certified_lurker", "Certified Lurker", "starter", 0, "Reads 400 messages, replies with one thumbs up."),
    ("vibe_inspector", "Vibe Inspector", "starter", 0, "Checking the room's symmetry levels."),
    ("fresh_citizen", "Fresh Citizen", "starter", 0, "Just stepped off the neon monorail."),
    ("keyboard_goblin", "Keyboard Goblin", "starter", 0, "Typing at 140 WPM in a dark room."),
    ("chaos_intern", "Chaos Intern", "starter", 0, "Unpaid, unsupervised, unstoppable."),
    ("just_vibing", "Just Vibing", "starter", 0, "Zero stress, maximum wavelength."),
    ("polite_menace", "Polite Menace", "starter", 0, "Says 'please' right before stealing your CXP."),

    # =====================================================================
    # COMMON TITLES (250–600 CXP — 32 Titles)
    # =====================================================================
    ("snack_architect", "Snack Architect", "common", 250, "Engineers midnight snacks with structural integrity."),
    ("typo_enthusiast", "Typo Enthusiast", "common", 250, "Sends '*teh' corrections three seconds too late."),
    ("wifi_whisperer", "WiFi Whisperer", "common", 250, "Fixes routers by staring at them menacingly."),
    ("nap_champion", "Nap Champion", "common", 250, "Undefeated in the afternoon horizontal league."),
    ("meme_sommelier", "Meme Sommelier", "common", 300, "Pairs vintage reactions with crisp banter."),
    ("mildly_cursed", "Mildly Cursed", "common", 300, "USB plugs take three tries every single time."),
    ("caffeine_unit", "Caffeine Unit", "common", 300, "Runs on 80% espresso and 20% optimism."),
    ("pocket_philosoph", "Pocket Thinker", "common", 300, "Has shower thoughts at 2 PM on a Tuesday."),
    ("side_quest_pro", "Side Quest Pro", "common", 350, "Ignores the main plot to collect 64 curios."),
    ("chat_gremlin", "Chat Gremlin", "common", 350, "Emerges whenever the group goes quiet."),
    ("pixel_hoarder", "Pixel Hoarder", "common", 350, "Never deletes a screenshot from 2019."),
    ("neon_tourist", "Neon Tourist", "common", 350, "Here for the glowing skylines and free spins."),
    ("button_masher", "Button Masher", "common", 400, "Leaves dents in the Big Dumb Button."),
    ("certified_goof", "Certified Goof", "common", 400, "Licensed to commit harmless shenanigans."),
    ("lore_sponge", "Lore Sponge", "common", 400, "Remembers an inside joke from six months ago."),
    ("reply_guy_jr", "Reply Guy Jr.", "common", 400, "Always has one more follow-up thought."),
    ("sleepy_cyborg", "Sleepy Cyborg", "common", 450, "Running on 4% battery and low-power mode."),
    ("toast_engineer", "Toast Engineer", "common", 450, "Optimizes crunchiness to the millisecond."),
    ("tab_collector", "Tab Collector", "common", 450, "Has 147 browser tabs open and needs all of them."),
    ("hot_take_chef", "Hot Take Chef", "common", 450, "Serving spicy opinions fresh off the griddle."),
    ("couch_tactician", "Couch Tactician", "common", 500, "Backseat-drives every Symm Triad match."),
    ("glitter_bandit", "Glitter Bandit", "common", 500, "Leaves neon confetti in everyone's pockets."),
    ("vibe_mechanic", "Vibe Mechanic", "common", 500, "Tightens loose energy with a glowing wrench."),
    ("curio_browser", "Curio Browser", "common", 500, "Window-shops the 250K CXP shelf daily."),
    ("pun_smuggler", "Pun Smuggler", "common", 550, "Imports dad jokes across state lines."),
    ("midnight_owl", "Midnight Owl", "common", 550, "Peak productivity starts at 1:45 AM."),
    ("duck_debugger", "Duck Debugger", "common", 550, "Explains life problems to a rubber duck."),
    ("emoji_diplomat", "Emoji Diplomat", "common", 550, "Communicates complex emotions via reactions."),
    ("snack_goblin", "Snack Goblin", "common", 600, "Audibly crunches chips on voice notes."),
    ("chill_automaton", "Chill Automaton", "common", 600, "Beep boop, have a lovely afternoon."),
    ("drama_allergic", "Drama Allergic", "common", 600, "Here strictly for good times and big numbers."),
    ("lucky_duckling", "Lucky Duckling", "common", 600, "Somehow wins with a 1-star card."),

    # =====================================================================
    # RARE TITLES (1,000–2,500 CXP — 36 Titles)
    # =====================================================================
    ("symmetry_nerd", "Symmetry Nerd", "rare", 1000, "Measures margins with a laser level."),
    ("chaos_conductor", "Chaos Conductor", "rare", 1000, "Directs the group chat like a jazz orchestra."),
    ("heist_suspect", "Heist Suspect", "rare", 1000, "Definitely didn't just eye your CXP vault."),
    ("trap_enthusiast", "Trap Enthusiast", "rare", 1000, "Sleeps peacefully behind three Uno-Reverse traps."),
    ("quiz_menace", "Quiz Menace", "rare", 1100, "Answers trivia before the question finishes loading."),
    ("slot_whisperer", "Slot Whisperer", "rare", 1100, "Claims to hear the 777s coming."),
    ("card_shark", "Card Shark", "rare", 1100, "Smiles innocently before flipping your whole board."),
    ("bluesky_drifter", "Bluesky Drifter", "rare", 1200, "Rides the ATProto firehose with no helmet."),
    ("synth_wizard", "Synth Wizard", "rare", 1200, "Turns patch cables into pure dopamine."),
    ("wrist_gadgeteer", "Wrist Gadgeteer", "rare", 1200, "Knows the exact time in 14 timezones."),
    ("bot_bestie", "Bot Bestie", "rare", 1300, "Chats with @symmcitybot like an old roommate."),
    ("pasta_alchemist", "Pasta Alchemist", "rare", 1300, "Turns flour and vibes into culinary gold."),
    ("overclocked", "Overclocked", "rare", 1300, "Needs liquid cooling just to read chat."),
    ("neon_rascal", "Neon Rascal", "rare", 1400, "Up to glowing, symmetrical no-good."),
    ("plot_twist", "Plot Twist", "rare", 1400, "Nobody saw that move coming."),
    ("pocket_tycoon", "Pocket Tycoon", "rare", 1400, "Treats CXP charts like Wall Street."),
    ("glaze_connoiss", "Glaze Collector", "rare", 1500, "Matches curio colorways to their mood."),
    ("tangent_master", "Tangent Master", "rare", 1500, "Started talking about lunch, ended on quantum physics."),
    ("certified_yapper", "Certified Yapper", "rare", 1500, "Single-handedly keeps the 1-min CXP timer hot."),
    ("unhinged_genius", "Unhinged Genius", "rare", 1600, "Plans that look terrible until they somehow work."),
    ("karma_magnet", "Karma Magnet", "rare", 1600, "Every message collects a bouquet of reactions."),
    ("clicker_maniac", "Clicker Maniac", "rare", 1700, "Replaced three mice this quarter."),
    ("vault_gremlin", "Vault Gremlin", "rare", 1700, "Guards their piggy bank with a tiny flashlight."),
    ("cyber_cowboy", "Cyber Cowboy", "rare", 1800, "Howdy, partner. Nice symmetrical skyline."),
    ("glitch_witch", "Glitch Witch", "rare", 1800, "Casts spells in hexadecimal."),
    ("pixel_paladin", "Pixel Paladin", "rare", 1900, "Sworn defender of clean UI and crisp edges."),
    ("certified_silly", "Certified Silly", "rare", 1900, "Doctorate in advanced goofball studies."),
    ("chaos_sommelier", "Chaos Sommelier", "rare", 2000, "Notes of anarchy with a smooth comedy finish."),
    ("time_traveler", "Time Traveler", "rare", 2000, "Already read tomorrow's group chat."),
    ("stealth_potato", "Stealth Potato", "rare", 2100, "Blends seamlessly into the background."),
    ("neon_alchemist", "Neon Alchemist", "rare", 2200, "Fuses three duplicates into pure shiny foil."),
    ("banter_baron", "Banter Baron", "rare", 2200, "Rules the reply threads with sharp wit."),
    ("arcadian_ace", "Arcade Ace", "rare", 2300, "Leaves initials at the top of every cabinet."),
    ("dream_debugger", "Dream Debugger", "rare", 2400, "Fixes bugs in their sleep."),
    ("cosmic_goober", "Cosmic Goober", "rare", 2400, "Floating through the galaxy with zero regrets."),
    ("cxp_sommelier", "CXP Sommelier", "rare", 2500, "Only accepts finely aged community points."),

    # =====================================================================
    # EPIC TITLES (4,000–10,000 CXP — 32 Titles)
    # =====================================================================
    ("tax_evader_cxp", "CXP Tax Evader", "epic", 4000, "Keeps all assets hidden inside shiny curios."),
    ("heist_mastermind", "Heist Mastermind", "epic", 4000, "Has blueprints of everyone's CXP vault."),
    ("shield_fortress", "Shield Fortress", "epic", 4200, "Try stealing here and see what happens."),
    ("triad_menace", "Triad Menace", "epic", 4400, "Ruins friendships one 3×3 ripple combo at a time."),
    ("jackpot_magnet", "Jackpot Magnet", "epic", 4500, "The slot machine gets nervous when they sit down."),
    ("lore_archivist", "Lore Archivist", "epic", 4800, "Knows more about the chat than the AI does."),
    ("chief_vibe_exec", "Chief Vibe Exec", "epic", 5000, "C-suite executive of immaculate group energy."),
    ("digital_phantom", "Digital Phantom", "epic", 5200, "Appears, drops a banger reply, vanishes."),
    ("hype_engine", "Hype Engine", "epic", 5400, "Single-handedly doubles the chat's BPM."),
    ("symmetry_snob", "Symmetry Snob", "epic", 5500, "Notices when an icon is 1 pixel off-center."),
    ("gift_oligarch", "Gift Oligarch", "epic", 5800, "Showers the group in limited-edition curios."),
    ("braincell_owner", "Last Braincell", "epic", 6000, "Currently holding the group's shared braincell."),
    ("neon_shogun", "Neon Shogun", "epic", 6200, "Commands the downtown arcade district."),
    ("quantum_clown", "Quantum Clown", "epic", 6400, "Simultaneously serious and deeply ridiculous."),
    ("laser_raccoon", "Laser Raccoon", "epic", 6600, "Rummaging through cyber-bins for rare foils."),
    ("turbo_gremlin", "Turbo Gremlin", "epic", 6800, "Now with 300% more chaotic horsepower."),
    ("syntax_sorcerer", "Syntax Sorcerer", "epic", 7000, "Compiles on the first try (allegedly)."),
    ("velvet_bandit", "Velvet Bandit", "epic", 7200, "Steals your CXP with impeccable manners."),
    ("disco_warlord", "Disco Warlord", "epic", 7500, "Conquers the clicker leaderboard under mirrorballs."),
    ("galaxy_brain", "Galaxy Brain", "epic", 7800, "Thinking 14 turns ahead in a 9-square game."),
    ("certified_icon", "Certified Icon", "epic", 8000, "No introduction necessary."),
    ("chaos_diplomat", "Chaos Diplomat", "epic", 8200, "Negotiates peace treaties between rival thieves."),
    ("starlight_rogue", "Starlight Rogue", "epic", 8500, "Too stylish to play by the house rules."),
    ("prismatic_sage", "Prismatic Sage", "epic", 8800, "Sees the hidden spectrum in every colorway."),
    ("button_emperor", "Button Emperor", "epic", 9000, "Ruler of the Big Dumb Button dynasty."),
    ("trivia_oracle", "Trivia Oracle", "epic", 9200, "Knows obscure facts from 1997 by heart."),
    ("cyber_gourmet", "Cyber Gourmet", "epic", 9400, "Only dines on five-star neon aesthetics."),
    ("midnight_mogul", "Midnight Mogul", "epic", 9500, "Making CXP moves while the city sleeps."),
    ("glitch_monarch", "Glitch Monarch", "epic", 9600, "It's not a bug, it's a royal feature."),
    ("vibe_alchemist", "Vibe Alchemist", "epic", 9800, "Turns awkward silence into pure gold."),
    ("mirror_phantom", "Mirror Phantom", "epic", 9900, "Bilateral perfection in every reflection."),
    ("neon_aristocrat", "Neon Aristocrat", "epic", 10000, "Sips synthwave tea with pinky extended."),

    # =====================================================================
    # MYTHIC TITLES (15,000–50,000 CXP — 20 Titles)
    # =====================================================================
    ("cxp_whale", "Certified Whale", "mythic", 15000, "Makes splashes visible from orbit."),
    ("symmetry_deity", "Symmetry Deity", "mythic", 16000, "Balanced on every conceivable geometric axis."),
    ("main_character", "Main Character", "mythic", 17500, "Theme music plays whenever they enter chat."),
    ("plot_armor", "Plot Armor", "mythic", 18000, "Statistically immune to bad RNG."),
    ("ceo_of_vibes", "CEO of Vibes", "mythic", 20000, "Signed the city charter in neon ink."),
    ("living_legend", "Living Legend", "mythic", 22000, "Future citizens will read your AI dossier."),
    ("grand_architect", "Grand Architect", "mythic", 24000, "Blueprinted the entire skyline."),
    ("final_boss", "Final Boss", "mythic", 25000, "Second health bar appears when challenged."),
    ("void_emperor", "Void Emperor", "mythic", 27500, "Rules from the ultraviolet penthouse."),
    ("golden_goose", "Golden Goose", "mythic", 30000, "Lays 24-karat CXP eggs on command."),
    ("singularity", "Singularity", "mythic", 32000, "All CXP in the city orbits their balance."),
    ("pure_chaos", "Pure Chaos", "mythic", 34000, "Unpredictable, unstoppable, unforgettable."),
    ("reality_bender", "Reality Bender", "mythic", 36000, "Casually rewrites the laws of RNG."),
    ("neon_immortal", "Neon Immortal", "mythic", 38000, "Will still be chatting in the year 3000."),
    ("supreme_goober", "Supreme Goober", "mythic", 40000, "Paid 40,000 CXP just to be called a goober."),
    ("cosmic_tycoon", "Cosmic Tycoon", "mythic", 42000, "Owns three moons and a curio cabinet."),
    ("unbothered_king", "Unbothered", "mythic", 44000, "Moisturized, symmetrical, in their lane."),
    ("astral_sovereign", "Astral Sovereign", "mythic", 46000, "Crowned in starlight and pure bullion."),
    ("big_dumb_legend", "Big Dumb Legend", "mythic", 48000, "The ultimate tribute to the Big Dumb Button."),
    ("symm_city_vip", "symm.city Legend", "mythic", 50000, "The pinnacle title of symm.city."),
]

TITLES_CATALOG: list[dict[str, Any]] = [
    {
        "key": key,
        "label": label,
        "tier": tier,
        "cost_cxp": cost,
        "tagline": tagline,
    }
    for (key, label, tier, cost, tagline) in _RAW_TITLES
]

TITLE_BY_KEY: dict[str, dict[str, Any]] = {t["key"]: t for t in TITLES_CATALOG}
FREE_TITLE_KEYS: list[str] = [t["key"] for t in TITLES_CATALOG if t["cost_cxp"] == 0]

# Safety invariants: exactly 128 unique titles, all strictly <= 16 chars for Telegram Member Tags
assert len(TITLES_CATALOG) == 128, f"Expected 128 titles, got {len(TITLES_CATALOG)}"
assert len(TITLE_BY_KEY) == 128, "Duplicate title key detected!"
assert len({t["label"].lower() for t in TITLES_CATALOG}) == 128, "Duplicate title label detected!"
for _t in TITLES_CATALOG:
    assert 1 <= len(_t["label"]) <= 16, f"Title exceeds 16 chars: {_t['label']!r} ({len(_t['label'])})"
